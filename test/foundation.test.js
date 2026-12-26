'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const createApp = require('../src/app');
const db = require('../src/db');
const cache = require('../src/services/cache');
const { rules, check, isUuid } = require('../src/middleware/validate');

let server;
let base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await db.close();
  await cache.close();
});

test('health comprueba la base de datos', async () => {
  for (const path of ['/health', '/v1/health']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).database, 'ok');
  }
});

test('sirve la portada y Bootstrap', async () => {
  for (const path of ['/', '/vendor/bootstrap/css/bootstrap.min.css']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200);
    await res.arrayBuffer();
  }
});

test('devuelve errores JSON en español', async () => {
  const missing = await fetch(`${base}/v1/no-existe`);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.message, 'No se encontró el recurso solicitado.');

  const invalid = await fetch(`${base}/v1/no-existe`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{',
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, 'invalid_json');
});

test('valida y normaliza los campos', () => {
  assert.equal(isUuid(crypto.randomUUID()), true);
  assert.equal(isUuid('123'), false);
  const schema = {
    email: rules.email({ required: true }),
    price: rules.positiveDecimal({ required: true }),
    stock: rules.nonNegativeInteger({ required: true }),
  };
  assert.deepEqual(check(schema, { email: ' ANA@Example.com ', price: '12.5', stock: 0, extra: 1 }), {
    email: 'ana@example.com', price: '12.50', stock: 0,
  });
  assert.throws(() => check(schema, { email: 'x', price: '0', stock: -1 }), (err) => {
    assert.deepEqual(Object.keys(err.fields), ['email', 'price', 'stock']);
    return true;
  });
});

async function exerciseCache(store) {
  const key = crypto.randomUUID();
  await store.setJson(`${key}:a`, { n: 1 }, 5);
  assert.deepEqual(await store.getJson(`${key}:a`), { n: 1 });
  await store.delByPrefix(key);
  assert.equal(await store.getJson(`${key}:a`), null);
  assert.equal(await store.reserveJson(key, 1, 5), true);
  assert.equal(await store.reserveJson(key, 1, 5), false);
  assert.equal((await store.increment(`${key}:c`, 5)).count, 1);
  assert.equal((await store.increment(`${key}:c`, 5)).count, 2);
}

test('la caché guarda, invalida, reserva y cuenta', () => exerciseCache(cache));

test('la caché usa la memoria si Redis no responde', async () => {
  const store = cache.createCache({ enabled: true, host: '127.0.0.1', port: 1 });
  try {
    await exerciseCache(store);
    assert.equal(store.driver(), 'memory');
  } finally {
    await store.close();
  }
});