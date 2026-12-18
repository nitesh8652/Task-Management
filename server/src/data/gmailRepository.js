export function createGmailRepository(db) {
  return {
    async getConnection(userId) {
      const [row] = await db.query(
        `SELECT email, refresh_token AS refreshToken, connected_at AS connectedAt
         FROM tm_gmail_connections WHERE user_id = ?`, [userId]);
      return row;
    },
    /** The mailbox the team shares: the one an active admin connected first. */
    async getSharedConnection() {
      const [row] = await db.query(
        `SELECT g.user_id AS userId, g.email, g.refresh_token AS refreshToken
         FROM tm_gmail_connections g JOIN tm_users u ON u.id = g.user_id
         WHERE u.role = 'admin' AND u.active ORDER BY g.connected_at, g.user_id LIMIT 1`);
      return row;
    },
    saveConnection: ({ userId, email, refreshToken }) =>
      db.query('REPLACE INTO tm_gmail_connections (user_id, email, refresh_token) VALUES (?, ?, ?)',
        [userId, email, refreshToken]),
    deleteConnection: (userId) => db.query('DELETE FROM tm_gmail_connections WHERE user_id = ?', [userId]),
  };
}
