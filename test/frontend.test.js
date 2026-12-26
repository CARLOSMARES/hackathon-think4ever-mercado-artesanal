'use strict';

// Ejecuta la interfaz real en jsdom contra la API y MySQL.
process.env.RATE_LIMIT_AUTH_MAX = '50';
process.env.REDIS_HOST = '';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { after, before, test } = require('node:test');
const { JSDOM } = require('jsdom');
const createApp = require('../src/app');
const db = require('../src/db');
const cache = require('../src/services/cache');

const run = randomUUID();
const emails = { user: `ui-user-${run}@test.invalid`, artisan: `ui-artisan-${run}@test.invalid` };
const password = `a1${randomUUID()}`;
const publicDir = path.join(__dirname, '..', 'public');
const nativeFetch = global.fetch;
let server;
let base;
let dom;
let cookie = '';

const $ = (selector) => dom.window.document.querySelector(selector);

async function until(check, label) {
  for (let i = 0; i < 200; i += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`No se cumplió: ${label}. Página: ${dom.window.location.hash}`);
}

function type(selector, value) {
  $(selector).value = value;
  $(selector).dispatchEvent(new dom.window.Event('input', { bubbles: true }));
}
const submit = (selector) =>
  $(selector).dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
const go = (hash) => { dom.window.location.hash = hash; };
const menuLabels = (selector) =>
  [...dom.window.document.querySelectorAll(`${selector} .nav-item`)].map((el) => el.textContent.trim());

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  dom = new JSDOM(fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8'), { url: `${base}/` });
  dom.window.scrollTo = () => {};
  global.window = dom.window;
  global.document = dom.window.document;
  global.fetch = async (url, options = {}) => {
    assert.doesNotMatch(url, /^\//, 'las URL deben ser relativas');
    const res = await nativeFetch(new URL(url, dom.window.document.baseURI), {
      ...options, headers: { ...options.headers, ...(cookie ? { Cookie: cookie } : {}) },
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = /Expires=Thu, 01 Jan 1970/.test(set) ? '' : set.split(';')[0];
    return res;
  };
  await import('../public/js/app.js');
});

after(async () => {
  const list = Object.values(emails);
  try {
    await db.query('DELETE FROM email_jobs WHERE recipient IN (?)', [list]);
    await db.query(
      'DELETE p FROM artisan_profiles p JOIN accounts a ON a.id = p.account_id WHERE a.email IN (?)', [list]
    );
    await db.query('DELETE FROM accounts WHERE email IN (?)', [list]);
  } finally {
    global.fetch = nativeFetch;
    dom.window.close();
    server.closeAllConnections();
    server.close();
    await db.close();
    await cache.close();
  }
});

test('sirve todos los recursos de la página con rutas relativas', async () => {
  const urls = [...dom.window.document.querySelectorAll('link[href], script[src]')]
    .map((el) => el.getAttribute('href') || el.getAttribute('src'));
  assert.ok(urls.length >= 6);
  for (const url of [...urls, 'vendor/fontawesome/webfonts/fa-solid-900.woff2']) {
    assert.doesNotMatch(url, /^(\/|https?:)/);
    const res = await nativeFetch(`${base}/${url}`);
    assert.equal(res.status, 200, url);
    await res.arrayBuffer();
  }
});

test('las plantillas escapan los valores', async () => {
  const { html, render } = await import('../public/js/core/html.js');
  const target = dom.window.document.createElement('div');
  render(target, html`<p title="${'"><b>'}">${'<img src=x>'}</p>`);
  assert.equal(target.children.length, 1);
  assert.equal(target.querySelector('img'), null);
  assert.equal(target.firstChild.title, '"><b>');
});

test('registro, acceso por rol, menús y cierre de sesión', async () => {
  await until(() => $('#login_form'), 'acceso inicial');
  assert.equal($('[name="login_role"]'), null);
  assert.doesNotMatch($('#app').textContent, /demostración|Entrar como/);

  submit('#login_form');
  assert.equal($('#login_email_error').textContent, 'Este campo es obligatorio.');

  // Artesano
  go('#register');
  await until(() => $('#registerForm'), 'registro');
  assert.equal($('#regArtisan').hidden, true);
  $('input[value="artisan"]').click();
  assert.equal($('#regArtisan').hidden, false);
  type('#reg_name', 'Lucía Prueba');
  type('#reg_email', emails.artisan);
  type('#reg_password', 'soloLetras');
  submit('#registerForm');
  assert.match($('#reg_password_error').textContent, /letra y un número/);
  assert.equal($('#reg_shop_name_error').hidden, false);
  type('#reg_password', password);
  type('#reg_shop_name', 'Taller <b>Luz</b>');
  type('#reg_location', 'Granada');
  type('#reg_description', 'Barro y gres');
  submit('#registerForm');
  await until(() => $('#login_notice'), 'cuenta creada');
  assert.equal($('#login_email').value, emails.artisan);
  const [profile] = await db.query(
    'SELECT p.* FROM artisan_profiles p JOIN accounts a ON a.id = p.account_id WHERE a.email = ?', [emails.artisan]
  );
  assert.deepEqual(
    [profile.display_name, profile.location, profile.bio], ['Taller <b>Luz</b>', 'Granada', 'Barro y gres']
  );

  type('#login_password', 'incorrecta');
  submit('#login_form');
  await until(() => !$('#login_error').hidden, 'credenciales incorrectas');
  assert.match($('#login_error').textContent, /no son correctos/);
  type('#login_password', password);
  submit('#login_form');
  await until(() => $('.artisan-sidebar'), 'panel del artesano');
  assert.deepEqual(menuLabels('.artisan-sidebar'), ['Mis artículos', 'Ventas y pedidos', 'Mi perfil']);
  go('#artisan_items');
  await until(() => $('h1')?.textContent === 'Mis artículos', 'mis artículos');
  assert.equal($('.artisan-sidebar'), null);

  // El rol impide abrir pantallas ajenas.
  go('#admin_accounts');
  await until(() => $('.artisan-sidebar'), 'vuelta al panel propio');
  assert.equal(dom.window.location.hash, '#artisan_dashboard');
  $('[data-action="logout"]').click();
  await until(() => $('#login_form'), 'sesión cerrada');
  assert.equal(cookie, '');

  // Usuario: correo repetido, alta y regreso a la pantalla solicitada.
  go('#register');
  await until(() => $('#registerForm'), 'segundo registro');
  type('#reg_name', 'Ana Prueba');
  type('#reg_email', emails.artisan);
  type('#reg_password', password);
  submit('#registerForm');
  await until(() => !$('#reg_email_error').hidden, 'correo repetido');
  assert.match($('#reg_email_error').textContent, /no está disponible/);
  type('#reg_email', emails.user);
  submit('#registerForm');
  await until(() => $('#login_notice'), 'usuario creado');
  go('#purchase_detail?id=1');
  await until(() => /Inicia sesión/.test($('#login_notice')?.textContent), 'pantalla protegida');
  type('#login_email', emails.user);
  type('#login_password', password);
  submit('#login_form');
  await until(() => $('h1')?.textContent === 'Detalle de la compra', 'regreso al detalle');
  assert.equal(dom.window.location.hash, '#purchase_detail?id=1');
  assert.equal($('.user-navbar'), null);
  go('#shop');
  await until(() => $('.user-navbar'), 'tienda');
  assert.deepEqual(menuLabels('.user-navbar'), ['Carrito', 'Lista de deseos', 'Mis compras', 'Cerrar sesión']);
});