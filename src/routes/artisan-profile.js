'use strict';

const express = require('express');
const profiles = require('../services/artisan-profile');
const asyncHandler = require('../middleware/async-handler');
const imageUpload = require('../middleware/upload');
const { requireRole } = require('../middleware/auth');
const { rules, checkPresent } = require('../middleware/validate');
const { badRequest } = require('../errors');

const router = express.Router();
const upload = imageUpload(2).fields([{ name: 'avatar', maxCount: 1 }, { name: 'cover', maxCount: 1 }]);

const flag = rules.oneOf({ values: [true, false, 'true', 'false'] });
const COLUMNS = { displayName: 'display_name', bio: 'bio', location: 'location' };
const profileSchema = {
  displayName: rules.string({ required: true, max: 120 }),
  bio: rules.multiline({ max: 600, default: null }),
  location: rules.string({ max: 150, default: null }),
  removeAvatar: flag,
  removeCover: flag,
};

router.use(requireRole('artisan'));

router.get('/', asyncHandler(async (req, res) => {
  res.json({ profile: await profiles.get(req.account.id) });
}));

router.patch('/', upload, asyncHandler(async (req, res) => {
  const body = checkPresent(profileSchema, req.body);
  const files = req.files || {};
  const values = {};
  for (const [field, column] of Object.entries(COLUMNS)) {
    if (body[field] !== undefined) values[column] = body[field];
  }
  const input = {
    values,
    avatar: files.avatar?.[0],
    cover: files.cover?.[0],
    removeAvatar: String(body.removeAvatar) === 'true',
    removeCover: String(body.removeCover) === 'true',
  };
  const hasChanges = Object.keys(values).length
    || input.avatar || input.cover || input.removeAvatar || input.removeCover;
  if (!hasChanges) throw badRequest('No has enviado ningún cambio.');
  res.json({ profile: await profiles.update(req.account.id, input) });
}));

module.exports = router;