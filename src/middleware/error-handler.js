'use strict';

const { AppError, badRequest, conflict, notFound } = require('../errors');

const UPLOAD_MESSAGES = {
  LIMIT_FILE_SIZE: 'El archivo supera el tamaño permitido.',
  LIMIT_FILE_COUNT: 'Has seleccionado demasiados archivos.',
  LIMIT_UNEXPECTED_FILE: 'Has enviado un archivo no esperado o demasiados archivos.',
};

function translate(err) {
  if (err instanceof AppError) return err;
  if (err.type === 'entity.parse.failed') {
    return badRequest('El formato de los datos enviados no es válido.', 'invalid_json');
  }
  if (err.type === 'entity.too.large') {
    return new AppError(413, 'payload_too_large', 'Los datos enviados son demasiado grandes.');
  }
  if (err.name === 'MulterError') {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return new AppError(
      status, 'upload_error', UPLOAD_MESSAGES[err.code] || 'No se pudo procesar el archivo.'
    );
  }
  if (err.code === 'ER_DUP_ENTRY') return conflict('Ya existe un registro con esos datos.');
  if (err instanceof URIError) return badRequest('La dirección solicitada no es válida.');
  return null;
}

function notFoundHandler(req, res, next) {
  next(notFound());
}

// Express identifica los manejadores de errores por sus cuatro argumentos.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  let known = translate(err);
  if (!known) {
    console.error(`[error] ${req.method} ${req.path}`, err);
    known = new AppError(500, 'internal_error', 'Ha ocurrido un error inesperado. Inténtalo de nuevo.');
  }
  const error = { code: known.code, message: known.message };
  if (known.fields) error.fields = known.fields;
  if (known.details) error.details = known.details;
  return res.status(known.status).json({ error });
}

module.exports = { notFoundHandler, errorHandler };