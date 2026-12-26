'use strict';

// Envía los errores de los controladores asíncronos al manejador de errores.
module.exports = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};