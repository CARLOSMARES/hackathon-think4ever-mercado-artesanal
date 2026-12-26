'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const db = require('../db');
const events = require('./domain-events');
const { AppError, unauthorized, validationError } = require('../errors');

const BCRYPT_ROUNDS = 12;
const BCRYPT_MAX_BYTES = 72;
const REDIRECTS = { user: 'shop', artisan: 'artisan_dashboard', admin: 'admin_dashboard' };

// Se compara cuando el correo no existe, para que la respuesta tarde lo mismo.
const dummyHash = bcrypt.hash(crypto.randomBytes(24).toString('hex'), BCRYPT_ROUNDS);

const hashPassword = (password) => bcrypt.hash(password, BCRYPT_ROUNDS);

// Única forma pública de una cuenta: nunca incluye password_hash.
function toPublicAccount(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
  };
}

// Vincula la sesión a la contraseña: al cambiarla, las sesiones anteriores caducan.
function passwordVersion(passwordHash) {
  return crypto.createHmac('sha256', config.jwt.secret).update(passwordHash).digest('hex').slice(0, 32);
}

function issueToken(row) {
  return jwt.sign({ pv: passwordVersion(row.password_hash) }, config.jwt.secret, {
    algorithm: 'HS256',
    subject: row.id,
    expiresIn: config.jwt.expiresIn,
  });
}

function emailUnavailable() {
  const message = 'Este correo no está disponible.';
  return new AppError(409, 'email_unavailable', message, { email: message });
}


async function register({ fullName, email, password, role, displayName, location, bio }) {
  if (!['user', 'artisan'].includes(role)) {
    throw validationError({ role: 'El tipo de cuenta no es válido.' });
  }
  if (role === 'artisan' && !displayName) {
    throw validationError({ displayName: 'Este campo es obligatorio.' });
  }
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await db.query('SELECT id FROM accounts WHERE email = ?', [normalizedEmail]);
  if (existing.length) throw emailUnavailable();

  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  try {
    await db.withTransaction(async (connection) => {
      await connection.query(
        'INSERT INTO accounts (id, full_name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)',
        [id, fullName, normalizedEmail, passwordHash, role]
      );
      if (role === 'artisan') {
        await connection.query(
          'INSERT INTO artisan_profiles (account_id, display_name, location, bio) VALUES (?, ?, ?, ?)',
          [id, displayName, location ?? null, bio ?? null]
        );
      } else {
        await connection.query('INSERT INTO carts (account_id) VALUES (?)', [id]);
        await connection.query('INSERT INTO wishlists (account_id) VALUES (?)', [id]);
      }
      // En la misma transacción: ninguna cuenta se queda sin su correo en cola.
      await events.record(connection, 'account.registered', { email: normalizedEmail, fullName });
    });
  } catch (err) {
    // Dos registros simultáneos: decide la clave única de MySQL.
    if (err.code === 'ER_DUP_ENTRY') throw emailUnavailable();
    throw err;
  }
  await events.publish('account.registered');
  return { id, role };
}

async function login({ email, password }) {
  const [row] = await db.query('SELECT * FROM accounts WHERE email = ?', [email.trim().toLowerCase()]);
  const matches = await bcrypt.compare(password, row ? row.password_hash : await dummyHash);
  if (!row || !matches || Buffer.byteLength(password) > BCRYPT_MAX_BYTES) {
    throw new AppError(401, 'invalid_credentials', 'El correo o la contraseña no son correctos.');
  }
  // Solo quien conoce la contraseña puede saber que la cuenta está desactivada.
  if (row.status !== 'active') {
    throw new AppError(403, 'account_inactive', 'Tu cuenta está desactivada.');
  }
  return { token: issueToken(row), account: toPublicAccount(row), redirectTo: REDIRECTS[row.role] };
}

// Devuelve la cuenta actual, o null si la sesión ya no es válida.
async function resolveSession(token) {
  let payload;
  try {
    payload = jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
  const [row] = await db.query('SELECT * FROM accounts WHERE id = ?', [payload.sub]);
  if (!row || row.status !== 'active' || payload.pv !== passwordVersion(row.password_hash)) return null;
  return toPublicAccount(row);
}

async function changePassword(accountId, { currentPassword, newPassword }) {
  const [row] = await db.query("SELECT * FROM accounts WHERE id = ? AND status = 'active'", [accountId]);
  if (!row) throw unauthorized();
  const matches = await bcrypt.compare(currentPassword, row.password_hash);
  if (!matches || Buffer.byteLength(currentPassword) > BCRYPT_MAX_BYTES) {
    throw validationError({ currentPassword: 'La contraseña actual no es correcta.' });
  }
  if (currentPassword === newPassword) {
    throw validationError({ newPassword: 'La contraseña nueva debe ser distinta de la actual.' });
  }
  const passwordHash = await hashPassword(newPassword);
  const result = await db.query(
    'UPDATE accounts SET password_hash = ? WHERE id = ? AND password_hash = ?',
    [passwordHash, accountId, row.password_hash]
  );
  if (result.affectedRows !== 1) throw unauthorized();
  return { token: issueToken({ ...row, password_hash: passwordHash }) };
}

module.exports = {
  hashPassword,
  toPublicAccount,
  emailUnavailable,
  register,
  login,
  resolveSession,
  changePassword,
};