import { createHash } from 'node:crypto';
import { badRequest } from './errors.js';

const STATUS_LABEL = { pending: 'Pending', on_progress: 'On progress', completed: 'Completed' };
const EVENT_MINUTES = 30;
const MAX_RETRY_SECONDS = 3600;
const PULL_LOOKBACK_MS = 7 * 86_400_000; // after a restart; Google rejects much older
const CLOCK_SKEW_MS = 60_000;
const MAX_TITLE = 160;

const titleOf = (task) => (task.status === 'pending' ? task.title : `[${STATUS_LABEL[task.status]}] ${task.title}`);

/** The event ends at the deadline. `guest` is the email to invite, if any. */
export function toEvent(task, guest) {
  const end = new Date(task.dueAt);
  const start = new Date(end.getTime() - EVENT_MINUTES * 60_000);
  return {
    status: 'confirmed', // restores the event if someone deleted it in Google Calendar
    summary: titleOf(task),
    description: [task.description, `Given by: ${task.creator.name}`, `Status: ${STATUS_LABEL[task.status]}`]
      .filter(Boolean).join('\n\n'),
    start: { dateTime: start.toISOString() },
    end: { dateTime: end.toISOString() },
    attendees: guest ? [{ email: guest }] : [],
  };
}

/** The task's title and due time after someone edited its event in Google, or null if neither changed. */
export function editsFrom(event, task) {
  if (event.status === 'cancelled') return null;
  let { title, dueAt } = task;
  if (event.summary && event.summary !== titleOf(task)) {
    title = event.summary.replace(/^\[(Pending|On progress|Completed)\]\s*/, '').trim().slice(0, MAX_TITLE) || title;
  }
  // An event changed to all-day has no time, so the task keeps its own.
  if (event.end?.dateTime && Date.parse(event.end.dateTime) !== new Date(dueAt).getTime()) {
    dueAt = new Date(event.end.dateTime);
  }
  return title === task.title && dueAt === task.dueAt ? null : { title, dueAt };
}

