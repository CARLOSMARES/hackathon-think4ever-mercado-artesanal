'use strict';

const multer = require('multer');
const config = require('../config');
const { validationError } = require('../errors');

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

// Los archivos permanecen en memoria hasta comprobar su contenido real.
// Las solicitudes JSON pasan sin cambios.
module.exports = function imageUpload(maxFiles) {
  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.uploads.maxBytes,
      files: maxFiles,
      fields: 20,
      fieldSize: 64 * 1024,
    },
    fileFilter(req, file, done) {
      if (IMAGE_TYPES.includes(file.mimetype)) return done(null, true);
      return done(validationError({ [file.fieldname]: 'Usa una imagen JPG, PNG o WebP.' }));
    },
  });
};