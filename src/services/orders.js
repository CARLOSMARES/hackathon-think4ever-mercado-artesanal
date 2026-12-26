'use strict';

const crypto = require('crypto');
const db = require('../db');
const events = require('./domain-events');
const { withCart, lineNotices, totalCents } = require('./cart');
const { loadImages, pagination } = require('./items');
const { toCents, fromCents } = require('./money');
const { conflict, notFound } = require('../errors');

const PAGE_SIZE = 20;
const STATUSES = ['pending', 'confirmed', 'cancelled'];
const MAX_TOTAL_CENTS = 999999999999; // DECIMAL(12,2)
const MAX_ATTEMPTS = 3;
const RETRYABLE = ['ER_LOCK_DEADLOCK', 'ER_DUP_ENTRY'];

const newOrderNumber = () =>
  `MA-${new Date().getUTCFullYear()}-${String(crypto.randomInt(1e8)).padStart(8, '0')}`;

// Lee las líneas del carrito y bloquea sus artículos siempre en orden de id,
// para que dos compras simultáneas no se bloqueen entre sí.
async function lockLines(connection, cartId) {
  const [cartLines] = await connection.query(
    'SELECT item_id, quantity, price_at_add FROM cart_items WHERE cart_id = ? ORDER BY item_id',
    [cartId]
  );
  if (!cartLines.length) throw conflict('Tu carrito está vacío.', 'cart_empty');
  const [items] = await connection.query(
    `SELECT id, artisan_id, name, price, stock, deleted_at FROM items FORCE INDEX (PRIMARY)
     WHERE id IN (?) ORDER BY id FOR UPDATE`,
    [cartLines.map((line) => line.item_id)]
  );
  const [artisans] = await connection.query(
    `SELECT p.id FROM artisan_profiles p JOIN accounts a ON a.id = p.account_id
     WHERE p.id IN (?) AND a.status = 'active' AND a.role = 'artisan' FOR SHARE`,
    [items.map((item) => item.artisan_id)]
  );
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const activeArtisans = new Set(artisans.map(({ id }) => id));
  return cartLines.map((line) => {
    const item = itemsById.get(line.item_id);
    return {
      itemId: item.id,
      artisanId: item.artisan_id,
      name: item.name,
      price: item.price,
      stock: item.stock,
      visible: item.deleted_at === null && activeArtisans.has(item.artisan_id),
      quantity: line.quantity,
      priceAtAdd: line.price_at_add,
    };
  });
}

function assertPurchasable(lines, expectedTotal) {
  const notices = lines.flatMap(lineNotices);
  const cents = totalCents(lines);
  const details = { notices, total: fromCents(cents) };
  if (notices.some((notice) => notice.blocking)) {
    throw conflict('Algunos artículos ya no tienen existencias suficientes. Revisa tu carrito.',
      'stock_changed', details);
  }
  // El comprador solo confirma el importe que ha visto en pantalla.
  if (cents !== toCents(expectedTotal)) {
    throw conflict('El total de tu carrito ha cambiado. Revisa los precios y las cantidades antes de continuar.',
      'price_changed', details);
  }
  if (cents > MAX_TOTAL_CENTS) {
    throw conflict('El importe del pedido es demasiado alto. Reduce las cantidades.', 'total_too_high');
  }
  return details.total;
}

// Toda la compra se confirma o se revierte junta.
function placeOrder(account, { idempotencyKey, expectedTotal, delivery }) {
  return withCart(account.id, async (connection, cartId) => {
    // Con el carrito bloqueado, una repetición simultánea ya ve el primer pedido.
    const [[previous]] = await connection.query(
      'SELECT id FROM orders WHERE buyer_id = ? AND idempotency_key = ?',
      [account.id, idempotencyKey]
    );
    if (previous) return { id: previous.id, replayed: true };

    const lines = await lockLines(connection, cartId);
    const total = assertPurchasable(lines, expectedTotal);
    const id = crypto.randomUUID();
    const orderNumber = newOrderNumber();
    await connection.query('INSERT INTO orders SET ?', [{
      id,
      order_number: orderNumber,
      buyer_id: account.id,
      status: 'pending',
      total_amount: total,
      idempotency_key: idempotencyKey,
      delivery_name: delivery.fullName,
      delivery_address: delivery.address,
      delivery_city: delivery.city,
      delivery_postal_code: delivery.postalCode,
      delivery_phone: delivery.phone,
      delivery_notes: delivery.notes ?? null,
    }]);
    // Nombre y precio se copian: los cambios posteriores no afectan al pedido.
    await connection.query(
      'INSERT INTO order_items (id, order_id, item_id, artisan_id, item_name, unit_price, quantity) VALUES ?',
      [lines.map((line) => [
        crypto.randomUUID(), id, line.itemId, line.artisanId, line.name, line.price, line.quantity,
      ])]
    );
    for (const line of lines) {
      const [result] = await connection.query(
        'UPDATE items SET stock = stock - ? WHERE id = ? AND stock >= ?',
        [line.quantity, line.itemId, line.quantity]
      );
      if (result.affectedRows !== 1) {
        throw conflict(`«${line.name}» ya no tiene existencias suficientes.`, 'stock_changed');
      }
    }
    await connection.query("UPDATE orders SET status = 'confirmed' WHERE id = ? AND status = 'pending'", [id]);
    await connection.query('DELETE FROM cart_items WHERE cart_id = ?', [cartId]);
    // En la misma transacción: ningún pedido confirmado se queda sin su correo en cola.
    await events.record(connection, 'order.confirmed', {
      email: account.email, fullName: account.fullName, orderId: id, orderNumber,
    });
    return { id, replayed: false };
  });
}

