'use strict';

const express = require('express');
const cart = require('../services/cart');
const asyncHandler = require('../middleware/async-handler');
const { requireRole } = require('../middleware/auth');
const { rules, validate, uuidParam } = require('../middleware/validate');

const router = express.Router();
router.param('itemId', uuidParam);
router.use(requireRole('user'));

router.get('/', asyncHandler(async (req, res) => {
  res.json({ cart: await cart.getCart(req.account.id) });
}));

router.post('/items', validate({
  itemId: rules.uuid({ required: true }),
  quantity: rules.positiveInteger({ default: 1, max: 100000 }),
}), asyncHandler(async (req, res) => {
  res.status(201).json({ cart: await cart.addItem(req.account.id, req.valid.body) });
}));

router.patch('/items/:itemId', validate({
  quantity: rules.positiveInteger({ required: true, max: 100000 }),
}), asyncHandler(async (req, res) => {
  const { quantity } = req.valid.body;
  res.json({ cart: await cart.updateItem(req.account.id, req.params.itemId, quantity) });
}));

router.delete('/items/:itemId', asyncHandler(async (req, res) => {
  res.json({ cart: await cart.removeItem(req.account.id, req.params.itemId) });
}));

module.exports = router;