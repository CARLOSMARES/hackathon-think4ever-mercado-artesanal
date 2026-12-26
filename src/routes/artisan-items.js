'use strict';

const express = require('express');
const items = require('../services/artisan-items');

const { CATEGORIES } = require('../services/items');
const asyncHandler = require('../middleware/async-handler');
const imageUpload = require('../middleware/upload');
const requireArtisan = require('../middleware/artisan');
const { rules, check, checkPresent, validate, uuidParam, isUuid } = require('../middleware/validate');
const { badRequest, validationError } = require('../errors');

const router = express.Router();
const upload = imageUpload(items.MAX_IMAGES).array('images', items.MAX_IMAGES);

const itemSchema = {
  name: rules.string({ required: true, max: 150 }),
  description: rules.multiline({ required: true, max: 600 }),
  price: rules.positiveDecimal({ required: true }),
  stock: rules.nonNegativeInteger({ required: true }),
  category: rules.oneOf({ required: true, values: CATEGORIES, message: 'Elige una categoría.' }),
  materials: rules.string({ max: 255, default: null }),
};

// imageLayout: orden final, p. ej. [{"id":"<uuid>"},{"upload":0,"altText":"Vista frontal"}].
// "upload" es la posición del archivo dentro del campo images.
function parseLayout(raw, fileCount) {
  if (raw === undefined) return null;
  const fail = () => validationError({ images: 'El orden de las imágenes no es válido.' });
  let entries = raw;
  if (typeof raw === 'string') {
    try {
      entries = JSON.parse(raw);
    } catch {
      throw fail();
    }
  }
  if (!Array.isArray(entries)) throw fail();
  const seen = new Set();
  const layout = entries.map((entry) => {
    if (!entry || typeof entry !== 'object') throw fail();
    const { id, upload: index, altText } = entry;
    const isExisting = isUuid(id) && index === undefined;
    const isNew = id === undefined && Number.isInteger(index) && index >= 0 && index < fileCount;
    if (!isExisting && !isNew) throw fail();
    const reference = isExisting ? { id: id.toLowerCase() } : { upload: index };
    const key = JSON.stringify(reference);
    if (seen.has(key)) throw fail();
    seen.add(key);
    if (altText === undefined) return reference;
    if (altText !== null && (typeof altText !== 'string' || altText.trim().length > 255)) {
      throw validationError({ images: 'El texto alternativo admite como máximo 255 caracteres.' });
    }
    return { ...reference, altText: (altText || '').trim() || null };
  });
  // Cada archivo enviado debe tener un lugar en el orden final.
  if (layout.filter((entry) => entry.upload !== undefined).length !== fileCount) throw fail();
  return layout;
}

function readInput(req, validateBody) {
  const files = req.files || [];
  const body = req.body || {};
  return { files, values: validateBody(itemSchema, body), layout: parseLayout(body.imageLayout, files.length) };
}

router.param('id', uuidParam);

router.use(requireArtisan);

router.get('/', validate({
  q: rules.string({ max: 100 }),
  sort: rules.oneOf({ values: items.SORTS, default: 'recent' }),
  filter: rules.oneOf({ values: items.FILTERS, default: 'all' }),
  page: rules.positiveInteger({ default: 1, max: 100000 }),
}, 'query'), asyncHandler(async (req, res) => {
  res.json(await items.list(req.artisanId, req.valid.query));
}));

router.post('/', upload, asyncHandler(async (req, res) => {
  res.status(201).json({ item: await items.create(req.artisanId, readInput(req, check)) });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  res.json({ item: await items.get(req.artisanId, req.params.id) });
}));

router.patch('/:id', upload, asyncHandler(async (req, res) => {
  const input = readInput(req, checkPresent);
  if (!Object.keys(input.values).length && !input.layout && !input.files.length) {
    throw badRequest('No has enviado ningún cambio.');
  }
  res.json({ item: await items.update(req.artisanId, req.params.id, input) });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await items.remove(req.artisanId, req.params.id);
  res.json({ success: true });
}));

module.exports = router;