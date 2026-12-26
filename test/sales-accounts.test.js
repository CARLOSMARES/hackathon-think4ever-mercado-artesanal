'use strict';

process.env.REDIS_HOST = '';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { after, before, test } = require('node:test');
const createApp = require('../src/app');
const auth = require('../src/services/auth');
const db = require('../src/db');
const cache = require('../src/services/cache');

const run = randomUUID();
const people = { buyer: 'user', lucia: 'artisan', mateo: 'artisan', boss: 'user' };
const emailOf = (name) => `${name}-${run}@test.invalid`;
const cookies = {};
const ids = {};
const artisans = {};
const items = {};
const orders = {};
let server;
let base;

async function newItem(owner, name, price, stock) {
  const id = randomUUID();
  await db.query('INSERT INTO items SET ?', [
    { id, artisan_id: artisans[owner], name, description: 'Prueba', price, stock, category: 'Cerámica' },
  ]);
  return id;
}

async function newOrder(status, day, total, lines) {
  const id = randomUUID();
  await db.query('INSERT INTO orders SET ?', [{
    id, order_number: `T-${id.slice(0, 20)}`, buyer_id: ids.buyer, status, total_amount: total,
    idempotency_key: `secret-${id}`, created_at: `${day} 23:30:00`,
  }]);
  for (const [owner, itemId, price, quantity] of lines) {
    await db.query('INSERT INTO order_items SET ?', [{
      order_id: id, item_id: itemId, artisan_id: artisans[owner], item_name: 'Comprado', unit_price: price, quantity,
    }]);
  }
  return id;
}

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const password = randomUUID();
  for (const [name, role] of Object.entries(people)) {
    ids[name] = (await auth.register({
      fullName: `Prueba ${name}`, email: emailOf(name), password, role, displayName: 'Taller',
    })).id;
    if (name === 'boss') await db.query("UPDATE accounts SET role = 'admin' WHERE id = ?", [ids.boss]);
    cookies[name] = `mercado_session=${(await auth.login({ email: emailOf(name), password })).token}`;
    if (role === 'artisan') {
      const [profile] = await db.query('SELECT id FROM artisan_profiles WHERE account_id = ?', [ids[name]]);
      artisans[name] = profile.id;
    }
  }
  items.bowl = await newItem('lucia', 'Cuenco', '34.10', 3);
  items.jar = await newItem('lucia', 'Jarra', '20.00', 0);
  items.board = await newItem('mateo', 'Tabla', '777.77', 5);
  orders.mixed = await newOrder('confirmed', '2026-01-31', '845.97', [
    ['lucia', items.bowl, '34.10', 2], ['mateo', items.board, '777.77', 1],
  ]);
  orders.pending = await newOrder('pending', '2026-02-10', '20.00', [['lucia', items.jar, '20.00', 1]]);
  orders.cancelled = await newOrder('cancelled', '2026-02-11', '34.10', [['lucia', items.bowl, '34.10', 1]]);
  orders.foreign = await newOrder('confirmed', '2026-02-12', '777.77', [['mateo', items.board, '777.77', 1]]);
});

after(async () => {
  try {
    const accounts = Object.values(ids);
    await db.query('DELETE FROM email_jobs WHERE recipient IN (?)', [Object.keys(people).map(emailOf)]);
    await db.query(
      'DELETE oi FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.buyer_id IN (?)', [accounts]
    );
    await db.query('DELETE FROM orders WHERE buyer_id IN (?)', [accounts]);
    await db.query('DELETE FROM items WHERE artisan_id IN (?)', [Object.values(artisans)]);
    await db.query('DELETE FROM artisan_profiles WHERE account_id IN (?)', [accounts]);
    await db.query('DELETE FROM accounts WHERE id IN (?)', [accounts]);
  } finally {
    server.closeAllConnections();
    server.close();
    await db.close();
    await cache.close();
  }
});

