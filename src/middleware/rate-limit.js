'use strict';

const cache = require('../services/cache');
const { AppError } = require('../errors');
const asyncHandler = require('./async-handler');

// Limita las solicitudes por ventana de tiempo; por defecto, según la IP.
function rateLimit({ name, max, windowSeconds, keyFor = (req) => req.ip }) {
  return asyncHandler(async (req, res, next) => {
    const { count, resetMs } = await cache.increment(`rate:${name}:${keyFor(req)}`, windowSeconds);
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(Math.max(max - count, 0)));
    if (count > max) {
      res.set('Retry-After', String(Math.max(Math.ceil(resetMs / 1000), 1)));
      throw new AppError(
        429, 'rate_limited', 'Has realizado demasiadas solicitudes. Espera un momento e inténtalo de nuevo.'
      );
    }
    next();
  });
}

module.exports = rateLimit;