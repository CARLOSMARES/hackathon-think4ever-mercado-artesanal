'use strict';

const express = require('express');
const wishlist = require('../services/wishlist');
const asyncHandler = require('../middleware/async-handler');
const { requireRole } = require('../middleware/auth');
const { rules, validate, uuidParam } = require('../middleware/validate');

const router = express.Router();
router.param('itemId', uuidParam);
router.use(requireRole('user'));

router.get('/', asyncHandler(async (req, res) => {
  res.json(await wishlist.list(req.account.id));
}));

router.post('/items', validate({
  itemId: rules.uuid({ required: true }),
}), asyncHandler(async (req, res) => {
  res.status(201).json(await wishlist.add(req.account.id, req.valid.body.itemId));
}));

router.delete('/items/:itemId', asyncHandler(async (req, res) => {
  res.json(await wishlist.remove(req.account.id, req.params.itemId));
}));

module.exports = router;