'use strict';

const db = require('../db');
const { imageUrl } = require('./images');

const CATEGORIES = ['Cerámica', 'Madera', 'Textil', 'Joyería', 'Cuero'];

// Trata %, _ y \ como texto normal dentro de LIKE.
const likePattern = (text) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

function pagination(page, pageSize, total) {
  return { page, pageSize, total, totalPages: Math.max(Math.ceil(total / pageSize), 1) };
}

async function loadImages(itemIds) {
  const byItem = new Map(itemIds.map((id) => [id, []]));
  if (!itemIds.length) return byItem;
  const rows = await db.query(
    `SELECT id, item_id, file_path, alt_text FROM item_images
     WHERE item_id IN (?) ORDER BY sort_order, id`,
    [itemIds]
  );
  for (const row of rows) {
    byItem.get(row.item_id).push({ id: row.id, url: imageUrl(row.file_path), altText: row.alt_text });
  }
  return byItem;
}

// El precio se devuelve como texto para conservar los decimales exactos.
function toItem(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    price: row.price,
    stock: row.stock,
    available: row.stock > 0,
    category: row.category,
    materials: row.materials,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

module.exports = { CATEGORIES, likePattern, pagination, loadImages, toItem };