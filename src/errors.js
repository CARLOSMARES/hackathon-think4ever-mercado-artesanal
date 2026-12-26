'use strict';

class AppError extends Error {
  constructor(status, code, message, fields, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.details = details;
  }
}

module.exports = {
  AppError,
  badRequest: (message = 'La solicitud no es válida.', code = 'bad_request') =>
    new AppError(400, code, message),
  validationError: (fields) =>
    new AppError(422, 'validation_error', 'Revisa los campos indicados.', fields),
  unauthorized: (message = 'Inicia sesión para continuar.') =>
    new AppError(401, 'unauthorized', message),
  forbidden: (message = 'No tienes permiso para acceder.') =>
    new AppError(403, 'forbidden', message),
  notFound: (message = 'No se encontró el recurso solicitado.') =>
    new AppError(404, 'not_found', message),
  conflict: (message, code = 'conflict', details = undefined) =>
    new AppError(409, code, message, undefined, details),
};