/** Every query is scoped by userId, so a note is only ever reachable by its owner. */
export function createPersonalNoteRepository(db) {
  const SELECT = 'SELECT id, title, body, updated_at AS updatedAt FROM tm_personal_notes';
  return {
    list: (userId) => db.query(`${SELECT} WHERE user_id = ? ORDER BY updated_at DESC, id DESC`, [userId]),
    async find(userId, id) {
      const [row] = await db.query(`${SELECT} WHERE user_id = ? AND id = ?`, [userId, id]);
      return row;
    },
    async create(userId, { title, body }) {
      const { insertId } = await db.query(
        'INSERT INTO tm_personal_notes (user_id, title, body) VALUES (?, ?, ?)', [userId, title, body]);
      return insertId;
    },
    update: (userId, id, { title, body }) =>
      db.query('UPDATE tm_personal_notes SET title = ?, body = ? WHERE user_id = ? AND id = ?', [title, body, userId, id]),
    async remove(userId, id) {
      const { affectedRows } = await db.query('DELETE FROM tm_personal_notes WHERE user_id = ? AND id = ?', [userId, id]);
      return affectedRows > 0;
    },
  };
}
