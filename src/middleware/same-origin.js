'use strict';

const config = require('../config');
const { AppError } = require('../errors');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function hostOf(url) {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return null;
  }
}

function isAllowed(req) {
  const origin = req.get('origin');
  const originHost = origin ? hostOf(origin) : null;
  if (originHost && config.frontendUrl && originHost === hostOf(config.frontendUrl)) return true;

  const site = req.get('sec-fetch-site');
  if (site) return site === 'same-origin' || site === 'none';

  // Los clientes que no son navegadores no envían Origin.
  if (!origin) return true;
  const forwarded = (req.get('x-forwarded-host') || '').split(',')[0].trim();
  const hosts = [req.get('host'), forwarded].filter(Boolean).map((host) => host.toLowerCase());
  return originHost !== null && hosts.includes(originHost);
}

// Rechaza los cambios de estado iniciados desde otro sitio web.
module.exports = function sameOrigin(req, res, next) {
  if (SAFE_METHODS.has(req.method) || isAllowed(req)) return next();
  return next(new AppError(403, 'cross_site_request', 'La solicitud procede de un sitio no permitido.'));
};