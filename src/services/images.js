'use strict';

const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const config = require('../config');
const { validationError } = require('../errors');

const STORED_PATH = /^(items|avatars|covers)\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

function isPng(buffer) {
  return buffer.length >= 45
    && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    && buffer.toString('latin1', 12, 16) === 'IHDR'
    && buffer.readUInt32BE(16) > 0
    && buffer.readUInt32BE(20) > 0
    && buffer.includes('IEND', 33, 'latin1');
}

// Recorre los segmentos hasta la cabecera que contiene las dimensiones.
function isJpeg(buffer) {
  if (buffer.length < 4 || buffer.readUInt16BE(0) !== 0xffd8) return false;
  let offset = 2;
  while (offset + 9 <= buffer.length) {
    if (buffer[offset] !== 0xff) return false;
    const marker = buffer[offset + 1];
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return buffer.readUInt16BE(offset + 5) > 0 && buffer.readUInt16BE(offset + 7) > 0;
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (marker === 0xda || length < 2) return false;
    offset += 2 + length;
  }
  return false;
}

function isWebp(buffer) {
  return buffer.length >= 30
    && buffer.toString('latin1', 0, 4) === 'RIFF'
    && buffer.toString('latin1', 8, 12) === 'WEBP'
    && ['VP8 ', 'VP8L', 'VP8X'].includes(buffer.toString('latin1', 12, 16))
    && buffer.readUInt32LE(4) + 8 <= buffer.length;
}

// La extensión depende del contenido, nunca del nombre enviado.
function detectExtension(buffer) {
  if (isPng(buffer)) return 'png';
  if (isJpeg(buffer)) return 'jpg';
  if (isWebp(buffer)) return 'webp';
  return null;
}

async function removeImages(paths) {
  await Promise.all(paths.filter(Boolean).map(async (stored) => {
    if (!STORED_PATH.test(stored)) return;
    try {
      await fs.unlink(path.join(config.uploads.dir, stored));
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[images] No se pudo borrar:', stored, err.code);
    }
  }));
}

// Guarda todos los archivos o ninguno. Devuelve rutas relativas a la carpeta de subidas.
async function saveImages(files, folder, field = 'images') {
  const pending = files.map((file) => ({ file, extension: detectExtension(file.buffer) }));
  if (pending.some(({ extension }) => !extension)) {
    throw validationError({ [field]: 'El archivo no es una imagen JPG, PNG o WebP válida.' });
  }
  if (!pending.length) return [];
  await fs.mkdir(path.join(config.uploads.dir, folder), { recursive: true });
  const saved = [];
  try {
    for (const { file, extension } of pending) {
      const stored = `${folder}/${crypto.randomUUID()}.${extension}`;
      saved.push(stored);
      await fs.writeFile(path.join(config.uploads.dir, stored), file.buffer, { flag: 'wx' });
    }
  } catch (err) {
    await removeImages(saved);
    throw err;
  }
  return saved;
}

// Dirección relativa: la aplicación se publica detrás de un prefijo.
const imageUrl = (stored) => (stored ? `uploads/${stored}` : null);

module.exports = { detectExtension, saveImages, removeImages, imageUrl };