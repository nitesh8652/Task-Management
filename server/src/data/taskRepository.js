import { colorIndex, emailOf } from './userRepository.js';

const JOINS = `
  FROM tm_tasks t
  JOIN tm_users c ON c.id = t.created_by
  JOIN tm_users a ON a.id = t.assigned_to`;
const SELECT = `
  SELECT t.id, t.title, t.description, t.status, t.due_at AS dueAt, t.assigned_at AS assignedAt,
         t.completed_at AS completedAt, t.google_event_id AS googleEventId,
         t.calendar_synced_at AS calendarSyncedAt,
         c.id AS creatorId, c.name AS creatorName, c.avatar_seed AS creatorAvatar,
         ${colorIndex('c')} AS creatorColor,
         a.id AS assigneeId, a.name AS assigneeName, a.avatar_seed AS assigneeAvatar, ${emailOf('a')} AS assigneeEmail,
         ${colorIndex('a')} AS assigneeColor
  ${JOINS}`;

const toTask = (r) => r && {
  id: r.id,
  title: r.title,
  description: r.description,
  status: r.status,
  dueAt: r.dueAt,
  assignedAt: r.assignedAt,
  completedAt: r.completedAt,
  googleEventId: r.googleEventId,
  calendarSyncedAt: r.calendarSyncedAt,
  creator: { id: r.creatorId, name: r.creatorName, avatarSeed: r.creatorAvatar, colorIndex: r.creatorColor },
  assignee: {
    id: r.assigneeId, name: r.assigneeName, avatarSeed: r.assigneeAvatar, colorIndex: r.assigneeColor, email: r.assigneeEmail,
  },
};

function where({ assignedTo, createdBy, involving, search, status, from, to }) {
  const clauses = [];
  const params = [];
  const add = (sql, ...values) => { clauses.push(sql); params.push(...values); };
  if (assignedTo) add('t.assigned_to = ?', assignedTo);
  if (createdBy) add('t.created_by = ?', createdBy);
  if (involving) add('(t.assigned_to = ? OR t.created_by = ?)', involving, involving);
  if (status) add('t.status = ?', status);
  if (from) add('t.due_at >= ?', from);
  if (to) add('t.due_at < ?', to);
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    add('(t.title LIKE ? OR t.description LIKE ? OR a.name LIKE ? OR c.name LIKE ?)', like, like, like, like);
  }
  return { sql: clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '', params };
}

export function createTaskRepository(db) {
  return {
    async findById(id, tx) {
      const [row] = await db.query(`${SELECT} WHERE t.id = ?${tx ? ' FOR UPDATE OF t' : ''}`, [id], tx);
      return toTask(row);
    },
    async list(filter, { limit, offset }) {
      const { sql, params } = where(filter);
      const rows = await db.query(
        `${SELECT}${sql} ORDER BY t.status = 'completed', t.due_at, t.id LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      );
      return rows.map(toTask);
    },
    /** Everything that matches, in date order. Callers must keep the date range short. */
    async listByDueDate(filter) {
      const { sql, params } = where(filter);
      return (await db.query(`${SELECT}${sql} ORDER BY t.due_at, t.id`, params)).map(toTask);
    },
    async listOpen() {
      return (await db.query(`${SELECT} WHERE t.status <> 'completed' ORDER BY t.due_at, t.id`)).map(toTask);
    },
    /** Newest first. */
    async listCompletedSince(since) {
      return (await db.query(
        `${SELECT} WHERE t.status = 'completed' AND t.completed_at >= ? ORDER BY t.completed_at DESC, t.id DESC`, [since])).map(toTask);
    },
    async countByStatus(filter) {
      const { sql, params } = where({ ...filter, status: undefined });
      const rows = await db.query(
        `SELECT t.status, COUNT(*) AS total ${JOINS}${sql} GROUP BY t.status`, params);
      const counts = { pending: 0, on_progress: 0, completed: 0 };
      for (const row of rows) counts[row.status] = row.total;
      return counts;
    },
    async create({ title, description, dueAt, createdBy, assignedTo, googleEventId }, tx) {
      const { insertId } = await db.query(
        `INSERT INTO tm_tasks (title, description, due_at, created_by, assigned_to, google_event_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [title, description, dueAt, createdBy, assignedTo, googleEventId],
        tx,
      );
      return insertId;
    },
    update(id, { title, description, dueAt }, tx) {
      return db.query('UPDATE tm_tasks SET title = ?, description = ?, due_at = ? WHERE id = ?',
        [title, description, dueAt, id], tx);
    },
    /** A new receiver starts fresh: new hand-over time, status back to pending. */
    reassign(id, assignedTo, tx) {
      return db.query(
        `UPDATE tm_tasks SET assigned_to = ?, assigned_at = CURRENT_TIMESTAMP, status = 'pending',
         completed_at = NULL WHERE id = ?`,
        [assignedTo, id], tx,
      );
    },
    updateStatus(id, status, tx) {
      return db.query(
        `UPDATE tm_tasks SET status = ?, completed_at = IF(? = 'completed', CURRENT_TIMESTAMP, NULL) WHERE id = ?`,
        [status, status, id], tx,
      );
    },
    markSynced(id) {
      return db.query('UPDATE tm_tasks SET calendar_synced_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
    },
    remove(id, tx) {
      return db.query('DELETE FROM tm_tasks WHERE id = ?', [id], tx);
    },
  };
}
