'use strict';

const crypto = require('crypto');
const db = require('../db');
const { invalidateCatalog } = require('./catalog');
const { saveImages, removeImages } = require('./images');
const { likePattern, pagination, loadImages, toItem } = require('./items');
const { notFound, validationError } = require('../errors');

const PAGE_SIZE = 20;
const LOW_STOCK = 3;
const MAX_IMAGES = 8;
const SORTS = {
  recent: 'created_at DESC, id',
  name: 'name ASC, id',
  price: 'price ASC, id',
  stock: 'stock ASC, id',
};
const FILTERS = {
  all: '',
  available: ' AND stock > 0',
  low: ` AND stock <= ${LOW_STOCK}`,
  out: ' AND stock = 0',
};
// Todas las consultas parten del artesano de la sesión.
const OWN = 'artisan_id = ? AND deleted_at IS NULL';

const itemNotFound = () => notFound('No se encontró el artículo.');
const imageError = (message) => validationError({ images: message });

async function list(artisanId, { q, sort, filter, page }) {
  let where = OWN + FILTERS[filter];
  const params = [artisanId];
  if (q) {
    where += ' AND (name LIKE ? OR category LIKE ?)';
    params.push(likePattern(q), likePattern(q));
  }
  const [summary] = await db.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(stock > 0), 0) AS available,
       COALESCE(SUM(stock <= ?), 0) AS lowStock, COALESCE(SUM(stock = 0), 0) AS outOfStock,
       COALESCE(SUM(stock), 0) AS units
     FROM items WHERE ${OWN}`,
    [LOW_STOCK, artisanId]
  );
  const [{ total }] = await db.query(`SELECT COUNT(*) AS total FROM items WHERE ${where}`, params);
  const rows = await db.query(
    `SELECT * FROM items WHERE ${where} ORDER BY ${SORTS[sort]} LIMIT ? OFFSET ?`,
    [...params, PAGE_SIZE, (page - 1) * PAGE_SIZE]
  );
  const images = await loadImages(rows.map((row) => row.id));
  return {
    items: rows.map((row) => ({ ...toItem(row), image: images.get(row.id)[0] || null })),
    // MySQL devuelve las sumas como texto.
    summary: Object.fromEntries(Object.entries(summary).map(([key, value]) => [key, Number(value)])),
    pagination: pagination(page, PAGE_SIZE, total),
  };
}

async function get(artisanId, id) {
  const [row] = await db.query(`SELECT * FROM items WHERE id = ? AND ${OWN}`, [id, artisanId]);
  if (!row) throw itemNotFound();
  const images = await loadImages([row.id]);
  return { ...toItem(row), images: images.get(row.id) };
}

// Aplica el orden final. Las imágenes que no aparecen en layout se eliminan.
// Sin layout se conservan las actuales y las nuevas se añaden al final.
async function applyImages(connection, itemId, layout, uploads) {
  const [existing] = await connection.query(
    'SELECT id, file_path, alt_text FROM item_images WHERE item_id = ? ORDER BY sort_order, id',
    [itemId]
  );
  const entries = layout
    || [...existing.map(({ id }) => ({ id })), ...uploads.map((_, upload) => ({ upload }))];
  if (entries.length > MAX_IMAGES) {
    throw imageError(`Puedes añadir como máximo ${MAX_IMAGES} imágenes.`);
  }
  const byId = new Map(existing.map((image) => [image.id, image]));
  if (entries.some(({ id }) => id && !byId.has(id))) {
    throw imageError('Una de las imágenes ya no existe. Recarga la página.');
  }
  const kept = new Set(entries.map(({ id }) => id));
  const removed = existing.filter(({ id }) => !kept.has(id));
  if (removed.length) {
    await connection.query('DELETE FROM item_images WHERE item_id = ? AND id IN (?)', [
      itemId,
      removed.map(({ id }) => id),
    ]);
  }
  for (const [order, entry] of entries.entries()) {
    if (entry.id) {
      const altText = entry.altText === undefined ? byId.get(entry.id).alt_text : entry.altText;
      await connection.query(
        'UPDATE item_images SET sort_order = ?, alt_text = ? WHERE id = ? AND item_id = ?',
        [order, altText, entry.id, itemId]
      );
    } else {
      await connection.query(
        'INSERT INTO item_images (id, item_id, file_path, alt_text, sort_order) VALUES (?, ?, ?, ?, ?)',
        [crypto.randomUUID(), itemId, uploads[entry.upload], entry.altText ?? null, order]
      );
    }
  }
  return removed.map((image) => image.file_path);
}

// Guarda los archivos y ejecuta la transacción; si falla, no deja archivos sueltos.
async function saveWithImages(files, work) {
  const uploads = await saveImages(files, 'items');
  let removed;
  try {
    removed = await db.withTransaction((connection) => work(connection, uploads));
  } catch (err) {
    await removeImages(uploads);
    throw err;
  }
  await invalidateCatalog();
  await removeImages(removed);
}

async function create(artisanId, { values, layout, files }) {
  const id = crypto.randomUUID();
  await saveWithImages(files, async (connection, uploads) => {
    await connection.query('INSERT INTO items SET ?', [{ ...values, id, artisan_id: artisanId }]);
    return applyImages(connection, id, layout, uploads);
  });
  return get(artisanId, id);
}

async function update(artisanId, id, { values, layout, files }) {
  await saveWithImages(files, async (connection, uploads) => {
    const [[item]] = await connection.query(
      `SELECT id FROM items WHERE id = ? AND ${OWN} FOR UPDATE`,
      [id, artisanId]
    );
    if (!item) throw itemNotFound();
    if (Object.keys(values).length) {
      await connection.query(`UPDATE items SET ? WHERE id = ? AND ${OWN}`, [values, id, artisanId]);
    }
    return layout || uploads.length ? applyImages(connection, item.id, layout, uploads) : [];
  });
  return get(artisanId, id);
}

// Borrado lógico: se conservan la fila y las imágenes para los pedidos anteriores.
async function remove(artisanId, id) {
  const result = await db.query(
    `UPDATE items SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND ${OWN}`,
    [id, artisanId]
  );
  if (!result.affectedRows) throw itemNotFound();
  await invalidateCatalog();
}

module.exports = {
  MAX_IMAGES,
  SORTS: Object.keys(SORTS),
  FILTERS: Object.keys(FILTERS),
  list,
  get,
  create,
  update,
  remove,
};