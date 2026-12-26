'use strict';

const { invalidateCatalog } = require('./catalog');
const emailWorker = require('./email-worker');

function enqueueEmail(connection, type, recipient, payload) {
  return connection.query('INSERT INTO email_jobs (type, recipient, payload) VALUES (?, ?, ?)', [
    type, recipient, JSON.stringify(payload),
  ]);
}

// record: dentro de la transacción; si falla, se revierte toda la operación.
// published: después de confirmarla; sus fallos ya no pueden deshacerla.
const EVENTS = {
  // evt_account_registered -> notif_welcome
  'account.registered': {
    record: (connection, { email, fullName }) =>
      enqueueEmail(connection, 'welcome', email, { fullName }),
    published: [() => emailWorker.wake()],
  },
  // evt_order_confirmed -> notif_order
  'order.confirmed': {
    record: (connection, { email, fullName, orderId, orderNumber }) =>
      enqueueEmail(connection, 'order_confirmation', email, { orderId, orderNumber, fullName }),
    published: [invalidateCatalog, () => emailWorker.wake()],
  },
};

const record = (connection, name, payload) => EVENTS[name].record(connection, payload);

async function publish(name) {
  for (const handler of EVENTS[name].published) {
    try {
      await handler();
    } catch (err) {
      console.error(`[events] Falló una acción posterior a ${name}:`, err.code || err.name);
    }
  }
}

module.exports = { record, publish };