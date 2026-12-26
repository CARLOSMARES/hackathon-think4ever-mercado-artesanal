'use strict';

const express = require('express');
const config = require('../config');
const rateLimit = require('../middleware/rate-limit');
const sameOrigin = require('../middleware/same-origin');

const router = express.Router();

router.use('/health', require('./health'));
router.use(rateLimit({ name: 'general', ...config.rateLimit.general }));

router.use(sameOrigin);

// Los módulos de la API se montan aquí, después del límite general.
router.use('/auth', require('./auth'));
router.use('/artisan/profile', require('./artisan-profile'));
router.use('/artisan/items', require('./artisan-items'));
router.use('/artisan/sales', require('./artisan-sales'));
router.use('/artisan/dashboard', require('./artisan-dashboard'));
router.use('/accounts', require('./accounts'));
router.use('/cart', require('./cart'));
router.use('/wishlist', require('./wishlist'));
router.use('/orders', require('./orders'));
router.use(require('./catalog'));

module.exports = router;