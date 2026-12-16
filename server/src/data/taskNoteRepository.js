import { colorIndex } from './userRepository.js';

const SELECT = `
  SELECT n.id, n.body, n.read_at AS readAt, n.created_at AS createdAt,
         t.id AS taskId, t.title AS taskTitle,
         s.id AS senderId, s.name AS senderName, s.avatar_seed AS senderAvatar,
         ${colorIndex('s')} AS senderColor
  FROM tm_task_notes n
  JOIN tm_tasks t ON t.id = n.task_id
  JOIN tm_users s ON s.id = n.sender_id`;

const toNote = (r) => ({
  id: r.id,
  body: r.body,
  readAt: r.readAt,
  createdAt: r.createdAt,
  task: { id: r.taskId, title: r.taskTitle },
  sender: { id: r.senderId, name: r.senderName, avatarSeed: r.senderAvatar, colorIndex: r.senderColor },
});

export function createTaskNoteRepository(db) {
  return {
    create({ taskId, senderId, recipientId, body }) {
      return db.query('INSERT INTO tm_task_notes (task_id, sender_id, recipient_id, body) VALUES (?, ?, ?, ?)',
        [taskId, senderId, recipientId, body]);
    },
    async listForTask(taskId) {
      return (await db.query(`${SELECT} WHERE n.task_id = ? ORDER BY n.id DESC`, [taskId])).map(toNote);
    },
    async listForRecipient(recipientId) {
      return (await db.query(`${SELECT} WHERE n.recipient_id = ? ORDER BY n.id DESC LIMIT 100`, [recipientId]))
        .map(toNote);
    },
    async countUnread(recipientId) {
      const [row] = await db.query(
        'SELECT COUNT(*) AS total FROM tm_task_notes WHERE recipient_id = ? AND read_at IS NULL', [recipientId]);
      return row.total;
    },
    markRead(recipientId, upToId) {
      return db.query(
        'UPDATE tm_task_notes SET read_at = CURRENT_TIMESTAMP WHERE recipient_id = ? AND id <= ? AND read_at IS NULL',
        [recipientId, upToId]);
    },
  };
}
