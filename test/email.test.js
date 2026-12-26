'use strict';

process.env.REDIS_HOST = '';
process.env.FRONTEND_URL = 'https://tienda.example/app';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { after, test } = require('node:test');
const nodemailer = require('nodemailer');
const db = require('../src/db');
const cache = require('../src/services/cache');
const auth = require('../src/services/auth');
const templates = require('../src/emails/templates');
const { createEmailWorker, MAX_RETRIES } = require('../src/services/email-worker');

const run = randomUUID();
const smtp = { host: 'smtp.invalid', port: 587, secure: false, user: '', password: '', from: 'tienda@test.invalid' };
const emails = [];

// Solo se procesan trabajos por id: la cola puede tener correos reales.
function newEmail() {
  const email = `mail-${emails.length}-${run}@test.invalid`;
  emails.push(email);
  return email;
}

const register = (email) =>
  auth.register({ fullName: '<b>Ana</b>', email, password: randomUUID(), role: 'user' });
const jobOf = async (email) =>
  (await db.query('SELECT * FROM email_jobs WHERE recipient = ?', [email]))[0];
const makeDue = (id) =>
  db.query('UPDATE email_jobs SET next_attempt_at = CURRENT_TIMESTAMP - INTERVAL 1 SECOND WHERE id = ?', [id]);

async function silenced(method, work) {
  const original = console[method];
  const lines = [];
  console[method] = (...args) => lines.push(args.join(' '));
  try {
    await work();
  } finally {
    console[method] = original;
  }
  return lines;
}

after(async () => {
  try {
    await db.query('DELETE FROM email_jobs WHERE recipient IN (?)', [emails]);
    await db.query('DELETE FROM accounts WHERE email IN (?)', [emails]);
  } finally {
    await db.close();
    await cache.close();
  }
});

test('las plantillas escapan los datos y muestran el pedido', () => {
  const message = templates.orderConfirmation({
    fullName: '<script>x</script>', orderNumber: 'MA-1', totalAmount: '97.00',
    items: [{ name: 'Taza "A" & <B>', quantity: 2, subtotal: '97.00' }],
    orderUrl: 'https://tienda.example/#p?a=1&b="',
  });
  assert.doesNotMatch(message.html, /<script>|<B>|b=""/);
  assert.match(message.html, /Taza &quot;A&quot; &amp; &lt;B&gt; × 2/);
  assert.match(message.html, /97,00 €/);
  assert.match(message.subject, /MA-1/);
  assert.doesNotMatch(templates.welcome({ fullName: 'Ana', loginUrl: null }).html, /href/);
});

test('el registro y su correo se guardan o se revierten juntos', async () => {
  const email = newEmail();
  const { withTransaction } = db;
  db.withTransaction = (work) => withTransaction(async (connection) => {
    await work(connection);
    throw new Error('Fallo simulado');
  });
  try {
    await assert.rejects(register(email), /Fallo simulado/);
  } finally {
    db.withTransaction = withTransaction;
  }
  assert.equal(await jobOf(email), undefined);
  assert.equal((await db.query('SELECT id FROM accounts WHERE email = ?', [email])).length, 0);
  await register(email);
  assert.equal((await jobOf(email)).status, 'pending');
});

test('sin SMTP avisa una vez y conserva el trabajo', async () => {
  const email = newEmail();
  const worker = createEmailWorker({ smtp: { ...smtp, host: '', from: '' } });
  const lines = await silenced('warn', async () => {
    worker.start();
    await register(email);
    worker.wake();
    assert.equal(await worker.processJob((await jobOf(email)).id), null);
    await worker.stop();
  });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /SMTP_HOST, MAIL_FROM/);
  const job = await jobOf(email);
  assert.equal(job.status, 'pending');
  assert.equal(job.attempts, 0);
});

test('dos procesos envían el mismo trabajo una sola vez', async () => {
  const email = newEmail();
  await register(email);
  const { id } = await jobOf(email);
  const sent = [];
  const json = nodemailer.createTransport({ jsonTransport: true });
  const transport = {
    close() {},
    async sendMail(message) {
      sent.push(JSON.parse((await json.sendMail(message)).message));
    },
  };
  const workers = [1, 2].map(() => createEmailWorker({ smtp, transport }));
  const results = await Promise.all(workers.map((worker) => worker.processJob(id)));
  assert.deepEqual(results.filter(Boolean), ['sent']);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to[0].address, email);
  assert.match(sent[0].html, /&lt;b&gt;Ana&lt;\/b&gt;/);
  assert.match(sent[0].html, /https:\/\/tienda\.example\/app\/#login/);
  assert.equal((await jobOf(email)).status, 'sent');
});

