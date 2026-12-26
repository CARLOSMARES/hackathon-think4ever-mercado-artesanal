'use strict';

const db = require('../db');
const { FROM, SAVED_COLUMNS, toSavedItem, findVisible } = require('./catalog');
const { loadImages } = require('./items');

async function list(accountId) {
  const rows = await db.query(
    `SELECT ${SAVED_COLUMNS}, wi.created_at AS saved_at ${FROM}
     JOIN wishlist_items wi ON wi.item_id = i.id JOIN wishlists w ON w.id = wi.wishlist_id
     WHERE w.account_id = ? ORDER BY wi.created_at DESC, wi.id`,
    [accountId]
  );
  const images = await loadImages(rows.map((row) => row.id));
  return {
    items: rows.map((row) => ({ item: toSavedItem(row, images.get(row.id)), savedAt: row.saved_at })),
  };
}

// Las claves únicas permiten repetir la operación sin duplicar nada.
async function add(accountId, itemId) {
  const item = await findVisible(db.pool, itemId);
  await db.query(
    'INSERT INTO wishlists (account_id) VALUES (?) ON DUPLICATE KEY UPDATE account_id = account_id',
    [accountId]
  );
  await db.query(
    `INSERT INTO wishlist_items (wishlist_id, item_id)
     SELECT w.id, ? FROM wishlists w WHERE w.account_id = ?
     ON DUPLICATE KEY UPDATE item_id = wishlist_items.item_id`,
    [item.id, accountId]
  );
  return { itemId: item.id, saved: true };
}

async function remove(accountId, itemId) {
  await db.query(
    `DELETE wi FROM wishlist_items wi JOIN wishlists w ON w.id = wi.wishlist_id
     WHERE w.account_id = ? AND wi.item_id = ?`,
    [accountId, itemId]
  );
  return { itemId, saved: false };
}

module.exports = { list, add, remove };