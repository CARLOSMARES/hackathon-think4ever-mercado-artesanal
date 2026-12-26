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
const names = ['ana', 'luis', 'maker'];
const emails = names.map((name) => `${name}-${run}@test.invalid`);
const cookies = {};
const ids = {};
let artisanId;
let server;
let base;

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const password = randomUUID();
  for (const [index, name] of names.entries()) {
    const role = name === 'maker' ? 'artisan' : 'user';
    ids[name] = (await auth.register({
      fullName: 'Prueba', email: emails[index], password, role, displayName: 'Taller',
    })).id;
    cookies[name] = `mercado_session=${(await auth.login({ email: emails[index], password })).token}`;
  }
  [{ id: artisanId }] = await db.query('SELECT id FROM artisan_profiles WHERE account_id = ?', [ids.maker]);
});

after(async () => {
  try {
    const accounts = Object.values(ids);
    await db.query('DELETE FROM email_jobs WHERE recipient IN (?)', [emails]);
    await db.query(
      'DELETE oi FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.buyer_id IN (?)', [accounts]
    );
    await db.query('DELETE FROM orders WHERE buyer_id IN (?)', [accounts]);
    await db.query('DELETE FROM items WHERE artisan_id = ?', [artisanId]);
    await db.query('DELETE FROM artisan_profiles WHERE id = ?', [artisanId]);
    await db.query('DELETE FROM accounts WHERE id IN (?)', [accounts]);
  } finally {
    server.closeAllConnections();
    server.close();
    await db.close();
    await cache.close();
  }
});

