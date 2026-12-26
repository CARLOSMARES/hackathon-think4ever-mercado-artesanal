'use strict';

const db = require('../db');
const { toPublicAccount, emailUnavailable } = require('./auth');
const { invalidateCatalog } = require('./catalog');
const { imageUrl } = require('./images');
const { likePattern, pagination } = require('./items');
const sales = require('./sales');
const { AppError, notFound } = require('../errors');

const PAGE_SIZE = 20;
const RECENT_ACCOUNTS = 10;
const CHART_MONTHS = 6;
// Los administradores no forman parte de los listados ni cambian de estado.
const MANAGED_ROLES = ['user', 'artisan'];
const STATUSES = ['active', 'inactive'];

const SELECT = `SELECT a.id, a.full_name, a.email, a.role, a.status, a.created_at,
    p.id AS artisan_id, p.display_name, p.location, p.avatar_path
  FROM accounts a LEFT JOIN artisan_profiles p ON p.account_id = a.id`;

const accountNotFound = () => notFound('No se encontró la cuenta.');

function toAccount(row) {
  return {
    ...toPublicAccount(row),
    artisan: row.artisan_id
      ? {
        id: row.artisan_id,
        displayName: row.display_name,
        location: row.location,
        avatarUrl: imageUrl(row.avatar_path),
      }
      : null,
  };
}

// Últimos meses en UTC, del más antiguo al actual, con formato AAAA-MM.
function lastMonths(count, now = new Date()) {
  return Array.from({ length: count }, (_, index) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1 - index), 1))
      .toISOString().slice(0, 7));
}

async function summary() {
  const months = lastMonths(CHART_MONTHS);
  const currentMonth = months[months.length - 1];
  const counts = await db.query(
    'SELECT role, status, COUNT(*) AS total FROM accounts WHERE role IN (?) GROUP BY role, status',
    [MANAGED_ROLES]
  );
  const signups = await db.query(
    `SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym, role, COUNT(*) AS total FROM accounts
     WHERE role IN (?) AND created_at >= ? GROUP BY ym, role`,
    [MANAGED_ROLES, `${months[0]}-01`]
  );
  const recent = await db.query(
    `${SELECT} WHERE a.role IN (?) ORDER BY a.created_at DESC, a.id LIMIT ?`,
    [MANAGED_ROLES, RECENT_ACCOUNTS]
  );

  const empty = () => ({ total: 0, active: 0, inactive: 0, newThisMonth: 0 });
  const totals = empty();
  const byRole = { user: empty(), artisan: empty() };
  for (const { role, status, total } of counts) {
    for (const group of [totals, byRole[role]]) {
      group[status] += total;
      group.total += total;
    }
  }
  const signupsByMonth = months.map((month) => ({ month, user: 0, artisan: 0 }));
  for (const { ym, role, total } of signups) {
    const entry = signupsByMonth.find(({ month }) => month === ym);
    if (entry) entry[role] = total;
    if (ym === currentMonth) {
      totals.newThisMonth += total;
      byRole[role].newThisMonth = total;
    }
  }
  return { totals, byRole, signupsByMonth, recent: recent.map(toAccount) };
}

async function list({ q, role, status, page }) {
  let where = 'a.role IN (?)';
  const params = [role === 'all' ? MANAGED_ROLES : [role]];
  if (status !== 'all') {
    where += ' AND a.status = ?';
    params.push(status);
  }
  if (q) {
    where += ' AND (a.full_name LIKE ? OR a.email LIKE ?)';
    params.push(likePattern(q), likePattern(q));
  }
  const [{ total }] = await db.query(`SELECT COUNT(*) AS total FROM accounts a WHERE ${where}`, params);
  const rows = await db.query(
    `${SELECT} WHERE ${where} ORDER BY a.created_at DESC, a.id LIMIT ? OFFSET ?`,
    [...params, PAGE_SIZE, (page - 1) * PAGE_SIZE]
  );
  return { accounts: rows.map(toAccount), pagination: pagination(page, PAGE_SIZE, total) };
}

async function get(id) {
  const [row] = await db.query(`${SELECT} WHERE a.id = ?`, [id]);
  if (!row) throw accountNotFound();
  const account = { ...toAccount(row), canChangeStatus: MANAGED_ROLES.includes(row.role), sales: null };
  if (row.role === 'artisan' && row.artisan_id) {
    const items = await sales.countItems(row.artisan_id);
    const { orders, amount } = await sales.totals(row.artisan_id);
    account.sales = { items: items.total, orders, amount };
  }
  return account;
}

async function update(id, { fullName, email }) {
  const changes = {};
  if (fullName !== undefined) changes.full_name = fullName;
  if (email !== undefined) changes.email = email;
  try {
    const result = await db.query('UPDATE accounts SET ? WHERE id = ?', [changes, id]);
    if (!result.affectedRows) throw accountNotFound();
  } catch (err) {
    // La clave única de MySQL decide también entre cambios simultáneos.
    if (err.code === 'ER_DUP_ENTRY') throw emailUnavailable();
    throw err;
  }
  return get(id);
}

async function setStatus(id, status) {
  // La condición del rol forma parte del cambio: un administrador nunca se modifica.
  const result = await db.query(
    'UPDATE accounts SET status = ? WHERE id = ? AND role IN (?)',
    [status, id, MANAGED_ROLES]
  );
  const account = await get(id);
  if (!result.affectedRows) {
    throw new AppError(403, 'admin_status_protected',
      'No se puede cambiar el estado de una cuenta de administrador.');
  }
  if (account.role === 'artisan') await invalidateCatalog();
  return account;
}

module.exports = { MANAGED_ROLES, STATUSES, summary, list, get, update, setStatus };