test('tres reintentos con espera creciente y sin datos privados en el registro', async () => {
  const email = newEmail();
  await register(email);
  const { id } = await jobOf(email);
  let calls = 0;
  const transport = {
    close() {},
    async sendMail() {
      calls += 1;
      throw Object.assign(new Error(`secreto ${email}`), { code: 'EENVELOPE', responseCode: 450 });
    },
  };
  const worker = createEmailWorker({ smtp, transport });
  const lines = await silenced('warn', async () => {
    for (const minutes of [1, 2, 4]) {
      assert.equal(await worker.processJob(id), 'pending');
      const [{ wait }] = await db.query(
        'SELECT TIMESTAMPDIFF(SECOND, CURRENT_TIMESTAMP, next_attempt_at) AS wait FROM email_jobs WHERE id = ?', [id]
      );
      assert.ok(Math.abs(wait - minutes * 60) <= 5, `espera de ${wait} s`);
      assert.equal(await worker.processJob(id), null);
      await makeDue(id);
    }
    assert.equal(await worker.processJob(id), 'failed');
    await makeDue(id);
    assert.equal(await worker.processJob(id), null);
  });
  assert.equal(calls, 1 + MAX_RETRIES);
  assert.doesNotMatch(lines.join('\n'), /secreto|@test/);
  assert.equal((await jobOf(email)).last_error, 'EENVELOPE 450');
});

test('recupera un envío interrumpido sin superar el límite', async () => {
  const email = newEmail();
  await register(email);
  const { id } = await jobOf(email);
  const worker = createEmailWorker({ smtp, transport: { close() {}, async sendMail() {} } });
  await db.query("UPDATE email_jobs SET status = 'processing', attempts = 4 WHERE id = ?", [id]);
  await makeDue(id);
  assert.equal(await worker.processJob(id), 'failed');
  await db.query("UPDATE email_jobs SET status = 'processing', attempts = 1 WHERE id = ?", [id]);
  await makeDue(id);
  assert.equal(await worker.processJob(id), 'sent');
});

test('envía la confirmación con los datos guardados del pedido', async () => {
  const names = [newEmail(), newEmail()];
  const buyer = await register(names[0]);
  const maker = await auth.register({
    fullName: 'Taller', email: names[1], password: randomUUID(), role: 'artisan', displayName: 'Taller',
  });
  const [{ id: artisanId }] = await db.query('SELECT id FROM artisan_profiles WHERE account_id = ?', [maker.id]);
  const itemId = randomUUID();
  const orderId = randomUUID();
  const jobId = randomUUID();
  try {
    await db.query('INSERT INTO items SET ?', [
      { id: itemId, artisan_id: artisanId, name: 'Taza', description: 'x', price: '18.50', stock: 0 },
    ]);
    await db.query('INSERT INTO orders SET ?', [{
      id: orderId, order_number: `T-${orderId.slice(0, 8)}`, buyer_id: buyer.id, status: 'confirmed',
      total_amount: '37.00', idempotency_key: orderId,
    }]);
    await db.query('INSERT INTO order_items SET ?', [{
      order_id: orderId, item_id: itemId, artisan_id: artisanId, item_name: 'Taza <azul>',
      unit_price: '18.50', quantity: 2,
    }]);
    await db.query('INSERT INTO email_jobs SET ?', [{
      id: jobId, type: 'order_confirmation', recipient: names[0],
      payload: JSON.stringify({ orderId, fullName: 'Ana' }),
    }]);
    let message;
    const transport = { close() {}, async sendMail(value) { message = value; } };
    assert.equal(await createEmailWorker({ smtp, transport }).processJob(jobId), 'sent');
    assert.match(message.html, /Taza &lt;azul&gt; × 2/);
    assert.match(message.text, /Total: 37,00 €/);
    assert.ok(message.text.includes(`/#purchase_detail?id=${orderId}`));
  } finally {
    await db.query('DELETE FROM order_items WHERE order_id = ?', [orderId]);
    await db.query('DELETE FROM orders WHERE id = ?', [orderId]);
    await db.query('DELETE FROM items WHERE id = ?', [itemId]);
    await db.query('DELETE FROM artisan_profiles WHERE id = ?', [artisanId]);
  }
});