/** Phones that get notifications. A phone counts only while the login that registered it is still valid. */
export function createPushRepository(db) {
  return {
    /** A phone belongs to whoever logged in on it last. */
    save(userId, token) {
      return db.query(
        `INSERT INTO tm_push_devices (token, user_id, token_version)
         SELECT ?, id, token_version FROM tm_users WHERE id = ?
         ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), token_version = VALUES(token_version), seen_at = CURRENT_TIMESTAMP`,
        [token, userId]);
    },
    async tokensOf(userId, days) {
      const rows = await db.query(
        `SELECT d.token FROM tm_push_devices d
         JOIN tm_users u ON u.id = d.user_id AND u.active AND u.token_version = d.token_version
         WHERE d.user_id = ? AND d.seen_at > CURRENT_TIMESTAMP - INTERVAL ? DAY`, [userId, days]);
      return rows.map((row) => row.token);
    },
    remove: (userId, token) => db.query('DELETE FROM tm_push_devices WHERE token = ? AND user_id = ?', [token, userId]),
  };
}
