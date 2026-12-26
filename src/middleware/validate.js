'use strict';

const { badRequest, validationError } = require('../errors');

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

const isUuid = (value) => typeof value === 'string' && UUID_PATTERN.test(value);
const ok = (value) => ({ value });
const fail = (error) => ({ error });

// Crea una regla que gestiona los valores ausentes antes de comprobar el resto.
function rule(check) {
  return (options = {}) => (raw) => {
    if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
      if (options.required) return fail('Este campo es obligatorio.');
      return ok(options.default);
    }
    return check(raw, options);
  };
}

function wholeNumber(raw) {
  if (typeof raw !== 'number' && typeof raw !== 'string') return NaN;
  const value = /^\d+$/.test(String(raw).trim()) ? Number(raw) : NaN;
  return Number.isSafeInteger(value) ? value : NaN;
}

const rules = {
  string: rule((raw, { min = 0, max = 255, trim = true }) => {
    if (typeof raw !== 'string') return fail('Introduce un texto válido.');
    const value = trim ? raw.trim() : raw;
    if (value.length < min) return fail(`Introduce al menos ${min} caracteres.`);
    if (value.length > max) return fail(`Introduce como máximo ${max} caracteres.`);
    return ok(value);
  }),
  email: rule((raw) => {
    const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    return value.length <= 255 && EMAIL_PATTERN.test(value)
      ? ok(value)
      : fail('Introduce un correo electrónico válido.');
  }),
  // bcrypt solo procesa 72 bytes; una contraseña más larga quedaría recortada.
  newPassword: rule((raw) => {
    if (typeof raw !== 'string') return fail('Introduce un texto válido.');
    if (raw.length < 8) return fail('Introduce al menos 8 caracteres.');
    if (!/\p{L}/u.test(raw) || !/\d/.test(raw)) return fail('Incluye al menos una letra y un número.');
    if (Buffer.byteLength(raw) > 72) return fail('La contraseña es demasiado larga.');
    return ok(raw);
  }),
  oneOf: rule((raw, { values, message = 'Selecciona una opción válida.' }) =>
    values.includes(raw) ? ok(raw) : fail(message)),
  pattern: rule((raw, { pattern, message }) => {
    const value = typeof raw === 'string' ? raw.trim() : '';
    return pattern.test(value) ? ok(value) : fail(message);
  }),
  // Día real del calendario con formato AAAA-MM-DD.
  date: rule((raw) => {
    const value = typeof raw === 'string' ? raw.trim() : '';
    const parsed = /^20\d{2}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
    return parsed && !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)
      ? ok(value)
      : fail('Introduce una fecha válida.');
  }),
  uuid: rule((raw) => (isUuid(raw) ? ok(raw.toLowerCase()) : fail('El identificador no es válido.'))),
  positiveInteger: rule((raw, { max = 2147483647 }) => {
    const value = wholeNumber(raw);
    return value >= 1 && value <= max
      ? ok(value)
      : fail(`Introduce un número entero entre 1 y ${max}.`);
  }),
  nonNegativeInteger: rule((raw, { max = 2147483647 }) => {
    const value = wholeNumber(raw);
    return value >= 0 && value <= max
      ? ok(value)
      : fail(`Introduce un número entero entre 0 y ${max}.`);
  }),
  // Devuelve un texto con dos decimales para no perder precisión en DECIMAL.
  positiveDecimal: rule((raw, { digits = 8 }) => {
    const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(raw).trim());
    if (!match || match[1].length > digits || Number(match[0]) <= 0) {
      return fail('Introduce un importe mayor que cero, con dos decimales como máximo.');
    }
    return ok(`${Number(match[1])}.${(match[2] || '').padEnd(2, '0')}`);
  }),
};

// Los formularios multipart envían CRLF; así un salto de línea cuenta como un carácter.
rules.multiline = (options) => {
  const validateText = rules.string(options);
  return (raw) => validateText(typeof raw === 'string' ? raw.replace(/\r\n?/g, '\n') : raw);
};

function check(schema, input) {
  const source = input && typeof input === 'object' ? input : {};
  const values = {};
  const fields = {};
  for (const [name, validateField] of Object.entries(schema)) {
    const raw = Object.prototype.hasOwnProperty.call(source, name) ? source[name] : undefined;
    const result = validateField(raw);
    if (result.error) fields[name] = result.error;
    else if (result.value !== undefined) values[name] = result.value;
  }
  if (Object.keys(fields).length) throw validationError(fields);
  return values;
}

// Para cambios parciales: valida solo los campos que se han enviado.
function checkPresent(schema, input) {
  const source = input && typeof input === 'object' ? input : {};
  const present = Object.entries(schema).filter(([name]) =>
    Object.prototype.hasOwnProperty.call(source, name));
  return check(Object.fromEntries(present), source);
}

// Guarda en req.valid[source] solo los campos declarados y validados.
const validate = (schema, source = 'body') => (req, res, next) => {
  try {
    req.valid = { ...req.valid, [source]: check(schema, req[source]) };
    next();
  } catch (err) {
    next(err);
  }
};

// Uso: router.param('id', uuidParam)
function uuidParam(req, res, next, value) {
  next(isUuid(value) ? undefined : badRequest('El identificador no es válido.', 'invalid_id'));
}

module.exports = { rules, check, checkPresent, validate, uuidParam, isUuid };