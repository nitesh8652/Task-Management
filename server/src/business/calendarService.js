import { createHash } from 'node:crypto';
import { badRequest } from './errors.js';

const STATUS_LABEL = { pending: 'Pending', on_progress: 'On progress', completed: 'Completed' };
const EVENT_MINUTES = 30;
const MAX_RETRY_SECONDS = 3600;

/** The event ends at the deadline. `guest` is the email to invite, if any. */
export function toEvent(task, guest) {
  const end = new Date(task.dueAt);
  const start = new Date(end.getTime() - EVENT_MINUTES * 60_000);
  return {
    status: 'confirmed', // restores the event if someone deleted it in Google Calendar
    summary: task.status === 'pending' ? task.title : `[${STATUS_LABEL[task.status]}] ${task.title}`,
    description: [task.description, `Given by: ${task.creator.name}`, `Status: ${STATUS_LABEL[task.status]}`]
      .filter(Boolean).join('\n\n'),
    start: { dateTime: start.toISOString() },
    end: { dateTime: end.toISOString() },
    attendees: guest ? [{ email: guest }] : [],
  };
}

export function createCalendarService({ calendar, tasks, google, cipher, log = console }) {
  const access = new Map(); // user id -> cached Google access token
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
      const guest = owner.userId === task.assignee.id ? null : receiver?.email ?? task.assignee.email;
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
