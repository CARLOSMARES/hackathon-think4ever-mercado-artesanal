'use strict';

const jwt = require('jsonwebtoken');
const auth = require('../services/auth');
const { forbidden, unauthorized } = require('../errors');
const asyncHandler = require('./async-handler');

const COOKIE_NAME = 'mercado_session';

const cookieOptions = (req) => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: req.secure,
  path: '/',
});

function setSessionCookie(req, res, token) {
  // La cookie caduca a la vez que el token firmado.
  const expires = new Date(jwt.decode(token).exp * 1000);
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(req), expires });
}

function clearSessionCookie(req, res) {
  res.clearCookie(COOKIE_NAME, cookieOptions(req));
}

// Consulta MySQL en cada solicitud: desactivar una cuenta surte efecto al instante.
const requireAuth = asyncHandler(async (req, res, next) => {
  const token = req.cookies[COOKIE_NAME];
  const account = typeof token === 'string' ? await auth.resolveSession(token) : null;
  if (!account) {
    if (token) clearSessionCookie(req, res);
    throw unauthorized();
  }
  req.account = account;
  res.set('Cache-Control', 'no-store');
  next();
});

// Uso: router.get('/ruta', requireRole('admin'), controlador)
const requireRole = (...roles) => [
  requireAuth,
  (req, res, next) => next(roles.includes(req.account.role) ? undefined : forbidden()),
];

module.exports = { requireAuth, requireRole, setSessionCookie, clearSessionCookie };