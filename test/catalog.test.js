'use strict';

// Archivos en una carpeta temporal y caché en memoria, para no afectar a la aplicación.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mercado-test-'));
process.env.UPLOADS_DIR = uploadsDir;
process.env.UPLOAD_MAX_MB = '1';
process.env.REDIS_HOST = '';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { after, before, test } = require('node:test');
const createApp = require('../src/app');
const auth = require('../src/services/auth');
const { invalidateCatalog } = require('../src/services/catalog');
const db = require('../src/db');
const cache = require('../src/services/cache');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const run = randomUUID();
const emails = ['user', 'maker', 'other'].map((name) => `${name}-${run}@test.invalid`);
const cookies = {};
const ids = {};
let server;
let base;

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const password = randomUUID();
  for (const [index, name] of ['user', 'maker', 'other'].entries()) {
    const account = await auth.register({
      fullName: 'Prueba',
      email: emails[index],
      password,
      role: name === 'user' ? 'user' : 'artisan',
      displayName: `Taller ${name}`,
    });
    ids[name] = account.id;
    cookies[name] = `mercado_session=${(await auth.login({ email: emails[index], password })).token}`;
  }
});

after(async () => {
  try {
    await db.query('DELETE FROM email_jobs WHERE recipient IN (?)', [emails]);
    await db.query(
      `DELETE i FROM items i JOIN artisan_profiles p ON p.id = i.artisan_id
       JOIN accounts a ON a.id = p.account_id WHERE a.email IN (?)`,
      [emails]
    );
    await db.query(
      'DELETE p FROM artisan_profiles p JOIN accounts a ON a.id = p.account_id WHERE a.email IN (?)',
      [emails]
    );
    await db.query('DELETE FROM accounts WHERE email IN (?)', [emails]);
  } finally {
    server.closeAllConnections();
    server.close();
    await db.close();
    await cache.close();
    fs.rmSync(uploadsDir, { recursive: true, force: true });
  }
});

async function call(who, method, url, body) {
  const isForm = body instanceof FormData;
  const res = await fetch(`${base}/v1${url}`, {
    method,
    headers: {
      ...(who ? { Cookie: cookies[who] } : {}),
      ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body && !isForm ? JSON.stringify(body) : body,
  });
  return { status: res.status, json: await res.json() };
}

function form(fields, files = {}) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  for (const [name, buffers] of Object.entries(files)) {
    for (const buffer of buffers) data.append(name, new Blob([buffer], { type: 'image/png' }), '../x.html');
  }
  return data;
}

const stored = (folder) => {
  const dir = path.join(uploadsDir, folder);
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};

