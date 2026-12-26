'use strict';

// Aplica en orden los archivos de db/migrations que aún no se han ejecutado.
// MySQL confirma cada DDL al instante, así que una migración puede quedar a
// medias: cada archivo debe poder repetirse sin perder datos.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../src/config');

const migrationsDir = path.join(config.rootDir, 'db', 'migrations');

async function migrate() {
  const connection = await mysql.createConnection({
    ...config.db,
    charset: 'utf8mb4',
    timezone: 'Z',
    multipleStatements: true,
  });
  const lockName = `migrate:${config.db.database}`.slice(0, 64);
  try {
    await connection.query(
      "SET time_zone = '+00:00', sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'"
    );
    // Evita que dos procesos migren a la vez. Se libera al cerrar la conexión.
    const [[lock]] = await connection.query('SELECT GET_LOCK(?, 30) AS acquired', [lockName]);
    if (lock.acquired !== 1) throw new Error('Ya hay otra migración en curso.');

    await connection.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(191) NOT NULL PRIMARY KEY,
      checksum CHAR(64) NOT NULL,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    const [rows] = await connection.query('SELECT name, checksum FROM schema_migrations');
    const applied = new Map(rows.map((row) => [row.name, row.checksum]));
    const files = fs.readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();
    let count = 0;

    for (const name of files) {
      const sql = fs.readFileSync(path.join(migrationsDir, name), 'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');
      if (applied.has(name)) {
        if (applied.get(name) !== checksum) {
          throw new Error(`${name} ya se aplicó y ha cambiado. Crea una migración nueva.`);
        }
        continue;
      }
      await connection.query(sql);
      await connection.query('INSERT INTO schema_migrations (name, checksum) VALUES (?, ?)', [
        name,
        checksum,
      ]);
      console.log(`Aplicada: ${name}`);
      count += 1;
    }
    console.log(count ? `Migraciones aplicadas: ${count}.` : 'La base de datos ya está al día.');
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  migrate().catch((err) => {
    console.error('Error al migrar:', err.message);
    process.exitCode = 1;
  });
}

module.exports = migrate;