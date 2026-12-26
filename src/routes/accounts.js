'use strict';

const express = require('express');
const accounts = require('../services/accounts');
const asyncHandler = require('../middleware/async-handler');
const { requireRole } = require('../middleware/auth');
const { rules, checkPresent, validate, uuidParam } = require('../middleware/validate');
const { badRequest, validationError } = require('../errors');

const router = express.Router();
router.param('id', uuidParam);
router.use(requireRole('admin'));

const accountSchema = {
  fullName: rules.string({ required: true, max: 150 }),
  email: rules.email({ required: true }),
};

router.get('/summary', asyncHandler(async (req, res) => {
  res.json(await accounts.summary());
}));

router.get('/', validate({
  q: rules.string({ max: 100 }),
  role: rules.oneOf({ values: ['all', ...accounts.MANAGED_ROLES], default: 'all' }),
  status: rules.oneOf({ values: ['all', ...accounts.STATUSES], default: 'all' }),
  page: rules.positiveInteger({ default: 1, max: 100000 }),
}, 'query'), asyncHandler(async (req, res) => {
  res.json(await accounts.list(req.valid.query));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  res.json({ account: await accounts.get(req.params.id) });
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const body = req.body || {};
  if (body.role !== undefined) throw validationError({ role: 'El rol no se puede modificar.' });
  const values = checkPresent(accountSchema, body);
  if (!Object.keys(values).length) throw badRequest('No has enviado ningún cambio.');
  res.json({ account: await accounts.update(req.params.id, values) });
}));

router.patch('/:id/status', validate({
  status: rules.oneOf({ required: true, values: accounts.STATUSES }),
}), asyncHandler(async (req, res) => {
  res.json({ account: await accounts.setStatus(req.params.id, req.valid.body.status) });
}));

module.exports = router;