test('artículos propios, catálogo, imágenes y caché', async () => {
  const name = `Cuenco 100%_${run}`;
  const fields = {
    name, description: 'Línea 1\nLínea 2', price: '34.5', stock: '2', category: 'Cerámica', materials: 'Gres',
  };
  assert.equal((await call(null, 'GET', '/items')).status, 401);
  assert.equal((await call('user', 'GET', '/artisan/items')).status, 403);
  assert.equal((await call('maker', 'GET', '/items')).status, 403);

  const invalid = await call('maker', 'POST', '/artisan/items', { ...fields, price: '0', stock: -1 });
  assert.deepEqual(Object.keys(invalid.json.error.fields).sort(), ['price', 'stock']);
  const fake = await call('maker', 'POST', '/artisan/items', form(fields, { images: [Buffer.from('<script>')] }));
  assert.equal(fake.status, 422);
  const large = await call('maker', 'POST', '/artisan/items',
    form(fields, { images: [Buffer.concat([PNG, Buffer.alloc(1024 * 1024)])] }));
  assert.equal(large.status, 413);
  assert.deepEqual(stored('items'), []);

  const layout = JSON.stringify([{ upload: 1, altText: 'Portada' }, { upload: 0 }]);
  const created = await call('maker', 'POST', '/artisan/items',
    form({ ...fields, imageLayout: layout, artisanId: ids.other }, { images: [PNG, PNG] }));
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const { item } = created.json;
  assert.equal(item.price, '34.50');
  assert.equal(item.stock, 2);
  assert.equal(item.description, 'Línea 1\nLínea 2');
  assert.equal(item.images[0].altText, 'Portada');
  assert.match(item.images[0].url, /^uploads\/items\/[0-9a-f-]{36}\.png$/);
  assert.equal((await fetch(`${base}/${item.images[0].url}`)).headers.get('content-type'), 'image/png');

  const own = `/artisan/items/${item.id}`;
  for (const [method, body] of [['GET'], ['PATCH', { stock: 9 }], ['DELETE']]) {
    assert.equal((await call('other', method, own, body)).status, 404);
  }
  const rejected = await call('other', 'PATCH', own, form({}, { images: [PNG] }));
  assert.equal(rejected.status, 404);
  assert.equal(stored('items').length, 2);

  const search = `/items?q=${encodeURIComponent(name)}&category=${encodeURIComponent('Cerámica')}&sort=price_asc`;
  const listed = await call('user', 'GET', search);
  assert.equal(listed.json.pagination.total, 1);
  assert.equal(listed.json.items[0].image.altText, 'Portada');
  assert.equal(listed.json.items[0].available, true);
  assert.deepEqual(listed.json.categories, [{ name: 'Cerámica', count: 1 }]);
  assert.equal((await call('user', 'GET', '/items?sort=otro')).status, 422);
  assert.equal((await call('user', 'GET', '/items/no-uuid')).status, 400);

  // Una escritura directa no se ve hasta invalidar: demuestra que se usa la caché.
  await db.query('UPDATE items SET stock = 5 WHERE id = ?', [item.id]);
  assert.equal((await call('user', 'GET', search)).json.items[0].stock, 2);

  const reordered = await call('maker', 'PATCH', own, {
    stock: 0, imageLayout: [{ id: item.images[1].id, altText: 'Detalle' }],
  });
  assert.equal(reordered.status, 200, JSON.stringify(reordered.json));
  assert.deepEqual(reordered.json.item.images.map((image) => image.altText), ['Detalle']);
  assert.equal(reordered.json.item.name, name);
  assert.equal(stored('items').length, 1);
  const soldOut = (await call('user', 'GET', search)).json.items[0];
  assert.equal(soldOut.available, false);
  const foreign = await call('maker', 'PATCH', own, { imageLayout: [{ id: randomUUID() }] });
  assert.equal(foreign.status, 422);
  assert.equal((await call('maker', 'PATCH', own, { name: ' ' })).status, 422);
  assert.equal((await call('maker', 'PATCH', own, {})).status, 400);

  const mine = await call('maker', 'GET', '/artisan/items?filter=low&sort=stock');
  assert.deepEqual(mine.json.summary, { total: 1, available: 0, lowStock: 1, outOfStock: 1, units: 0 });
  assert.equal(mine.json.items.length, 1);

  const artisanId = soldOut.artisan.id;
  const detail = `/items/${item.id}`;
  assert.equal((await call('user', 'GET', `/items?artisanId=${artisanId}`)).json.pagination.total, 1);
  assert.equal((await call('user', 'GET', detail)).json.item.images.length, 1);
  await db.query("UPDATE accounts SET status = 'inactive' WHERE id = ?", [ids.maker]);
  await invalidateCatalog();
  assert.equal((await call('user', 'GET', detail)).status, 404);
  assert.equal((await call('user', 'GET', `/artisans/${artisanId}`)).status, 404);
  assert.equal((await call('user', 'GET', search)).json.pagination.total, 0);
  await db.query("UPDATE accounts SET status = 'active' WHERE id = ?", [ids.maker]);
  await invalidateCatalog();
  assert.equal((await call('user', 'GET', detail)).status, 200);

  assert.equal((await call('maker', 'DELETE', own)).status, 200);
  assert.equal((await call('maker', 'DELETE', own)).status, 404);
  assert.equal((await call('user', 'GET', detail)).status, 404);
  const [row] = await db.query('SELECT deleted_at FROM items WHERE id = ?', [item.id]);
  assert.ok(row.deleted_at);
  assert.equal(stored('items').length, 1);
});

test('perfil del artesano', async () => {
  const { json } = await call('maker', 'GET', '/artisan/profile');
  const publicPage = `/artisans/${json.profile.id}`;
  assert.equal((await call('user', 'GET', publicPage)).json.artisan.displayName, 'Taller maker');

  const updated = await call('maker', 'PATCH', '/artisan/profile',
    form({ displayName: 'Taller nuevo', location: 'Granada' }, { avatar: [PNG], cover: [PNG] }));
  assert.equal(updated.status, 200, JSON.stringify(updated.json));
  const { artisan } = (await call('user', 'GET', publicPage)).json;
  assert.equal(artisan.displayName, 'Taller nuevo');
  assert.equal(artisan.avatarUrl, updated.json.profile.avatarUrl);

  await call('maker', 'PATCH', '/artisan/profile', form({}, { avatar: [PNG] }));
  assert.equal(stored('avatars').length, 1);
  const bad = await call('maker', 'PATCH', '/artisan/profile',
    form({}, { avatar: [PNG], cover: [Buffer.from('no')] }));
  assert.ok(bad.json.error.fields.cover);
  assert.equal(stored('avatars').length, 1);
  const cleared = await call('maker', 'PATCH', '/artisan/profile', { removeCover: true, location: '' });
  assert.equal(cleared.json.profile.coverUrl, null);
  assert.equal(cleared.json.profile.location, null);
  assert.equal(stored('covers').length, 0);
  assert.equal((await call('user', 'GET', '/artisan/profile')).status, 403);
});