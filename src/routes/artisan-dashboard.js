'use strict';

const express = require('express');
const sales = require('../services/sales');
const requireArtisan = require('../middleware/artisan');
const asyncHandler = require('../middleware/async-handler');

const router = express.Router();

router.get('/', requireArtisan, asyncHandler(async (req, res) => {
  res.json(await sales.dashboard(req.artisanId));
}));

module.exports = router;