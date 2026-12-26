export class ApiError extends Error {
  constructor(status, { code = 'unknown', message, fields = {}, details = {} } = {}) {
    super(message || 'Ha ocurrido un error inesperado. Inténtalo de nuevo.');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.details = details;
  }
}

let sessionExpired = () => {};
export function onSessionExpired(callback) {
  sessionExpired = callback;
}

// path empieza por "/", por ejemplo "/items". body admite un objeto o FormData.
// La URL es relativa porque la aplicación se publica bajo un prefijo.
export async function api(path, { method = 'GET', body, headers = {}, signal } = {}) {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  let response;
  let data;
  try {
    response = await fetch(`v1${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body === undefined || isForm ? body : JSON.stringify(body),
      signal,
    });
    data = await response.text();
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, {
      code: 'network_error',
      message: 'No se pudo conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.',
    });
  }
  try {
    data = data ? JSON.parse(data) : null;
  } catch {
    throw new ApiError(response.status, { code: 'invalid_response' });
  }
  if (response.ok) return data;
  const error = new ApiError(response.status, data?.error);
  // "invalid_credentials" también es 401, pero no indica una sesión caducada.
  if (error.code === 'unauthorized' && path !== '/auth/me' && path !== '/auth/logout') sessionExpired();
  throw error;
}