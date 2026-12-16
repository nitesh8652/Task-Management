/**
 * SQL for a person's place in the list of everyone who ever joined; the client turns it into their colour.
 * It never changes and nobody shares it, because people are deactivated, never deleted.
 */
export const colorIndex = (table) => `(SELECT COUNT(*) FROM tm_users earlier WHERE earlier.id < ${table}.id)`;

const COLUMNS = `id, name, email, role, avatar_seed AS avatarSeed, active, created_at AS createdAt,
  ${colorIndex('tm_users')} AS colorIndex`;
const toUser = (row) => row && { ...row, active: Boolean(row.active) };

export function createUserRepository(db) {
  return {
    async anyExists(tx) {
      const rows = await db.query(`SELECT id FROM tm_users LIMIT 1${tx ? ' FOR UPDATE' : ''}`, [], tx);
      return rows.length > 0;
    },
    async findById(id, tx) {
      const [row] = await db.query(`SELECT ${COLUMNS} FROM tm_users WHERE id = ?`, [id], tx);
      return toUser(row);
    },
    /** Includes passwordHash and tokenVersion: for authentication only. */
    async findCredentials({ id, email }) {
      const [row] = await db.query(
        `SELECT ${COLUMNS}, password_hash AS passwordHash, token_version AS tokenVersion
         FROM tm_users WHERE ${id ? 'id' : 'email'} = ?`,
        [id ?? email],
      );
      return toUser(row);
    },
    async list({ activeOnly }) {
      const rows = await db.query(
        `SELECT ${COLUMNS} FROM tm_users ${activeOnly ? 'WHERE active' : ''} ORDER BY active DESC, name`,
      );
      return rows.map(toUser);
    },
    async create({ name, email, passwordHash, role, avatarSeed }, tx) {
      const { insertId } = await db.query(
        'INSERT INTO tm_users (name, email, password_hash, role, avatar_seed) VALUES (?, ?, ?, ?, ?)',
        [name, email, passwordHash, role, avatarSeed],
        tx,
      );
      return insertId;
    },
    update(id, { name, email, role, active }) {
      return db.query('UPDATE tm_users SET name = ?, email = ?, role = ?, active = ? WHERE id = ?', [
        name, email, role, active, id,
      ]);
    },
    /** Bumping token_version signs the user out everywhere. */
    updatePassword(id, passwordHash) {
      return db.query(
        'UPDATE tm_users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?',
        [passwordHash, id],
      );
    },
  };
}
