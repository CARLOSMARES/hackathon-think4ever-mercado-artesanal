'use strict';

const db = require('../db');
const { FROM, SAVED_COLUMNS, toSavedItem, findVisible } = require('./catalog');
const { loadImages } = require('./items');
const { toCents, fromCents, formatEuros } = require('./money');
const { conflict, notFound } = require('../errors');

const remaining = (stock) => (stock === 1 ? 'Solo queda 1 unidad' : `Solo quedan ${stock} unidades`);

// Avisos de una línea. Los que tienen blocking impiden finalizar la compra.
function lineNotices({ itemId, name, visible, stock, price, quantity, priceAtAdd }) {
  const notice = (type, blocking, message, extra) => ({ type, itemId, blocking, message, ...extra });
  if (!visible) {
    return [notice('unavailable', true, `«${name}» ya no está disponible. Quítalo del carrito para continuar.`)];
  }
  const notices = [];
  if (stock === 0) {
    notices.push(notice('out_of_stock', true, `«${name}» está agotado. Quítalo del carrito para continuar.`));
  } else if (quantity > stock) {
    notices.push(notice(
      'insufficient_stock', true, `${remaining(stock)} de «${name}». Ajusta la cantidad.`, { stock }
    ));
  }
  if (priceAtAdd !== null && priceAtAdd !== price) {
    notices.push(notice(
      'price_changed',
      false,
      `El precio de «${name}» ha cambiado de ${formatEuros(priceAtAdd)} a ${formatEuros(price)}.`,
      { previousPrice: priceAtAdd, price }
    ));
  }
  return notices;
}

// Los artículos retirados no suman: no se pueden comprar.
const totalCents = (lines) =>
  lines.reduce((sum, line) => sum + (line.visible ? toCents(line.price) * line.quantity : 0), 0);

async function getCart(accountId) {
  const rows = await db.query(
    `SELECT ${SAVED_COLUMNS}, ci.quantity, ci.price_at_add ${FROM}
     JOIN cart_items ci ON ci.item_id = i.id JOIN carts c ON c.id = ci.cart_id
     WHERE c.account_id = ? ORDER BY ci.created_at, ci.id`,
    [accountId]
  );
  const images = await loadImages(rows.map((row) => row.id));
  const lines = rows.map((row) => ({
    itemId: row.id,
    name: row.name,
    visible: Boolean(row.is_visible),
    stock: row.stock,
    price: row.price,
    quantity: row.quantity,
    priceAtAdd: row.price_at_add,
  }));
  const notices = lines.flatMap(lineNotices);
  return {
    items: rows.map((row, index) => ({
      item: toSavedItem(row, images.get(row.id)),
      quantity: row.quantity,
      previousPrice: row.price_at_add !== null && row.price_at_add !== row.price ? row.price_at_add : null,
      subtotal: fromCents(totalCents([lines[index]])),
    })),
    units: lines.reduce((sum, line) => sum + line.quantity, 0),
    total: fromCents(totalCents(lines)),
    notices,
    canCheckout: lines.length > 0 && !notices.some((notice) => notice.blocking),
  };
}

// Ejecuta work con el carrito bloqueado: los cambios y las compras de una misma
// cuenta se procesan de uno en uno. Crea el carrito si falta.
async function withCart(accountId, work) {
  const existing = await db.query('SELECT id FROM carts WHERE account_id = ?', [accountId]);
  if (!existing.length) {
    await db.query(
      'INSERT INTO carts (account_id) VALUES (?) ON DUPLICATE KEY UPDATE account_id = account_id',
      [accountId]
    );
  }
  return db.withTransaction(async (connection) => {
    const [[cart]] = await connection.query(
      'SELECT id FROM carts WHERE account_id = ? FOR UPDATE',
      [accountId]
    );
    return work(connection, cart.id);
  });
}

function assertStock(item, quantity) {
  if (item.stock === 0) throw conflict(`«${item.name}» está agotado.`, 'out_of_stock', { stock: 0 });
  if (quantity > item.stock) {
    throw conflict(
      `${remaining(item.stock)} de «${item.name}».`, 'insufficient_stock', { stock: item.stock }
    );
  }
}

async function findQuantity(connection, cartId, itemId) {
  const [[line]] = await connection.query(
    'SELECT quantity FROM cart_items WHERE cart_id = ? AND item_id = ?',
    [cartId, itemId]
  );
  return line ? line.quantity : 0;
}

async function addItem(accountId, { itemId, quantity }) {
  await withCart(accountId, async (connection, cartId) => {
    const item = await findVisible(connection, itemId);
    const total = (await findQuantity(connection, cartId, item.id)) + quantity;
    assertStock(item, total);
    await connection.query(
      `INSERT INTO cart_items (cart_id, item_id, quantity, price_at_add) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE quantity = ?, price_at_add = ?`,
      [cartId, item.id, total, item.price, total, item.price]
    );
  });
  return getCart(accountId);
}

async function updateItem(accountId, itemId, quantity) {
  await withCart(accountId, async (connection, cartId) => {
    if (!(await findQuantity(connection, cartId, itemId))) {
      throw notFound('Este artículo no está en tu carrito.');
    }
    assertStock(await findVisible(connection, itemId), quantity);
    await connection.query(
      'UPDATE cart_items SET quantity = ? WHERE cart_id = ? AND item_id = ?',
      [quantity, cartId, itemId]
    );
  });
  return getCart(accountId);
}

// Repetir la eliminación no es un error: el resultado es el mismo.
async function removeItem(accountId, itemId) {
  await withCart(accountId, (connection, cartId) =>
    connection.query('DELETE FROM cart_items WHERE cart_id = ? AND item_id = ?', [cartId, itemId]));
  return getCart(accountId);
}

module.exports = { getCart, withCart, addItem, updateItem, removeItem, lineNotices, totalCents };