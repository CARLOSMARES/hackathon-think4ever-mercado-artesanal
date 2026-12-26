'use strict';

const path = require('path');

const rootDir = path.join(__dirname, '..');
// dotenv no sustituye las variables que ya proporciona el entorno.
require('dotenv').config({ path: path.join(rootDir, '.env') });

const env = process.env;

function text(name, fallback = '') {
  const value = env[name];
  return value === undefined || value.trim() === '' ? fallback : value.trim();
}

function integer(name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = text(name);
  if (raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`La variable ${name} debe ser un número entero entre ${min} y ${max}.`);
  }
  return value;
}

function boolean(name, fallback) {
  const raw = text(name).toLowerCase();
  if (raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw);
}

const jwtSecret = text('JWT_SECRET');
if (jwtSecret.length < 32) {
  throw new Error('Falta un JWT_SECRET de al menos 32 caracteres. Ejecuta "npm run setup:env".');
}

const config = {
  env: text('NODE_ENV', 'development'),
  rootDir,
  port: integer('PORT', null, { min: 1, max: 65535 }),
  frontendUrl: text('FRONTEND_URL').replace(/\/+$/, ''),
  trustProxy: integer('TRUST_PROXY', 1),
  db: {
    host: text('DB_HOST', text('MYSQL_HOST')),
    port: integer('DB_PORT', integer('MYSQL_PORT', undefined, { min: 1 }), { min: 1, max: 65535 }),
    user: text('DB_USER', text('MYSQL_USER')),
    // La contraseña se usa tal cual, sin recortar espacios.
    password: env.DB_PASSWORD ?? env.MYSQL_PASSWORD ?? '',
    database: text('DB_NAME', text('DB_DATABASE', text('MYSQL_DATABASE'))),
  },
  jwt: {
    secret: jwtSecret,
    expiresIn: text('JWT_EXPIRES_IN', '8h'),
  },
  rateLimit: {
    general: {
      max: integer('RATE_LIMIT_MAX', 300, { min: 1 }),
      windowSeconds: integer('RATE_LIMIT_WINDOW_SECONDS', 60, { min: 1 }),
    },
    auth: {
      max: integer('RATE_LIMIT_AUTH_MAX', 10, { min: 1 }),
      windowSeconds: integer('RATE_LIMIT_AUTH_WINDOW_SECONDS', 900, { min: 1 }),
    },
  },
  idempotencyTtlSeconds: integer('IDEMPOTENCY_TTL_SECONDS', 86400, { min: 1 }),
  catalogCacheTtlSeconds: integer('CATALOG_CACHE_TTL_SECONDS', 60, { min: 1 }),
  smtp: {
    enabled: text('SMTP_HOST') !== '',
    host: text('SMTP_HOST'),
    port: integer('SMTP_PORT', 587, { min: 1, max: 65535 }),
    // El puerto 465 usa TLS desde el inicio; los demás, STARTTLS.
    secure: boolean('SMTP_SECURE', text('SMTP_PORT') === '465'),
    user: text('SMTP_USER'),
    password: env.SMTP_PASSWORD ?? '',
    from: text('MAIL_FROM'),
  },
  uploads: {
    dir: path.resolve(rootDir, text('UPLOADS_DIR', 'uploads')),
    maxBytes: integer('UPLOAD_MAX_MB', 5, { min: 1, max: 100 }) * 1024 * 1024,
  },
  redis: {
    enabled: text('REDIS_HOST') !== '',
    host: text('REDIS_HOST'),
    port: integer('REDIS_PORT', 6379, { min: 1, max: 65535 }),
    password: env.REDIS_PASSWORD || undefined,
  },
};

module.exports = config;