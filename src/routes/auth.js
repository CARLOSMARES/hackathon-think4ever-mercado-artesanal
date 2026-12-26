'use strict';

const express = require('express');
const config = require('../config');
const auth = require('../services/auth');
const asyncHandler = require('../middleware/async-handler');
const rateLimit = require('../middleware/rate-limit');
const { rules, validate } = require('../middleware/validate');
const { requireAuth, setSessionCookie, clearSessionCookie } = require('../middleware/auth');

const router = express.Router();
const authLimit = rateLimit({ name: 'auth', ...config.rateLimit.auth });
const passwordLimit = rateLimit({
  name: 'password',
  ...config.rateLimit.auth,
  keyFor: (req) => req.account.id,
});

const currentPassword = rules.string({ required: true, trim: false, max: 1000 });

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.post('/register', authLimit, validate({
  fullName: rules.string({ required: true, max: 150 }),
  email: rules.email({ required: true }),
  password: rules.newPassword({ required: true }),
  role: rules.oneOf({
    required: true, values: ['user', 'artisan'], message: 'El tipo de cuenta no es válido.',
  }),
  displayName: rules.string({ max: 120 }),
  location: rules.string({ max: 150 }),
  bio: rules.multiline({ max: 600 }),
}), asyncHandler(async (req, res) => {
  res.status(201).json(await auth.register(req.valid.body));
}));

router.post('/login', authLimit, validate({
  email: rules.email({ required: true }),
  password: currentPassword,
}), asyncHandler(async (req, res) => {
  const { token, account, redirectTo } = await auth.login(req.valid.body);
  setSessionCookie(req, res, token);
  res.json({ account, redirectTo });
}));

router.post('/logout', requireAuth, (req, res) => {
  clearSessionCookie(req, res);
  res.json({ success: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ account: req.account });
});

router.post('/change-password', requireAuth, passwordLimit, validate({
  currentPassword,
  newPassword: rules.newPassword({ required: true }),
}), asyncHandler(async (req, res) => {
  const { token } = await auth.changePassword(req.account.id, req.valid.body);
  setSessionCookie(req, res, token);
  res.json({ success: true });
}));

module.exports = router;