export function createCalendarService({ db, calendar, tasks, google, cipher, log = console }) {
  const access = new Map(); // user id -> cached Google access token
  const pulledAt = new Map(); // user id -> when their calendar was last checked for edits
  const pullErrors = new Map(); // user id -> last logged message, so an expired sign-in is logged once
  let running = null;
  let rerun = false;

  async function accessToken({ userId, refreshToken }) {
    let token = access.get(userId);
    if (!token || token.expiresAt <= Date.now()) {
      token = await google.refreshAccessToken(cipher.decrypt(refreshToken));
      access.set(userId, token);
    }
    return token.accessToken;
  }

  /** Runs a Google call as this person; a rejected token is not used again. */
  async function as(connection, call) {
    try {
      return await call(await accessToken(connection));
    } catch (err) {
      if (err.status === 401) access.delete(connection.userId);
      throw err;
    }
  }

  const activeConnection = async (userId) => {
    const connection = await calendar.getConnection(userId);
    return connection?.active ? connection : undefined;
  };

  // Every calendar gets its own event id, so moving an event never clashes with an old copy.
  const eventIdFor = (task, ownerId) =>
    createHash('sha256').update(`${task.googleEventId}:${ownerId}`).digest('hex').slice(0, 32);

  /**
   * A task has one event. It lives in the giver's calendar and invites the receiver;
   * if the giver has not connected Google, it lives in the receiver's own calendar.
   */
  async function runJob(job) {
    const task = await tasks.findById(job.taskId);
    const giver = task && await activeConnection(task.creator.id);
    const receiver = task && (task.assignee.id === task.creator.id ? giver : await activeConnection(task.assignee.id));
    const owner = giver ?? receiver;

    let { eventId } = job;
    if (job.ownerId && job.ownerId !== owner?.userId) {
      const previous = await calendar.getConnection(job.ownerId);
      if (previous) await as(previous, (token) => google.deleteEvent(token, job.eventId));
      await calendar.setEvent(job.taskId, null, null);
    }
    if (owner) {
      if (job.ownerId !== owner.userId) {
        eventId = eventIdFor(task, owner.userId);
        await calendar.setEvent(task.id, owner.userId, eventId); // saved first, so a retry finds the same event
      }
      let guest = owner.userId === task.assignee.id ? null : receiver?.email ?? task.assignee.email;
      if (guest?.toLowerCase() === owner.email.toLowerCase()) guest = null; // they share this calendar
      await as(owner, (token) => google.upsertEvent(token, eventId, toEvent(task, guest)));
      await tasks.markSynced(task.id);
    }
    if (task) await calendar.completeJob(job);
    else await calendar.removeJob(job.taskId);
  }

  async function drain() {
    if (!google.isConfigured) return;
    for (let jobs; (jobs = await calendar.nextJobs(20)).length; ) {
      for (const job of jobs) {
        try {
          await runJob(job);
        } catch (err) {
          log.error(`Calendar sync failed for task ${job.taskId}: ${err.message}`);
          await calendar.failJob(job, err.message, Math.min(30 * 2 ** job.attempts, MAX_RETRY_SECONDS));
        }
      }
    }
  }

  /**
   * Copies edits made in Google (title and time) back to the tasks this person gave.
   * Only the giver may edit a task, so edits by a receiver are not copied.
   * Returns how many tasks changed.
   */
  async function pull(connection) {
    const { userId } = connection;
    const startedAt = Date.now();
    const since = Math.max((pulledAt.get(userId) ?? 0) - CLOCK_SKEW_MS, startedAt - PULL_LOOKBACK_MS);
    // Read before asking Google: if a task changes here meanwhile, its revision no longer matches.
    const sent = new Map((await calendar.sentEvents(userId)).map((row) => [row.eventId, row]));
    let changed = 0;
    if (sent.size) {
      const events = await as(connection, (token) =>
        google.listEvents(token, { updatedMin: new Date(since).toISOString(), singleEvents: false }));
      for (const event of events) {
        const row = sent.get(event.id);
        if (!row) continue;
        changed += await db.transaction(async (tx) => {
          const task = await tasks.findById(row.taskId, tx);
          const edits = task?.creator.id === userId && editsFrom(event, task);
          if (!edits || !(await calendar.isUnchanged(row, tx))) return 0;
          await tasks.update(task.id, { description: task.description, ...edits }, tx);
          return 1;
        });
      }
    }
    pulledAt.set(userId, startedAt);
    pullErrors.delete(userId);
    return changed;
  }

  /** Checks everyone's calendar. Never rejects. */
  async function pullAll() {
    if (!google.isConfigured) return;
    try {
      for (const connection of await calendar.activeConnections()) {
        try {
          await pull(connection);
        } catch (err) {
          if (pullErrors.get(connection.userId) !== err.message) {
            log.error(`Reading Google Calendar failed for user ${connection.userId}: ${err.message}`);
          }
          pullErrors.set(connection.userId, err.message);
        }
      }
    } catch (err) {
      log.error(`Reading Google Calendar failed: ${err.message}`);
    }
  }

  /** Sends waiting changes now. Never rejects; one run at a time. */
  function sync() {
    if (running) {
      rerun = true;
      return running;
    }
    running = (async () => {
      do {
        rerun = false;
        await drain().catch((err) => log.error(`Calendar sync failed: ${err.message}`));
      } while (rerun);
      running = null;
    })();
    return running;
  }

  return {
    sync,
    as,
    activeConnection,
    pull,
    pullAll,
    kick: () => void sync(),
    enqueue: (taskId, tx) => calendar.enqueue(taskId, tx),

    async status(actor) {
      const [connection, waiting] = await Promise.all([calendar.getConnection(actor.id), calendar.pendingSummary(actor.id)]);
      return {
        configured: google.isConfigured,
        connected: Boolean(connection),
        email: connection?.email,
        connectedAt: connection?.connectedAt,
        pending: connection ? waiting.pending : 0,
        lastError: connection ? waiting.lastError : null,
      };
    },

    authorizationUrl(state) {
      if (!google.isConfigured) throw badRequest('Google Calendar is not set up on the server yet.');
      return google.authorizationUrl(state);
    },

    async connect(actor, code) {
      const { refreshToken, scope, email } = await google.exchangeCode(code);
      if (!refreshToken || !scope.includes('calendar.events')) {
        throw badRequest('Google did not grant calendar access. Try again and allow it.');
      }
      access.delete(actor.id);
      pulledAt.delete(actor.id);
      await calendar.saveConnection({ userId: actor.id, email, refreshToken: cipher.encrypt(refreshToken) });
      await calendar.enqueueOpenTasks(actor.id);
      sync();
    },

    async disconnect(actor) {
      access.delete(actor.id);
      await calendar.deleteConnection(actor.id);
    },
  };
}
