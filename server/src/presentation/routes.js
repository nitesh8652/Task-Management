import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireAdmin, requireLogin } from './middleware/auth.js';
import { notFound } from '../business/errors.js';

export function createRoutes({ auth, users, tasks, notes, calendar, authService }) {
  const router = Router();
  const passwordLimit = rateLimit({
    windowMs: 15 * 60_000,
    limit: 20,
    skipSuccessfulRequests: true,
    message: { error: 'Too many attempts. Please wait 15 minutes and try again.' },
  });

  router.get('/auth/status', auth.status);
  router.post('/auth/setup', passwordLimit, auth.setup);
  router.post('/auth/login', passwordLimit, auth.login);
  router.post('/auth/logout', auth.logout);

  router.use(requireLogin(authService)); // everything below needs a login

  router.get('/auth/me', auth.me);
  router.post('/auth/password', passwordLimit, auth.changePassword);

  router.get('/users', users.list);
  router.post('/users', requireAdmin, users.create);
  router.patch('/users/:id', requireAdmin, users.update);

  router.get('/tasks', tasks.list);
  router.get('/tasks/calendar', tasks.calendar);
  router.post('/tasks', tasks.create);
  router.put('/tasks/:id', tasks.update);
  router.patch('/tasks/:id/status', tasks.setStatus);
  router.delete('/tasks/:id', tasks.remove);
  router.get('/tasks/:id/notes', tasks.listNotes);
  router.post('/tasks/:id/notes', tasks.sendNote);

  router.get('/inbox', notes.inbox);
  router.get('/inbox/unread', notes.unreadCount);
  router.post('/inbox/read', notes.markInboxRead);

  router.get('/notes', notes.list);
  router.post('/notes', notes.create);
  router.put('/notes/:id', notes.update);
  router.delete('/notes/:id', notes.remove);

  router.get('/google/status', calendar.status);
  router.get('/google/connect', calendar.connect);
  router.get('/google/callback', calendar.callback);
  router.post('/google/disconnect', calendar.disconnect);

  router.get('/google/events', calendar.listEvents);
  router.post('/google/events', calendar.createEvent);
  router.patch('/google/events/:id', calendar.updateEvent);
  router.post('/google/events/:id/response', calendar.respond);
  router.delete('/google/events/:id', calendar.removeEvent);

  router.use(() => { throw notFound(); });
  return router;
}
