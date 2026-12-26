'use strict';

// MySQL devuelve DECIMAL como texto con dos decimales. Se opera en céntimos
// enteros para evitar errores de redondeo.
const toCents = (amount) => Number(amount.replace('.', ''));

const fromCents = (cents) =>
  `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

const formatEuros = (amount) => `${amount.replace('.', ',')} €`;

module.exports = { toCents, fromCents, formatEuros };