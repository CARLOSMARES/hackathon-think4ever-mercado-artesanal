'use strict';

const express = require('express');
const db = require('../db');
const cache = require('../services/cache');
const asyncHandler = require('../middleware/async-handler');

const router = express.Router();

router.get('/', asyncHandler(async (req, res) => {
  let database = 'ok';
  try {
    await db.ping();
  } catch (err) {
    console.error('[health] La base de datos no responde:', err.code || err.message);
    database = 'error';
  }
  res.set('Cache-Control', 'no-store');
  res.status(database === 'ok' ? 200 : 503).json({
    status: database === 'ok' ? 'ok' : 'error',
    database,
    cache: cache.driver(),
  });
}));

module.exports = router;