async function checkout(account, input) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const { id, replayed } = await placeOrder(account, input);
      if (!replayed) await events.publish('order.confirmed');
      return { order: await get(account.id, id), replayed };
    } catch (err) {
      // Un interbloqueo o un número de pedido repetido se revierte y se reintenta.
      if (attempt >= MAX_ATTEMPTS || !RETRYABLE.includes(err.code)) throw err;
    }
  }
}

async function loadLines(orderIds) {
  const byOrder = new Map(orderIds.map((id) => [id, []]));
  if (!orderIds.length) return byOrder;
  const rows = await db.query(
    `SELECT oi.*, i.category, p.display_name AS artisan_name
     FROM order_items oi JOIN items i ON i.id = oi.item_id
     JOIN artisan_profiles p ON p.id = oi.artisan_id
     WHERE oi.order_id IN (?) ORDER BY oi.item_name, oi.id`,
    [orderIds]
  );
  const images = await loadImages([...new Set(rows.map((row) => row.item_id))]);
  for (const row of rows) {
    byOrder.get(row.order_id).push({
      itemId: row.item_id,
      name: row.item_name,
      unitPrice: row.unit_price,
      quantity: row.quantity,
      subtotal: fromCents(toCents(row.unit_price) * row.quantity),
      category: row.category,
      artisan: { id: row.artisan_id, displayName: row.artisan_name },
      image: images.get(row.item_id)[0] || null,
    });
  }
  return byOrder;
}

function toOrder(row, items) {
  return {
    id: row.id,
    orderNumber: row.order_number,
    status: row.status,
    total: row.total_amount,
    createdAt: row.created_at,
    units: items.reduce((sum, item) => sum + item.quantity, 0),
    items,
  };
}

// Todas las consultas parten del comprador de la sesión.
async function list(buyerId, { status, page }) {
  const [summary] = await db.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(status = 'pending'), 0) AS pending,
       COALESCE(SUM(status = 'confirmed'), 0) AS confirmed,
       COALESCE(SUM(status = 'cancelled'), 0) AS cancelled,
       CAST(COALESCE(SUM(IF(status = 'cancelled', 0, total_amount)), 0) AS DECIMAL(14,2)) AS amount
     FROM orders WHERE buyer_id = ?`,
    [buyerId]
  );
  const filtered = status !== 'all';
  const where = `buyer_id = ?${filtered ? ' AND status = ?' : ''}`;
  const params = filtered ? [buyerId, status] : [buyerId];
  const [{ total }] = await db.query(`SELECT COUNT(*) AS total FROM orders WHERE ${where}`, params);
  const rows = await db.query(
    `SELECT * FROM orders WHERE ${where} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`,
    [...params, PAGE_SIZE, (page - 1) * PAGE_SIZE]
  );
  const lines = await loadLines(rows.map((row) => row.id));
  return {
    orders: rows.map((row) => toOrder(row, lines.get(row.id))),
    summary: {
      total: summary.total,
      pending: Number(summary.pending),
      confirmed: Number(summary.confirmed),
      cancelled: Number(summary.cancelled),
      amount: summary.amount,
    },
    pagination: pagination(page, PAGE_SIZE, total),
  };
}

async function get(buyerId, id) {
  const [row] = await db.query('SELECT * FROM orders WHERE id = ? AND buyer_id = ?', [id, buyerId]);
  if (!row) throw notFound('No se encontró el pedido.');
  const lines = await loadLines([row.id]);
  return {
    ...toOrder(row, lines.get(row.id)),
    delivery: {
      fullName: row.delivery_name,
      address: row.delivery_address,
      city: row.delivery_city,
      postalCode: row.delivery_postal_code,
      phone: row.delivery_phone,
      notes: row.delivery_notes,
    },
  };
}

module.exports = { STATUSES, checkout, list, get };