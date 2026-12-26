'use strict';

const config = require('./src/config');
const createApp = require('./src/app');
const db = require('./src/db');
const cache = require('./src/services/cache');
const emailWorker = require('./src/services/email-worker');

if (!config.port) {
  console.error('Falta la variable de entorno PORT.');
  process.exit(1);
}

const server = createApp().listen(config.port, () => {
  console.log(`Mercado Artesanal listo en el puerto ${config.port}`);
  emailWorker.start();
});

server.on('error', (err) => {
  console.error('No se pudo iniciar el servidor:', err.message);
  process.exit(1);
});

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  setTimeout(() => process.exit(1), 10000).unref();
  const emailsStopped = emailWorker.stop();
  server.close(async () => {
    // El envío en curso necesita MySQL para guardar su resultado.
    await Promise.allSettled([emailsStopped]);
    await Promise.allSettled([db.close(), cache.close()]);
    process.exit(0);
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);