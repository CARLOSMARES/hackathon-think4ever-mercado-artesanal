'use strict';

const nodemailer = require('nodemailer');
const config = require('../config');
const db = require('../db');
const templates = require('../emails/templates');
const { toCents, fromCents } = require('./money');

const MAX_RETRIES = 3;
const MAX_ATTEMPTS = MAX_RETRIES + 1; // El primer envío no es un reintento.
const BACKOFF_SECONDS = 60; // Se duplica: 1, 2 y 4 minutos.
const LEASE_SECONDS = 600; // Muy superior a los tiempos de espera de SMTP.
const POLL_MS = 15000;
const BATCH_SIZE = 10;

// next_attempt_at indica el próximo intento de un trabajo pendiente y el fin de
// la reserva de uno en proceso, que se recupera si el proceso se interrumpió.
const DUE = "status IN ('pending', 'processing') AND next_attempt_at <= CURRENT_TIMESTAMP";

function missingSettings(smtp) {
  const missing = [];
  if (!smtp.host) missing.push('SMTP_HOST');
  if (!smtp.from) missing.push('MAIL_FROM');
  if (smtp.user && !smtp.password) missing.push('SMTP_PASSWORD');
  if (smtp.password && !smtp.user) missing.push('SMTP_USER');
  return missing;
}

function createTransport(smtp) {
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    // Las credenciales nunca viajan sin cifrar.
    requireTLS: !smtp.secure && Boolean(smtp.user),
    auth: smtp.user ? { user: smtp.user, pass: smtp.password } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

// Solo códigos: los mensajes de SMTP pueden incluir direcciones o credenciales.
function describeError(err) {
  const codes = [err.code, err.responseCode].filter((code) => /^\w{1,40}$/.test(String(code ?? '')));
  return codes.join(' ') || 'INTERNAL_ERROR';
}

const link = (hash) => (config.frontendUrl ? `${config.frontendUrl}/#${hash}` : null);

async function render(job) {
  const payload = typeof job.payload === 'string' ? JSON.parse(job.payload) : job.payload;
  if (job.type === 'welcome') {
    return templates.welcome({ fullName: payload.fullName, loginUrl: link('login') });
  }
  if (job.type === 'order_confirmation') {
    const [order] = await db.query('SELECT order_number, total_amount FROM orders WHERE id = ?', [payload.orderId]);
    if (!order) throw Object.assign(new Error('Pedido no encontrado'), { code: 'ORDER_NOT_FOUND' });
    const lines = await db.query(
      'SELECT item_name, unit_price, quantity FROM order_items WHERE order_id = ? ORDER BY item_name, id',
      [payload.orderId]
    );
    return templates.orderConfirmation({
      fullName: payload.fullName,
      orderNumber: order.order_number,
      totalAmount: order.total_amount,
      items: lines.map((line) => ({
        name: line.item_name,
        quantity: line.quantity,
        subtotal: fromCents(toCents(line.unit_price) * line.quantity),
      })),
      orderUrl: link(`purchase_detail?id=${encodeURIComponent(payload.orderId)}`),
    });
  }
  throw Object.assign(new Error('Tipo de correo desconocido'), { code: 'UNKNOWN_EMAIL_TYPE' });
}

function createEmailWorker({ smtp = config.smtp, transport } = {}) {
  const missing = missingSettings(smtp);
  let mailer = transport;
  let active = false;
  let current = null;
  let again = false;
  let timer = null;
  let databaseFailing = false;

  // Reserva y envía un trabajo. Devuelve su nuevo estado, o null si no
  // corresponde procesarlo ahora o lo reservó otro proceso.
  async function processJob(id) {
    if (missing.length) return null;
    const [job] = await db.query(
      `SELECT id, type, recipient, payload, attempts FROM email_jobs WHERE id = ? AND ${DUE}`, [id]
    );
    if (!job) return null;
    if (job.attempts >= MAX_ATTEMPTS) {
      const closed = await db.query(
        `UPDATE email_jobs SET status = 'failed', last_error = 'INTERRUPTED'
         WHERE id = ? AND attempts = ? AND ${DUE}`,
        [id, job.attempts]
      );
      return closed.affectedRows === 1 ? 'failed' : null;
    }

    // El número de intento identifica la reserva: solo un proceso la obtiene.
    const attempt = job.attempts + 1;
    const claimed = await db.query(
      `UPDATE email_jobs SET status = 'processing', attempts = ?,
         next_attempt_at = CURRENT_TIMESTAMP + INTERVAL ? SECOND
       WHERE id = ? AND attempts = ? AND ${DUE}`,
      [attempt, LEASE_SECONDS, id, job.attempts]
    );
    if (claimed.affectedRows !== 1) return null;

    let status = 'sent';
    let error = null;
    try {
      const message = await render(job);
      mailer = mailer || createTransport(smtp);
      await mailer.sendMail({
        ...message,
        from: smtp.from,
        to: { name: '', address: job.recipient },
        // Estable entre reintentos, para que un duplicado sea reconocible.
        messageId: `<${job.id}@mercado-artesanal>`,
      });
    } catch (err) {
      error = describeError(err);
      status = attempt >= MAX_ATTEMPTS ? 'failed' : 'pending';
    }
    await db.query(
      `UPDATE email_jobs SET status = ?, last_error = ?,
         next_attempt_at = CURRENT_TIMESTAMP + INTERVAL ? SECOND
       WHERE id = ? AND status = 'processing' AND attempts = ?`,
      [status, error, status === 'pending' ? BACKOFF_SECONDS * 2 ** (attempt - 1) : 0, id, attempt]
    );
    if (error) {
      const outcome = status === 'failed' ? 'sin más reintentos' : 'se reintentará';
      console.warn(`[email] Falló el trabajo ${id} (intento ${attempt} de ${MAX_ATTEMPTS}, ${outcome}): ${error}`);
    }
    return status;
  }

  async function processDue() {
    const jobs = await db.query(
      `SELECT id FROM email_jobs WHERE ${DUE} ORDER BY next_attempt_at, id LIMIT ?`, [BATCH_SIZE]
    );
    for (const { id } of jobs) {
      if (!active) return;
      await processJob(id);
    }
    if (jobs.length === BATCH_SIZE) again = true;
  }

  function run() {
    if (!active) return;
    if (current) {
      again = true;
      return;
    }
    clearTimeout(timer);
    current = processDue()
      .then(() => { databaseFailing = false; })
      .catch((err) => {
        if (!databaseFailing) console.error('[email] No se pudo procesar la cola:', describeError(err));
        databaseFailing = true;
      })
      .finally(() => {
        current = null;
        if (active) timer = setTimeout(run, again ? 0 : POLL_MS);
        again = false;
      });
  }

  return {
    start() {
      if (active) return;
      if (missing.length) {
        console.warn(`[email] Envío de correos desactivado. Falta configurar: ${missing.join(', ')}. ` +
          'Los correos quedan pendientes en la cola. Consulta docs/email.md.');
        return;
      }
      active = true;
      run();
    },
    // Adelanta la siguiente consulta de la cola; no hace nada si no está activo.
    wake: run,
    processJob,
    async stop() {
      active = false;
      clearTimeout(timer);
      await current;
      if (mailer) mailer.close();
    },
  };
}

module.exports = createEmailWorker();
module.exports.createEmailWorker = createEmailWorker;
module.exports.MAX_RETRIES = MAX_RETRIES;