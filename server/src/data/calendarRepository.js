const CONNECTION = `
  SELECT g.user_id AS userId, g.email, g.refresh_token AS refreshToken, g.connected_at AS connectedAt, u.active
  FROM tm_google_connections g JOIN tm_users u ON u.id = g.user_id`;
const toConnection = (row) => row && { ...row, active: Boolean(row.active) };
const MARK_PENDING = `pending = TRUE, revision = revision + 1, attempts = 0,
  next_attempt_at = CURRENT_TIMESTAMP, last_error = NULL`;

export function createCalendarRepository(db) {
  return {
    async getConnection(userId) {
      const [row] = await db.query(`${CONNECTION} WHERE g.user_id = ?`, [userId]);
      return toConnection(row);
    },
    async activeConnections() {
      return (await db.query(`${CONNECTION} WHERE u.active`)).map(toConnection);
    },
    /** Who uses which Google account. Several people may share one. */
    googleAccounts: () => db.query('SELECT user_id AS userId, email FROM tm_google_connections'),
    saveConnection({ userId, email, refreshToken }) {
      return db.query('REPLACE INTO tm_google_connections (user_id, email, refresh_token) VALUES (?, ?, ?)',
        [userId, email, refreshToken]);
    },
    /** Also forgets this person's events: without a connection we can no longer change them. */
    deleteConnection(userId) {
      return db.transaction(async (tx) => {
        await db.query('DELETE FROM tm_google_connections WHERE user_id = ?', [userId], tx);
        await db.query('UPDATE tm_calendar_sync SET owner_id = NULL, event_id = NULL WHERE owner_id = ?', [userId], tx);
      });
    },

    /** Marks the task as changed. Sending always uses its newest state. */
    enqueue(taskId, tx) {
      return db.query(
        `INSERT INTO tm_calendar_sync (task_id) VALUES (?) ON DUPLICATE KEY UPDATE ${MARK_PENDING}`, [taskId], tx);
    },
    /** After someone connects: the open tasks they gave or received. */
    enqueueOpenTasks(userId) {
      return db.query(
        `INSERT INTO tm_calendar_sync (task_id)
         SELECT id FROM tm_tasks WHERE status <> 'completed' AND (created_by = ? OR assigned_to = ?)
         ON DUPLICATE KEY UPDATE ${MARK_PENDING}`, [userId, userId]);
    },
    /** Events in this person's calendar that already show a task's newest state. */
    sentEvents: (ownerId) => db.query(
      `SELECT task_id AS taskId, event_id AS eventId, revision FROM tm_calendar_sync
       WHERE owner_id = ? AND event_id IS NOT NULL AND NOT pending`, [ownerId]),
    /** False once the task changed here after `revision`, or its event moved to another calendar. */
    async isUnchanged({ taskId, eventId, revision }, tx) {
      const rows = await db.query(
        `SELECT 1 FROM tm_calendar_sync
         WHERE task_id = ? AND event_id = ? AND revision = ? AND NOT pending FOR UPDATE`, [taskId, eventId, revision], tx);
      return rows.length > 0;
    },
    /** Which of these Google events belong to a task. An invited person's copy has the same id. */
    async taskEventIds(eventIds) {
      if (!eventIds.length) return new Set();
      const rows = await db.query('SELECT event_id AS id FROM tm_calendar_sync WHERE event_id IN (?)', [eventIds]);
      return new Set(rows.map((r) => r.id));
    },
    nextJobs: (limit) => db.query(
      `SELECT task_id AS taskId, owner_id AS ownerId, event_id AS eventId, revision, attempts FROM tm_calendar_sync
       WHERE pending AND next_attempt_at <= CURRENT_TIMESTAMP ORDER BY next_attempt_at LIMIT ?`, [limit]),
    setEvent: (taskId, ownerId, eventId) =>
      db.query('UPDATE tm_calendar_sync SET owner_id = ?, event_id = ? WHERE task_id = ?', [ownerId, eventId, taskId]),
    /** The revision check keeps the job if the task changed again while it was being sent. */
    completeJob: ({ taskId, revision }) => db.query(
      `UPDATE tm_calendar_sync SET pending = FALSE, attempts = 0, last_error = NULL
       WHERE task_id = ? AND revision = ?`, [taskId, revision]),
    failJob: ({ taskId, revision }, message, delaySeconds) => db.query(
      `UPDATE tm_calendar_sync SET attempts = attempts + 1, last_error = ?,
         next_attempt_at = CURRENT_TIMESTAMP + INTERVAL ? SECOND
       WHERE task_id = ? AND revision = ?`,
      [message.slice(0, 500), delaySeconds, taskId, revision]),
    /** For a deleted task whose event is gone too. */
    removeJob: (taskId) => db.query('DELETE FROM tm_calendar_sync WHERE task_id = ?', [taskId]),

    /** Changes waiting for this person's calendar, including events that do not exist yet. */
    async pendingSummary(userId) {
      const [row] = await db.query(
        `SELECT COUNT(*) AS pending, MAX(s.last_error) AS lastError
         FROM tm_calendar_sync s
         LEFT JOIN tm_tasks t ON t.id = s.task_id
         LEFT JOIN tm_google_connections giver ON giver.user_id = t.created_by
         WHERE s.pending AND (s.owner_id = ? OR (s.owner_id IS NULL
           AND (t.created_by = ? OR (t.assigned_to = ? AND giver.user_id IS NULL))))`,
        [userId, userId, userId]);
      return row;
    },
  };
}
