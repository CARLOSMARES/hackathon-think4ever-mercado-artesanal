'use strict';

const express = require('express');
const catalog = require('../services/catalog');
const asyncHandler = require('../middleware/async-handler');
const { requireRole } = require('../middleware/auth');
const { rules, validate, uuidParam } = require('../middleware/validate');

const router = express.Router();
router.param('id', uuidParam);

router.get('/items', requireRole('user'), validate({
  q: rules.string({ max: 100 }),
  artisanId: rules.uuid(),
  category: rules.string({ max: 100 }),
  sort: rules.oneOf({ values: catalog.SORTS, default: 'recent' }),
  page: rules.positiveInteger({ default: 1, max: 100000 }),
}, 'query'), asyncHandler(async (req, res) => {
  res.json(await catalog.listItems(req.valid.query));
}));

router.get('/items/:id', requireRole('user'), asyncHandler(async (req, res) => {
  res.json({ item: await catalog.getItem(req.params.id) });
}));

// Los artículos del artesano se obtienen con GET /v1/items?artisanId=...
router.get('/artisans/:id', requireRole('user'), asyncHandler(async (req, res) => {
  res.json({ artisan: await catalog.getArtisan(req.params.id) });
}));

module.exports = router;