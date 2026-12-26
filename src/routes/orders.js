'use strict';

const express = require('express');
const orders = require('../services/orders');
const asyncHandler = require('../middleware/async-handler');
const { requireRole } = require('../middleware/auth');
const { rules, validate, uuidParam } = require('../middleware/validate');
const { badRequest } = require('../errors');

const router = express.Router();
router.param('id', uuidParam);
router.use(requireRole('user'));

// La clave identifica un intento de compra; el cliente la repite si reintenta.
function idempotencyKey(req, res, next) {
  const key = req.get('Idempotency-Key');
  if (!key || !/^[A-Za-z0-9_-]{8,100}$/.test(key)) {
    return next(badRequest(
      'Falta una clave de compra válida. Recarga el carrito e inténtalo de nuevo.', 'idempotency_key_required'
    ));
  }
  req.idempotencyKey = key;
  return next();
}

router.post('/', idempotencyKey, validate({
  // Total mostrado al comprador: si ya no coincide, se le avisa antes de comprar.
  expectedTotal: rules.positiveDecimal({ required: true, digits: 12 }),
  fullName: rules.string({ required: true, max: 150 }),
  address: rules.string({ required: true, max: 255 }),
  city: rules.string({ required: true, max: 100 }),
  postalCode: rules.pattern({
    required: true, pattern: /^\d{5}$/, message: 'Introduce un código postal de cinco cifras.',
  }),
  phone: rules.pattern({
    required: true, pattern: /^(?=.{6,40}$)\+?(?:[\s().-]*\d){6,15}$/, message: 'Introduce un teléfono válido.',
  }),
  notes: rules.multiline({ max: 500 }),
}), asyncHandler(async (req, res) => {
  const { expectedTotal, ...delivery } = req.valid.body;
  const result = await orders.checkout(req.account, {
    idempotencyKey: req.idempotencyKey, expectedTotal, delivery,
  });
  res.status(result.replayed ? 200 : 201).json(result);
}));

router.get('/', validate({
  status: rules.oneOf({ values: ['all', ...orders.STATUSES], default: 'all' }),
  page: rules.positiveInteger({ default: 1, max: 100000 }),
}, 'query'), asyncHandler(async (req, res) => {
  res.json(await orders.list(req.account.id, req.valid.query));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  res.json({ order: await orders.get(req.account.id, req.params.id) });
}));

module.exports = router;