'use strict';

const express = require('express');
const sales = require('../services/sales');
const { STATUSES } = require('../services/orders');
const requireArtisan = require('../middleware/artisan');
const asyncHandler = require('../middleware/async-handler');
const { rules, validate, uuidParam } = require('../middleware/validate');
const { validationError } = require('../errors');

const router = express.Router();
router.param('orderId', uuidParam);
router.use(requireArtisan);

const filters = {
  from: rules.date(),
  to: rules.date(),
  itemId: rules.uuid(),
  status: rules.oneOf({ values: ['all', ...STATUSES], default: 'all' }),
};

function checkPeriod(req, res, next) {
  const { from, to } = req.valid.query;
  next(from && to && from > to
    ? validationError({ from: 'La fecha inicial no puede ser posterior a la fecha final.' })
    : undefined);
}

router.get('/', validate({
  ...filters,
  page: rules.positiveInteger({ default: 1, max: 100000 }),
}, 'query'), checkPeriod, asyncHandler(async (req, res) => {
  res.json(await sales.list(req.artisanId, req.valid.query));
}));

router.get('/summary', validate(filters, 'query'), checkPeriod, asyncHandler(async (req, res) => {
  res.json(await sales.summary(req.artisanId, req.valid.query));
}));

router.get('/:orderId', asyncHandler(async (req, res) => {
  res.json({ order: await sales.getOrder(req.artisanId, req.params.orderId) });
}));

module.exports = router;