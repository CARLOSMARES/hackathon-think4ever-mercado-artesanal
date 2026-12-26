'use strict';

const profiles = require('../services/artisan-profile');
const asyncHandler = require('./async-handler');
const { requireRole } = require('./auth');

// El artesano se deduce de la sesión; nunca se acepta un identificador del cliente.
const requireArtisan = [
  requireRole('artisan'),
  asyncHandler(async (req, res, next) => {
    req.artisanId = (await profiles.findByAccount(req.account.id)).id;
    next();
  }),
];

module.exports = requireArtisan;