async function call(who, method, url, body) {
  const res = await fetch(`${base}/v1${url}`, {
    method,
    headers: {
      ...(who ? { Cookie: cookies[who] } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) };
}
const get = (who, url) => call(who, 'GET', url);

test('acceso por rol', async () => {
  for (const url of ['/artisan/sales', '/artisan/sales/summary', `/artisan/sales/${orders.mixed}`, '/artisan/dashboard']) {
    assert.equal((await get(null, url)).status, 401, url);
    assert.equal((await get('buyer', url)).status, 403, url);
    assert.equal((await get('boss', url)).status, 403, url);
  }
  for (const url of ['/accounts', '/accounts/summary', `/accounts/${ids.buyer}`]) {
    assert.equal((await get(null, url)).status, 401, url);
    assert.equal((await get('buyer', url)).status, 403, url);
    assert.equal((await get('lucia', url)).status, 403, url);
  }
  const body = { status: 'inactive' };
  assert.equal((await call('lucia', 'PATCH', `/accounts/${ids.buyer}/status`, body)).status, 403);
  assert.equal((await call('buyer', 'PATCH', `/accounts/${ids.buyer}`, { fullName: 'X' })).status, 403);
});

test('ventas propias, filtros y datos ocultos', async () => {
  const all = await get('lucia', '/artisan/sales');
  assert.equal(all.status, 200, all.text);
  assert.equal(all.json.pagination.total, 3);
  assert.equal(all.json.sales[2].subtotal, '68.20');
  assert.equal(all.json.sales[2].buyerName, 'Prueba buyer');

  const count = async (query) => (await get('lucia', `/artisan/sales?${query}`)).json.pagination.total;
  // El último día del periodo se incluye completo.
  assert.equal(await count('from=2026-01-31&to=2026-01-31'), 1);
  assert.equal(await count('from=2026-02-01'), 2);
  assert.equal(await count(`itemId=${items.bowl}`), 2);
  assert.equal(await count('status=pending'), 1);
  assert.equal(await count(`itemId=${items.board}`), 0);
  for (const query of ['from=2026-02-30', 'from=2026-03-01&to=2026-02-01', 'status=otro', 'itemId=1']) {
    assert.equal((await get('lucia', `/artisan/sales?${query}`)).status, 422, query);
  }

  const summary = await get('lucia', '/artisan/sales/summary');
  assert.deepEqual(summary.json.totals, {
    units: 3, orders: 2, pendingOrders: 1, amount: '88.20', pendingAmount: '20.00',
  });
  assert.deepEqual(summary.json.statusCounts, { all: 3, pending: 1, confirmed: 1, cancelled: 1 });
  assert.deepEqual(summary.json.byItem.map(({ units, amount }) => [units, amount]), [[2, '68.20'], [1, '20.00']]);
  assert.deepEqual(summary.json.itemOptions.map(({ name }) => name), ['Cuenco', 'Jarra']);
  const onlyPending = (await get('lucia', '/artisan/sales/summary?status=pending')).json;
  assert.equal(onlyPending.totals.amount, '20.00');
  assert.equal(onlyPending.statusCounts.all, 3);

  const detail = await get('lucia', `/artisan/sales/${orders.mixed}`);
  assert.equal(detail.json.order.items.length, 1);
  assert.equal(detail.json.order.ownSubtotal, '68.20');
  assert.equal((await get('lucia', `/artisan/sales/${orders.foreign}`)).status, 404);
  assert.equal((await get('lucia', '/artisan/sales/no-uuid')).status, 400);

  const dashboard = await get('lucia', '/artisan/dashboard');
  assert.deepEqual(dashboard.json.stats, {
    items: 2, inStock: 1, outOfStock: 1, unitsSold: 3, orders: 2, pendingOrders: 1, income: '88.20',
  });
  assert.equal(dashboard.json.recentSales.length, 3);
  for (const { text } of [all, summary, detail, dashboard]) {
    assert.doesNotMatch(text, /idempotency|secret-|845\.97|777\.77|total_?amount|@test\.invalid/i);
  }
});

test('consulta y edición de cuentas', async () => {
  const summary = await get('boss', '/accounts/summary');
  assert.equal(summary.status, 200, summary.text);
  const { totals, byRole, signupsByMonth, recent } = summary.json;
  assert.equal(totals.total, byRole.user.total + byRole.artisan.total);
  assert.equal(totals.total, totals.active + totals.inactive);
  assert.equal(signupsByMonth.length, 6);
  assert.ok(totals.newThisMonth >= 3 && recent.length >= 3);

  const found = await get('boss', `/accounts?q=${run}`);
  // El administrador no aparece en el listado.
  assert.equal(found.json.pagination.total, 3);
  assert.equal((await get('boss', `/accounts?q=${run}&role=artisan`)).json.accounts.length, 2);
  assert.equal((await get('boss', `/accounts?q=${run}&status=inactive`)).json.accounts.length, 0);
  assert.equal((await get('boss', `/accounts?q=${run}&page=2`)).json.accounts.length, 0);
  assert.equal((await get('boss', '/accounts?role=admin')).status, 422);

  const url = `/accounts/${ids.lucia}`;
  const detail = await get('boss', url);
  assert.deepEqual(detail.json.account.sales, { items: 2, orders: 2, amount: '88.20' });
  for (const { text } of [summary, found, detail]) assert.doesNotMatch(text, /password|\$2[aby]\$/i);
  assert.equal((await get('boss', `/accounts/${randomUUID()}`)).status, 404);

  const taken = await call('boss', 'PATCH', url, { email: emailOf('mateo').toUpperCase() });
  assert.equal(taken.status, 409);
  assert.ok(taken.json.error.fields.email);
  assert.equal((await call('boss', 'PATCH', url, { fullName: 'X', role: 'admin' })).status, 422);
  assert.equal((await call('boss', 'PATCH', url, {})).status, 400);
  assert.equal((await call('boss', 'PATCH', url, { email: 'mal' })).status, 422);
  const same = await call('boss', 'PATCH', url, { fullName: 'Lucía Romero', email: emailOf('lucia') });
  assert.equal(same.status, 200, same.text);
  assert.equal(same.json.account.fullName, 'Lucía Romero');
  assert.equal(same.json.account.role, 'artisan');
  assert.equal((await call('boss', 'PATCH', `/accounts/${randomUUID()}`, { fullName: 'X' })).status, 404);
});

test('cambio de estado, caché y administradores protegidos', async () => {
  const setStatus = (id, status) => call('boss', 'PATCH', `/accounts/${id}/status`, { status });
  const own = await setStatus(ids.boss, 'inactive');
  assert.equal(own.status, 403);
  assert.equal(own.json.error.code, 'admin_status_protected');
  const [admin] = await db.query('SELECT status FROM accounts WHERE id = ?', [ids.boss]);
  assert.equal(admin.status, 'active');
  assert.equal((await setStatus(randomUUID(), 'inactive')).status, 404);
  assert.equal((await setStatus(ids.lucia, 'otro')).status, 422);

  // La primera lectura deja el artículo en la caché.
  assert.equal((await get('buyer', `/items/${items.bowl}`)).status, 200);
  assert.equal((await setStatus(ids.lucia, 'inactive')).json.account.status, 'inactive');
  assert.equal((await get('buyer', `/items/${items.bowl}`)).status, 404);
  assert.equal((await get('lucia', '/artisan/dashboard')).status, 401);
  assert.equal((await setStatus(ids.lucia, 'active')).json.account.status, 'active');
  assert.equal((await get('buyer', `/items/${items.bowl}`)).status, 200);
  assert.equal((await get('lucia', '/artisan/dashboard')).status, 200);
});