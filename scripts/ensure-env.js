'use strict';

// Crea o completa .env con un JWT_SECRET aleatorio. Nunca muestra el secreto.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const envPath = path.join(__dirname, '..', '.env');
const current = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';

if (/^JWT_SECRET=\S{32,}\s*$/m.test(current)) {
  console.log('.env ya contiene JWT_SECRET; no se ha modificado.');
} else {
  const line = `JWT_SECRET=${crypto.randomBytes(48).toString('hex')}`;
  const rest = current.replace(/^JWT_SECRET=.*(\r?\n|$)/gm, '');
  const separator = rest && !rest.endsWith('\n') ? '\n' : '';
  fs.writeFileSync(envPath, `${rest}${separator}${line}\n`, { mode: 0o600 });
  console.log('JWT_SECRET aleatorio guardado en .env.');
}