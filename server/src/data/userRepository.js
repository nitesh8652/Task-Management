/**
 * SQL for a person's place in the list of everyone who ever joined; the client turns it into their colour.
 * It never changes and nobody shares it, because the row of a deleted person stays.
 */
export const colorIndex = (table) => `(SELECT COUNT(*) FROM tm_users earlier WHERE earlier.id < ${table}.id)`;

/** The email column holds what the person logs in with: their email or, without one, their name. Only an email has an @. */
export const emailOf = (table) => `IF(${table}.email LIKE '%@%', ${table}.email, NULL)`;

const COLUMNS = `id, name, ${emailOf('tm_users')} AS email, role, avatar_seed AS avatarSeed, active, created_at AS createdAt,
  ${colorIndex('tm_users')} AS colorIndex`;
const toUser = (row) => row && { ...row, active: Boolean(row.active) };

// Tasks and notes point to people, so a deleted person's row stays, with only the name. This address marks it.
const DELETED_EMAIL = "CONCAT('deleted-', id, '@deleted.invalid')";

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
    async findCredentials({ id, login }) {
      const [row] = await db.query(
        `SELECT ${COLUMNS}, password_hash AS passwordHash, token_version AS tokenVersion
         FROM tm_users WHERE ${id ? 'id' : 'email'} = ?`,
        [id ?? login],
      );
      return toUser(row);
    },
    /** Without deleted people. */
    async list({ activeOnly }) {
      const rows = await db.query(
        `SELECT ${COLUMNS} FROM tm_users WHERE ${activeOnly ? 'active' : `email <> ${DELETED_EMAIL}`} ORDER BY active DESC, name`,
      );
      return rows.map(toUser);
    },
    async create({ name, login, passwordHash, role, avatarSeed }, tx) {
      const { insertId } = await db.query(
        'INSERT INTO tm_users (name, email, password_hash, role, avatar_seed) VALUES (?, ?, ?, ?, ?)',
        [name, login, passwordHash, role, avatarSeed],
        tx,
      );
      return insertId;
    },
    update(id, { name, login, role, active }) {
      return db.query('UPDATE tm_users SET name = ?, email = ?, role = ?, active = ? WHERE id = ?', [
        name, login, role, active, id,
      ]);
    },
    /** Ends the account for good and frees the email or name they logged in with. Returns whether there was someone to delete. */
    async remove(id) {
      const { affectedRows } = await db.query(
        `UPDATE tm_users SET email = ${DELETED_EMAIL}, password_hash = '', role = 'employee', active = FALSE,
         token_version = token_version + 1 WHERE id = ? AND email <> ${DELETED_EMAIL}`, [id]);
      return affectedRows > 0;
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