async function call(who, method, url, body, headers = {}) {
  const res = await fetch(`${base}/v1${url}`, {
    method,
    headers: {
      ...(who ? { Cookie: cookies[who] } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}

async function newItem(name, price, stock) {
  const id = randomUUID();
  await db.query('INSERT INTO items SET ?', [
    { id, artisan_id: artisanId, name, description: 'Prueba', price, stock, category: 'Cerámica' },
  ]);
  return id;
}

const stockOf = async (id) => (await db.query('SELECT stock FROM items WHERE id = ?', [id]))[0].stock;
const ordersOf = async (who) =>
  (await db.query('SELECT COUNT(*) AS n FROM orders WHERE buyer_id = ?', [ids[who]]))[0].n;
const add = (who, itemId, quantity) => call(who, 'POST', '/cart/items', { itemId, quantity });
const buy = (who, expectedTotal, key = randomUUID(), extra = {}) => call(who, 'POST', '/orders', {
  expectedTotal, fullName: 'Ana García', address: 'Calle Elvira 24', city: 'Granada',
  postalCode: '18010', phone: '+34 600 123 456', ...extra,
}, key ? { 'Idempotency-Key': key } : {});

test('carrito y lista de deseos', async () => {
  const id = await newItem('Cuenco', '34.10', 3);
  for (const url of ['/cart', '/wishlist', '/orders']) {
    assert.equal((await call(null, 'GET', url)).status, 401);
    assert.equal((await call('maker', 'GET', url)).status, 403);
  }
  // Se crean de nuevo aunque falten, también con solicitudes simultáneas.
  await db.query('DELETE FROM carts WHERE account_id = ?', [ids.ana]);
  await db.query('DELETE FROM wishlists WHERE account_id = ?', [ids.ana]);
  assert.deepEqual((await call('ana', 'GET', '/cart')).json.cart.items, []);
  const both = await Promise.all([add('ana', id, 1), add('ana', id, 1)]);
  assert.deepEqual(both.map((r) => r.status), [201, 201], JSON.stringify(both));
  const { cart } = (await call('ana', 'GET', '/cart')).json;
  assert.equal(cart.units, 2);
  assert.equal(cart.total, '68.20');
  assert.equal(cart.canCheckout, true);

  const excess = await add('ana', id, 2);
  assert.equal(excess.status, 409);
  assert.equal(excess.json.error.details.stock, 3);
  assert.equal((await call('ana', 'PATCH', `/cart/items/${id}`, { quantity: 0 })).status, 422);
  assert.equal((await call('luis', 'PATCH', `/cart/items/${id}`, { quantity: 1 })).status, 404);
  assert.equal((await call('ana', 'PATCH', `/cart/items/${id}`, { quantity: 3 })).json.cart.total, '102.30');
  assert.equal((await call('ana', 'DELETE', `/cart/items/${id}`)).json.cart.items.length, 0);

  await Promise.all([1, 2].map(() => call('ana', 'POST', '/wishlist/items', { itemId: id })));
  const saved = (await call('ana', 'GET', '/wishlist')).json.items;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].item.available, true);
  assert.equal((await call('luis', 'GET', '/wishlist')).json.items.length, 0);
  assert.equal((await call('ana', 'POST', '/wishlist/items', { itemId: randomUUID() })).status, 404);
  await call('ana', 'DELETE', `/wishlist/items/${id}`);
  assert.equal((await call('ana', 'GET', '/wishlist')).json.items.length, 0);
});

test('compra única, precio conservado y pedidos propios', async () => {
  const id = await newItem('Tabla', '45.00', 5);
  await add('ana', id, 2);
  assert.equal((await buy('ana', '90.00', null)).status, 400);
  const invalid = await buy('ana', '90.00', randomUUID(), { postalCode: '1', phone: 'abc' });
  assert.deepEqual(Object.keys(invalid.json.error.fields).sort(), ['phone', 'postalCode']);

  await db.query('UPDATE items SET price = 48.50 WHERE id = ?', [id]);
  const { cart } = (await call('ana', 'GET', '/cart')).json;
  assert.equal(cart.items[0].previousPrice, '45.00');
  assert.match(cart.notices[0].message, /45,00 € a 48,50 €/);
  const changed = await buy('ana', '90.00');
  assert.equal(changed.json.error.code, 'price_changed');
  assert.equal(changed.json.error.details.total, '97.00');
  assert.equal(await stockOf(id), 5);

  const key = randomUUID();
  const results = await Promise.all([1, 2, 3].map(() => buy('ana', '97.00', key)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 200, 201], JSON.stringify(results));
  assert.equal(new Set(results.map((r) => r.json.order.id)).size, 1);
  assert.equal(await stockOf(id), 3);
  assert.equal(await ordersOf('ana'), 1);
  assert.equal((await call('ana', 'GET', '/cart')).json.cart.items.length, 0);
  assert.equal((await buy('ana', '97.00')).json.error.code, 'cart_empty');
  const jobs = await db.query(
    "SELECT id FROM email_jobs WHERE type = 'order_confirmation' AND recipient = ?", [emails[0]]
  );
  assert.equal(jobs.length, 1);

  await db.query("UPDATE items SET price = 99, name = 'Otro' WHERE id = ?", [id]);
  const url = `/orders/${results[0].json.order.id}`;
  const { order } = (await call('ana', 'GET', url)).json;
  assert.equal(order.status, 'confirmed');
  assert.equal(order.total, '97.00');
  assert.equal(order.items[0].name, 'Tabla');
  assert.equal(order.items[0].unitPrice, '48.50');
  assert.equal(order.delivery.city, 'Granada');
  assert.equal((await call('luis', 'GET', url)).status, 404);
  assert.equal((await call('luis', 'GET', '/orders')).json.orders.length, 0);
  assert.equal((await call('ana', 'GET', '/orders?status=confirmed')).json.orders.length, 1);
  const cancelled = (await call('ana', 'GET', '/orders?status=cancelled')).json;
  assert.equal(cancelled.orders.length, 0);
  assert.equal(cancelled.summary.amount, '97.00');
  assert.equal((await call('ana', 'GET', '/orders?status=otro')).status, 422);
});

test('la última unidad se vende una sola vez', async () => {
  const last = await newItem('Manta', '89.00', 1);
  const other = await newItem('Taza', '18.00', 5);
  // Orden de inserción inverso para comprobar el orden de bloqueo.
  await add('ana', last, 1);
  await add('ana', other, 1);
  await add('luis', other, 1);
  await add('luis', last, 1);
  const results = await Promise.all([buy('ana', '107.00'), buy('luis', '107.00')]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409], JSON.stringify(results));
  const loser = results.find((r) => r.status === 409);
  assert.equal(loser.json.error.code, 'stock_changed');
  assert.match(loser.json.error.details.notices[0].message, /agotado/);
  assert.equal(await stockOf(last), 0);
  assert.equal(await stockOf(other), 4);
});

test('un fallo revierte la compra completa', async () => {
  const id = await newItem('Jarra', '10.00', 2);
  for (const { item } of (await call('ana', 'GET', '/cart')).json.cart.items) {
    await call('ana', 'DELETE', `/cart/items/${item.id}`);
  }
  await add('ana', id, 2);
  const count = await ordersOf('ana');
  const key = randomUUID();
  const { withTransaction } = db;
  const { error } = console;
  db.withTransaction = (work) => withTransaction(async (connection) => {
    await work(connection);
    throw new Error('Fallo simulado');
  });
  console.error = () => {};
  try {
    assert.equal((await buy('ana', '20.00', key)).status, 500);
  } finally {
    db.withTransaction = withTransaction;
    console.error = error;
  }
  assert.equal(await stockOf(id), 2);
  assert.equal(await ordersOf('ana'), count);
  assert.equal((await call('ana', 'GET', '/cart')).json.cart.units, 2);

  await db.query("UPDATE accounts SET status = 'inactive' WHERE id = ?", [ids.maker]);
  const hidden = await buy('ana', '20.00', key);
  assert.equal(hidden.json.error.details.notices[0].type, 'unavailable');
  await db.query("UPDATE accounts SET status = 'active' WHERE id = ?", [ids.maker]);
  // La misma clave sirve después de un intento fallido.
  assert.equal((await buy('ana', '20.00', key)).status, 201);
  assert.equal(await stockOf(id), 0);
});