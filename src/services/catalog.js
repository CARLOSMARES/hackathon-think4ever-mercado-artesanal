'use strict';

const crypto = require('crypto');
const config = require('../config');
const db = require('../db');
const cache = require('./cache');
const { imageUrl } = require('./images');
const { likePattern, pagination, loadImages, toItem } = require('./items');
const { notFound } = require('../errors');

const PAGE_SIZE = 12;
const VERSION_KEY = 'catalog:version';
const SORTS = {
  recent: 'i.created_at DESC, i.id',
  price_asc: 'i.price ASC, i.id',
  price_desc: 'i.price DESC, i.id',
};

const FROM = `FROM items i
  JOIN artisan_profiles p ON p.id = i.artisan_id
  JOIN accounts a ON a.id = p.account_id`;
// Regla de visibilidad: ni artículos eliminados ni de artesanos inactivos.
const VISIBLE = "i.deleted_at IS NULL AND a.status = 'active' AND a.role = 'artisan'";
const COLUMNS = `i.*, p.display_name AS artisan_name, p.location AS artisan_location,
  p.avatar_path AS artisan_avatar`;

// La versión se lee antes que MySQL: una lectura iniciada antes de un cambio
// guarda su resultado con la versión antigua y nadie vuelve a usarlo.
async function cached(name, load) {
  const version = (await cache.getJson(VERSION_KEY)) || 'initial';
  const key = `catalog:${version}:${name}`;
  const hit = await cache.getJson(key);
  if (hit !== null) return hit;
  const value = await load();
  await cache.setJson(key, value, config.catalogCacheTtlSeconds);
  return value;
}

// Debe llamarse tras confirmar cambios en artículos, existencias, perfiles
// o en el estado de una cuenta de artesano.
async function invalidateCatalog() {
  const ttl = Math.max(config.catalogCacheTtlSeconds * 2, 86400);
  await cache.setJson(VERSION_KEY, crypto.randomUUID(), ttl);
}

function toCatalogItem(row) {
  return {
    ...toItem(row),
    artisan: {
      id: row.artisan_id,
      displayName: row.artisan_name,
      location: row.artisan_location,
      avatarUrl: imageUrl(row.artisan_avatar),
    },
  };
}

// Artículos guardados en un carrito o una lista: pueden haber dejado de ser
// visibles, así que la fila debe incluir is_visible.
const SAVED_COLUMNS = `${COLUMNS}, (${VISIBLE}) AS is_visible`;

function toSavedItem(row, images) {
  const visible = Boolean(row.is_visible);
  const stock = visible ? row.stock : 0;
  return { ...toCatalogItem(row), stock, available: stock > 0, removed: !visible, image: images[0] || null };
}

// Lee MySQL directamente: guardar o comprar no debe depender de la caché.
async function findVisible(connection, id) {
  const [[row]] = await connection.query(
    `SELECT i.id, i.name, i.price, i.stock ${FROM} WHERE i.id = ? AND ${VISIBLE}`,
    [id]
  );
  if (!row) throw notFound('Este artículo no está disponible.');
  return row;
}

function listItems({ q = '', artisanId = null, category = null, sort, page }) {
  const name = `list:${JSON.stringify([q, artisanId, category, sort, page])}`;
  return cached(name, async () => {
    let where = VISIBLE;
    const params = [];
    if (q) {
      where += ' AND (i.name LIKE ? OR i.description LIKE ? OR i.category LIKE ? OR p.display_name LIKE ?)';
      params.push(...Array(4).fill(likePattern(q)));
    }
    if (artisanId) {
      where += ' AND i.artisan_id = ?';
      params.push(artisanId);
    }
    // Los totales por categoría no dependen de la categoría elegida.
    const categories = await db.query(
      `SELECT i.category AS name, COUNT(*) AS count ${FROM} WHERE ${where}
       AND i.category IS NOT NULL GROUP BY i.category ORDER BY i.category`,
      params
    );
    if (category) {
      where += ' AND i.category = ?';
      params.push(category);
    }
    const [{ total }] = await db.query(`SELECT COUNT(*) AS total ${FROM} WHERE ${where}`, params);
    const rows = await db.query(
      `SELECT ${COLUMNS} ${FROM} WHERE ${where} ORDER BY ${SORTS[sort]} LIMIT ? OFFSET ?`,
      [...params, PAGE_SIZE, (page - 1) * PAGE_SIZE]
    );
    const images = await loadImages(rows.map((row) => row.id));
    return {
      items: rows.map((row) => ({ ...toCatalogItem(row), image: images.get(row.id)[0] || null })),
      categories,
      pagination: pagination(page, PAGE_SIZE, total),
    };
  });
}

async function getItem(id) {
  return cached(`item:${id.toLowerCase()}`, async () => {
    const [row] = await db.query(`SELECT ${COLUMNS} ${FROM} WHERE i.id = ? AND ${VISIBLE}`, [id]);
    if (!row) throw notFound('Este artículo no está disponible.');
    const images = await loadImages([row.id]);
    return { ...toCatalogItem(row), images: images.get(row.id) };
  });
}

async function getArtisan(id) {
  return cached(`artisan:${id.toLowerCase()}`, async () => {
    const [row] = await db.query(
      `SELECT p.* FROM artisan_profiles p JOIN accounts a ON a.id = p.account_id
       WHERE p.id = ? AND a.status = 'active' AND a.role = 'artisan'`,
      [id]
    );
    if (!row) throw notFound('Este artesano no está disponible.');
    return {
      id: row.id,
      displayName: row.display_name,
      bio: row.bio,
      location: row.location,
      avatarUrl: imageUrl(row.avatar_path),
      coverUrl: imageUrl(row.cover_path),
      createdAt: row.created_at,
    };
  });
}

module.exports = {
  SORTS: Object.keys(SORTS),
  FROM,
  SAVED_COLUMNS,
  toSavedItem,
  findVisible,
  listItems,
  getItem,
  getArtisan,
  invalidateCatalog,
};