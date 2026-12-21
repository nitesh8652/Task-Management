import { colorIndex } from './userRepository.js';

/** What people add to the entries of the Chores page: comments, and which CRM entries are completed. */
export function createChoreRepository(db) {
  return {
    /** Oldest first. */
    async listComments(refs) {
      if (!refs.length) return [];
      const rows = await db.query(
        `SELECT c.id, c.item_ref AS ref, c.body, c.created_at AS createdAt,
           u.id AS authorId, u.name AS authorName, u.avatar_seed AS authorAvatar, ${colorIndex('u')} AS authorColor
         FROM tm_chore_comments c JOIN tm_users u ON u.id = c.author_id
         WHERE c.item_ref IN (?) ORDER BY c.id`, [refs]);
      return rows.map(({ authorId, authorName, authorAvatar, authorColor, ...comment }) => ({
        ...comment, author: { id: authorId, name: authorName, avatarSeed: authorAvatar, colorIndex: authorColor },
      }));
    },
    addComment: ({ ref, authorId, body }) =>
      db.query('INSERT INTO tm_chore_comments (item_ref, author_id, body) VALUES (?, ?, ?)', [ref, authorId, body]),

    /** Newest first. */
    listCompletions: (since) => db.query(
      `SELECT d.item_ref AS ref, d.due, d.item, d.completed_at AS completedAt, u.name AS completedBy
       FROM tm_chore_completions d JOIN tm_users u ON u.id = d.completed_by
       WHERE d.completed_at >= ? ORDER BY d.completed_at DESC, d.id DESC`, [since]),
    /** Completing the same entry twice keeps the first time. */
    complete: ({ ref, due, item, userId }) => db.query(
      `INSERT INTO tm_chore_completions (item_ref, due, item, completed_by) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE id = id`, [ref, due, JSON.stringify(item), userId]),
    reopen: ({ ref, due }) => db.query('DELETE FROM tm_chore_completions WHERE item_ref = ? AND due = ?', [ref, due]),
  };
}
