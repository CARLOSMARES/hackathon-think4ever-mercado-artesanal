'use strict';

// Límite propio y contadores en memoria, para no afectar a la aplicación.
process.env.RATE_LIMIT_AUTH_MAX = '14';
process.env.REDIS_HOST = '';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { after, before, test } = require('node:test');
const express = require('express');
const cookieParser = require('cookie-parser');
const createApp = require('../src/app');
const db = require('../src/db');
const cache = require('../src/services/cache');
const { requireRole } = require('../src/middleware/auth');
const { errorHandler } = require('../src/middleware/error-handler');

const run = randomUUID();
const userEmail = `user-${run}@test.invalid`;
const artisanEmail = `artisan-${run}@test.invalid`;
const password = randomUUID();
const servers = [];
let base;
let guarded;

async function listen(app) {
  const server = app.listen(0);
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

before(async () => {
  base = await listen(createApp());
  const app = express();
  app.use(cookieParser());
  app.get('/admin', requireRole('admin'), (req, res) => res.json({ ok: true }));
  app.get('/user', requireRole('user'), (req, res) => res.json({ ok: true }));
  app.use(errorHandler);
  guarded = await listen(app);
});

after(async () => {
  const emails = [userEmail, artisanEmail];
  try {
    await db.query('DELETE FROM email_jobs WHERE recipient IN (?)', [emails]);
    await db.query(
      'DELETE p FROM artisan_profiles p JOIN accounts a ON a.id = p.account_id WHERE a.email IN (?)',
      [emails]
    );
    await db.query('DELETE FROM accounts WHERE email IN (?)', [emails]);
  } finally {
    for (const server of servers) {
      server.closeAllConnections();
      server.close();
    }
    await db.close();
    await cache.close();
  }
});

async function call(method, path, { body, cookie, headers = {}, root = `${base}/v1/auth` } = {}) {
  const res = await fetch(root + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  assert.doesNotMatch(text, /password_hash|\$2[aby]\$/);
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, json: JSON.parse(text), setCookie, cookie: setCookie.split(';')[0] };
}

const count = async (table, id) =>
  (await db.query('SELECT COUNT(*) AS n FROM ?? WHERE account_id = ?', [table, id]))[0].n;

test('registro, sesión, roles, contraseña y desactivación', async () => {
  const user = { fullName: 'Ana Prueba', email: userEmail.toUpperCase(), password, role: 'user' };

  const admin = await call('POST', '/register', { body: { ...user, role: 'admin' } });
  assert.equal(admin.status, 422);
  assert.equal(admin.json.error.fields.role, 'El tipo de cuenta no es válido.');

  const created = await call('POST', '/register', { body: user });
  assert.equal(created.status, 201);
  assert.deepEqual(Object.keys(created.json).sort(), ['id', 'role']);
  const { id } = created.json;
  assert.equal(await count('carts', id), 1);
  assert.equal(await count('wishlists', id), 1);
  assert.equal(await count('artisan_profiles', id), 0);
  const [stored] = await db.query('SELECT email, password_hash FROM accounts WHERE id = ?', [id]);
  assert.equal(stored.email, userEmail);
  assert.match(stored.password_hash, /^\$2[aby]\$12\$/);

  const duplicate = await call('POST', '/register', { body: user });
  assert.equal(duplicate.status, 409);

  const artisan = { ...user, email: artisanEmail, role: 'artisan' };
  const incomplete = await call('POST', '/register', { body: artisan });
  assert.ok(incomplete.json.error.fields.displayName);
  const shop = await call('POST', '/register', { body: { ...artisan, displayName: 'Taller' } });
  assert.equal(shop.status, 201);
  assert.equal(await count('artisan_profiles', shop.json.id), 1);
  assert.equal(await count('carts', shop.json.id), 0);

  const wrong = await call('POST', '/login', { body: { email: userEmail, password: 'incorrecta' } });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json.error.code, 'invalid_credentials');

  const login = await call('POST', '/login', {
    body: { email: userEmail, password }, headers: { 'X-Forwarded-Proto': 'https' },
  });
  assert.equal(login.status, 200);
  assert.equal(login.json.redirectTo, 'shop');
  assert.match(login.setCookie, /HttpOnly/);
  assert.match(login.setCookie, /SameSite=Lax/);
  assert.match(login.setCookie, /Secure/);
  const artisanLogin = await call('POST', '/login', { body: { email: artisanEmail, password } });
  assert.equal(artisanLogin.json.redirectTo, 'artisan_dashboard');
  assert.doesNotMatch(artisanLogin.setCookie, /Secure/);

  const { cookie } = login;
  assert.equal((await call('GET', '/me')).status, 401);
  assert.equal((await call('GET', '/me', { cookie: `${cookie}x` })).status, 401);
  assert.equal((await call('GET', '/me', { cookie })).json.account.email, userEmail);
  assert.equal((await call('GET', '/user', { cookie, root: guarded })).status, 200);
  assert.equal((await call('GET', '/admin', { cookie, root: guarded })).status, 403);

  const newPassword = randomUUID();
  const bad = await call('POST', '/change-password', {
    cookie, body: { currentPassword: 'incorrecta', newPassword },
  });
  assert.ok(bad.json.error.fields.currentPassword);
  const changed = await call('POST', '/change-password', {
    cookie, body: { currentPassword: password, newPassword },
  });
  assert.equal(changed.status, 200);
  assert.equal((await call('GET', '/me', { cookie })).status, 401);
  assert.equal((await call('GET', '/me', { cookie: changed.cookie })).status, 200);

  const logout = await call('POST', '/logout', { cookie: changed.cookie });
  assert.equal(logout.json.success, true);
  assert.match(logout.setCookie, /Expires=Thu, 01 Jan 1970/);

  await db.query("UPDATE accounts SET status = 'inactive' WHERE id = ?", [id]);
  assert.equal((await call('GET', '/me', { cookie: changed.cookie })).status, 401);
  const inactive = await call('POST', '/login', { body: { email: userEmail, password: newPassword } });
  assert.equal(inactive.status, 403);
  assert.equal(inactive.json.error.code, 'account_inactive');
});

test('rechaza las solicitudes de otros sitios', async () => {
  for (const headers of [{ Origin: 'https://otro.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    const res = await call('POST', '/logout', { headers });
    assert.equal(res.json.error.code, 'cross_site_request');
  }
  const own = await call('POST', '/logout', { headers: { Origin: base } });
  assert.equal(own.json.error.code, 'unauthorized');
});

test('limita los intentos de acceso', async () => {
  let last;
  for (let i = 0; i < 15; i += 1) last = await call('POST', '/login', { body: {} });
  assert.equal(last.status, 429);
});