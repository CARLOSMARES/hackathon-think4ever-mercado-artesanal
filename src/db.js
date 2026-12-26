'use strict';

const mysql = require('mysql2/promise');
const config = require('./config');

const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
  timezone: 'Z',
});

// Fechas en UTC y modo estricto: el servidor no lo activa por defecto y, sin él,
// MySQL recorta o cambia los valores no válidos en lugar de rechazarlos.
const SESSION_SQL =
  "SET time_zone = '+00:00', sql_mode = 'STRICT_TRANS_TABLES,ONLY_FULL_GROUP_BY,NO_ENGINE_SUBSTITUTION'";

pool.on('connection', (connection) => {
  connection.query(SESSION_SQL, (err) => {
    if (err) console.error('[db] No se pudo configurar la sesión:', err.code);
  });
});

async function query(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

// Ejecuta work(connection) en una transacción y la revierte si falla.
async function withTransaction(work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (err) {
    try {
      await connection.rollback();
    } catch (rollbackErr) {
      console.error('[db] Error al revertir la transacción:', rollbackErr.code);
    }
    throw err;
  } finally {
    connection.release();
  }
}

async function ping() {
  await pool.query('SELECT 1');
}

module.exports = { pool, query, withTransaction, ping, close: () => pool.end() };