'use strict';

const db = require('../db');
const { loadImages, pagination } = require('./items');
const { toCents, fromCents } = require('./money');
const { notFound } = require('../errors');

const PAGE_SIZE = 20;
const RECENT_SALES = 6;
const FROM = 'FROM order_items oi JOIN orders o ON o.id = oi.order_id';
const AMOUNT = 'oi.unit_price * oi.quantity';

// Columnas explícitas: el total del pedido y la clave de idempotencia nunca se leen.
const LINE_COLUMNS = `oi.item_id, oi.item_name, oi.unit_price, oi.quantity, i.category,
  o.id AS order_id, o.order_number, o.status, o.created_at AS ordered_at, b.full_name AS buyer_name`;
const LINE_FROM = `${FROM}
  JOIN items i ON i.id = oi.item_id
  JOIN accounts b ON b.id = o.buyer_id`;

const sumAmount = (condition) =>
  `CAST(COALESCE(SUM(IF(${condition}, ${AMOUNT}, 0)), 0) AS DECIMAL(14,2))`;

// Todas las consultas empiezan por el artesano de la sesión.
function buildWhere(artisanId, { from, to, itemId, status = 'all' } = {}) {
  let where = 'oi.artisan_id = ?';
  const params = [artisanId];
  if (from) {
    where += ' AND o.created_at >= CAST(? AS DATE)';
    params.push(from);
  }
  if (to) {
    // Incluye el último día completo.
    where += ' AND o.created_at < CAST(? AS DATE) + INTERVAL 1 DAY';
    params.push(to);
  }
  if (itemId) {
    where += ' AND oi.item_id = ?';
    params.push(itemId);
  }
  if (status !== 'all') {
    where += ' AND o.status = ?';
    params.push(status);
  }
  return { where, params };
}

function toLine(row, images) {
  return {
    itemId: row.item_id,
    name: row.item_name,
    category: row.category,
    unitPrice: row.unit_price,
    quantity: row.quantity,
    subtotal: fromCents(toCents(row.unit_price) * row.quantity),
    image: images.get(row.item_id)[0] || null,
  };
}

const imagesFor = (rows) => loadImages([...new Set(rows.map((row) => row.item_id))]);

async function toSales(rows) {
  const images = await imagesFor(rows);
  return rows.map((row) => ({
    orderId: row.order_id,
    orderNumber: row.order_number,
    createdAt: row.ordered_at,
    status: row.status,
    buyerName: row.buyer_name,
    ...toLine(row, images),
  }));
}

function findLines({ where, params }, limit, offset = 0) {
  return db.query(
    `SELECT ${LINE_COLUMNS} ${LINE_FROM} WHERE ${where}
     ORDER BY o.created_at DESC, o.id, oi.id LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
}

// Los pedidos cancelados no suman unidades, pedidos ni importe.
async function totals(artisanId, filters) {
  const { where, params } = buildWhere(artisanId, filters);
  const [row] = await db.query(
    `SELECT COALESCE(SUM(IF(o.status <> 'cancelled', oi.quantity, 0)), 0) AS units,
       COUNT(DISTINCT IF(o.status <> 'cancelled', o.id, NULL)) AS orders,
       COUNT(DISTINCT IF(o.status = 'pending', o.id, NULL)) AS pendingOrders,
       ${sumAmount("o.status <> 'cancelled'")} AS amount,
       ${sumAmount("o.status = 'pending'")} AS pendingAmount
     ${FROM} WHERE ${where}`,
    params
  );
  return { ...row, units: Number(row.units) };
}

// Cada fila es una línea de pedido.
async function list(artisanId, { page, ...filters }) {
  const condition = buildWhere(artisanId, filters);
  const [{ total }] = await db.query(
    `SELECT COUNT(*) AS total ${FROM} WHERE ${condition.where}`,
    condition.params
  );
  const rows = await findLines(condition, PAGE_SIZE, (page - 1) * PAGE_SIZE);
  return { sales: await toSales(rows), pagination: pagination(page, PAGE_SIZE, total) };
}

async function summary(artisanId, filters) {
  // Los contadores por estado no dependen del estado elegido.
  const anyStatus = buildWhere(artisanId, { ...filters, status: 'all' });
  const statusRows = await db.query(
    `SELECT o.status, COUNT(*) AS total ${FROM} WHERE ${anyStatus.where} GROUP BY o.status`,
    anyStatus.params
  );
  const statusCounts = { all: 0, pending: 0, confirmed: 0, cancelled: 0 };
  for (const row of statusRows) {
    statusCounts[row.status] = row.total;
    statusCounts.all += row.total;
  }

  const filtered = buildWhere(artisanId, filters);
  const breakdown = await db.query(
    `SELECT i.id AS item_id, i.name, SUM(oi.quantity) AS units,
       CAST(SUM(${AMOUNT}) AS DECIMAL(14,2)) AS amount
     ${FROM} JOIN items i ON i.id = oi.item_id
     WHERE ${filtered.where} AND o.status <> 'cancelled'
     GROUP BY i.id, i.name ORDER BY amount DESC, i.id`,
    filtered.params
  );
  const images = await imagesFor(breakdown);

  // Incluye los artículos retirados que tienen ventas.
  const itemOptions = await db.query(
    `SELECT i.id, i.name FROM items i
     WHERE i.artisan_id = ? AND (i.deleted_at IS NULL OR EXISTS (
       SELECT 1 FROM order_items oi WHERE oi.item_id = i.id AND oi.artisan_id = i.artisan_id))
     ORDER BY i.name, i.id`,
    [artisanId]
  );
  return {
    totals: await totals(artisanId, filters),
    statusCounts,
    byItem: breakdown.map((row) => ({
      itemId: row.item_id,
      name: row.name,
      units: Number(row.units),
      amount: row.amount,
      image: images.get(row.item_id)[0] || null,
    })),
    itemOptions,
  };
}

// Un pedido sin líneas del artesano responde igual que uno inexistente.
async function getOrder(artisanId, orderId) {
  const rows = await db.query(
    `SELECT ${LINE_COLUMNS} ${LINE_FROM}
     WHERE oi.artisan_id = ? AND o.id = ? ORDER BY oi.item_name, oi.id`,
    [artisanId, orderId]
  );
  if (!rows.length) throw notFound('No se encontró el pedido.');
  const images = await imagesFor(rows);
  const items = rows.map((row) => toLine(row, images));
  const [order] = rows;
  return {
    id: order.order_id,
    orderNumber: order.order_number,
    createdAt: order.ordered_at,
    status: order.status,
    buyerName: order.buyer_name,
    units: items.reduce((sum, item) => sum + item.quantity, 0),
    ownSubtotal: fromCents(items.reduce((sum, item) => sum + toCents(item.subtotal), 0)),
    items,
  };
}

async function countItems(artisanId) {
  const [row] = await db.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(stock = 0), 0) AS outOfStock
     FROM items WHERE artisan_id = ? AND deleted_at IS NULL`,
    [artisanId]
  );
  return { total: row.total, outOfStock: Number(row.outOfStock) };
}

async function dashboard(artisanId) {
  const items = await countItems(artisanId);
  const sales = await totals(artisanId);
  const recent = await findLines(buildWhere(artisanId), RECENT_SALES);
  return {
    stats: {
      items: items.total,
      inStock: items.total - items.outOfStock,
      outOfStock: items.outOfStock,
      unitsSold: sales.units,
      orders: sales.orders,
      pendingOrders: sales.pendingOrders,
      income: sales.amount,
    },
    recentSales: await toSales(recent),
  };
}

module.exports = { list, summary, getOrder, dashboard, totals, countItems };