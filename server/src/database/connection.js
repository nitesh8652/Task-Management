import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

/** Database layer: owns the MySQL pool, transactions and schema. */
export function createDatabase({ ca, ...config }) {
  const pool = mysql.createPool({
    ...config,
    // MySQL's default login needs TLS or the server's public key. Fetching that key is
    // only safe when the connection never leaves this machine; elsewhere require TLS.
    ...(LOOPBACK.has(config.host) ? { allowPublicKeyRetrieval: true } : { ssl: ca ? { ca } : {} }),
    connectionLimit: 10,
    charset: 'utf8mb4',
    timezone: 'Z', // every DATETIME is stored and read as UTC
  });
  pool.pool.on('connection', (conn) => conn.query("SET time_zone = '+00:00'"));

  return {
    async query(sql, params = [], tx = pool) {
      const [result] = await tx.query(sql, params);
      return result;
    },

    async transaction(work) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const result = await work(conn);
        await conn.commit();
        return result;
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    },

    async migrate() {
      const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
      const statements = sql.replace(/^--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
      for (const statement of statements) await pool.query(statement);
    },

    close: () => pool.end(),
  };
}
