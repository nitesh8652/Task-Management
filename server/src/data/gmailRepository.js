export function createGmailRepository(db) {
  return {
    async getConnection(userId) {
      const [row] = await db.query(
        `SELECT email, refresh_token AS refreshToken, connected_at AS connectedAt
         FROM tm_gmail_connections WHERE user_id = ?`, [userId]);
      return row;
    },
    saveConnection: ({ userId, email, refreshToken }) =>
      db.query('REPLACE INTO tm_gmail_connections (user_id, email, refresh_token) VALUES (?, ?, ?)',
        [userId, email, refreshToken]),
    deleteConnection: (userId) => db.query('DELETE FROM tm_gmail_connections WHERE user_id = ?', [userId]),
  };
}
