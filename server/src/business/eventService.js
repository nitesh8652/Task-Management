import { randomUUID } from 'node:crypto';
import { GoogleError } from '../data/googleAuthClient.js';
import { AppError, badRequest, conflict, forbidden, notFound } from './errors.js';

// Stored in the Google event, because people who share a Google account look the same to Google.
const CREATOR_KEY = 'taskAppUserId';

const sameEmail = (a, b) => a?.toLowerCase() === b?.toLowerCase();
const webLink = (url) => (url?.startsWith('https://') ? url : null);

const meetLinkOf = (event) =>
  webLink(event.hangoutLink ?? event.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri);

/**
 * Who created an event: { name, colorIndex, isMe }. Only people in this app have a colour. The name is null when it was made in Google itself
 * with an account that several people share, because then nobody can tell.
 */
function creatorOf(event, { actor, connection, accounts, people }) {
  const creator = event.creator ?? event.organizer;
  const usersOfAccount = accounts.filter((a) => sameEmail(a.email, creator?.self ? connection.email : creator?.email));
  if (!usersOfAccount.length) return { name: creator?.displayName ?? creator?.email ?? null, isMe: false };
  const stored = Number(event.extendedProperties?.shared?.[CREATOR_KEY]);
  const userId = people.has(stored) ? stored : usersOfAccount.length === 1 ? usersOfAccount[0].userId : null;
  const person = people.get(userId);
  return { name: person?.name ?? null, colorIndex: person?.colorIndex, isMe: userId === actor.id };
}

const isEditable = (event) => (event.eventType ?? 'default') === 'default' && !event.locked
  && Boolean(event.organizer?.self || event.guestsCanModify);

/** What the browser needs to know about a Google event. */
function toView(event, context) {
  const attendees = (event.attendees ?? []).filter((a) => !a.resource); // no meeting rooms
  const allDay = Boolean(event.start.date);
  return {
    id: event.id,
    title: event.summary ?? '(No title)',
    description: event.description ?? '', // may contain HTML
    location: event.location ?? '',
    allDay,
    start: allDay ? event.start.date : event.start.dateTime,
    end: allDay ? event.end.date : event.end.dateTime,
    repeats: Boolean(event.recurringEventId),
    link: webLink(event.htmlLink),
    meetLink: meetLinkOf(event),
    creator: creatorOf(event, context),
    organizer: event.organizer?.displayName ?? event.organizer?.email ?? '',
    organizerEmail: event.organizer?.email ?? null,
    guests: attendees.map(({ email, displayName, responseStatus, self, organizer }) => ({
      email, name: displayName, response: responseStatus, self: Boolean(self), organizer: Boolean(organizer),
    })),
    // Set only when someone else invited this person.
    myResponse: event.organizer?.self ? null : attendees.find((a) => a.self)?.responseStatus ?? null,
    canEdit: isEditable(event),
    // Not focus time, a working location, out of office or a birthday.
    isMeeting: (event.eventType ?? 'default') === 'default',
  };
}

function toGoogleTime({ allDay, start, end, timeZone }) {
  const side = (value) => (allDay ? { date: value } : { dateTime: value, timeZone });
  return { start: side(start), end: side(end) };
}
/** For an existing event: null clears the other kind of time when it switches between all-day and timed. */
function toNewGoogleTime(time) {
  const unused = time.allDay ? { dateTime: null, timeZone: null } : { date: null };
  const { start, end } = toGoogleTime(time);
  return { start: { ...unused, ...start }, end: { ...unused, ...end } };
}
const newMeet = () => ({
  createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } },
});

function friendly(err) {
  if (!(err instanceof GoogleError)) return err;
  // Not 401: that would sign the person out of this app.
  if (err.status === 401 || err.code === 'invalid_grant') {
    return conflict('Your Google connection has expired. Sign in again under Connections.');
  }
  if (err.status === 404 || err.status === 410) return notFound('This event is no longer in your Google Calendar.');
  return new AppError(502, err.message);
}

/**
 * The events in a person's connected Google account. They are read live from Google and never stored;
 * only people who connected the same account see them.
 */
export function createEventService({ calendar, users, google, calendarService }) {
  /** Runs `work(call, view, connection)`: `call` makes a Google request as this person, `view` prepares events for them. */
  async function withGoogle(actor, work) {
    const connection = google.isConfigured && await calendarService.activeConnection(actor.id);
    if (!connection) throw badRequest('Connect your Google Calendar first.');
    const [accounts, everyone] = await Promise.all([calendar.googleAccounts(), users.list({ activeOnly: false })]);
    const context = { actor, connection, accounts, people: new Map(everyone.map((p) => [p.id, p])) };
    try {
      return await work((request) => calendarService.as(connection, request), (event) => toView(event, context), connection);
    } catch (err) {
      throw friendly(err);
    }
  }

  async function loadEditable(call, id) {
    const event = await call((token) => google.getEvent(token, id));
    if (!isEditable(event)) throw forbidden('Only the organizer can change this event.');
    return event;
  }

  const service = {
    /** Events between two times, without those that belong to tasks: the calendar shows the tasks themselves. */
    async list(actor, { from, to }) {
      if (!google.isConfigured || !(await calendarService.activeConnection(actor.id))) {
        return { connected: false, events: [], tasksChanged: false };
      }
      return withGoogle(actor, async (call, view, connection) => {
        const tasksChanged = await calendarService.pull(connection) > 0;
        const items = await call((token) => google.listEvents(token, {
          timeMin: from.toISOString(), timeMax: to.toISOString(), orderBy: 'startTime',
        }));
        const ofTasks = await calendar.taskEventIds(items.map((e) => e.id));
        const events = items.filter((e) => e.status !== 'cancelled' && !ofTasks.has(e.id)).map(view);
        return { connected: true, events, tasksChanged };
      });
    },

    create: (actor, { title, description, location, time, guests = [], meet, repeat }) =>
      withGoogle(actor, async (call, view) => view(await call((token) => google.createEvent(token, {
        summary: title,
        description,
        location,
        ...toGoogleTime(time),
        attendees: guests.map((email) => ({ email })),
        extendedProperties: { shared: { [CREATOR_KEY]: String(actor.id) } },
        ...(repeat && { recurrence: [`RRULE:FREQ=${repeat.toUpperCase()}`] }),
        ...(meet && { conferenceData: newMeet() }),
      })))),

    /** Changes only what is given. For a repeating event, only this one occurrence. */
    update: (actor, id, { title, description, location, time, guests, meet }) =>
      withGoogle(actor, async (call, view) => {
        const event = await loadEditable(call, id);
        const changes = { summary: title, description, location, ...(time && toNewGoogleTime(time)) };
        if (guests) {
          // Google replaces the whole list, so keep the answers of guests who stay.
          const current = event.attendees ?? [];
          const isKept = (a) => a.self || a.organizer || a.resource || guests.some((g) => sameEmail(g, a.email));
          changes.attendees = [
            ...current.filter(isKept),
            ...guests.filter((g) => !current.some((a) => sameEmail(g, a.email))).map((email) => ({ email })),
          ];
        }
        if (meet === true && !meetLinkOf(event)) changes.conferenceData = newMeet();
        if (meet === false && meetLinkOf(event)) changes.conferenceData = null;
        return view(await call((token) => google.patchEvent(token, id, changes)));
      }),

    respond: (actor, id, response) => withGoogle(actor, async (call, view) => {
      const event = await call((token) => google.getEvent(token, id));
      if (!event.attendees?.some((a) => a.self)) throw badRequest('You are not a guest of this event.');
      const attendees = event.attendees.map((a) => (a.self ? { ...a, responseStatus: response } : a));
      return view(await call((token) => google.patchEvent(token, id, { attendees })));
    }),

    remove: (actor, id) => withGoogle(actor, async (call) => {
      await loadEditable(call, id);
      await call((token) => google.deleteEvent(token, id));
    }),

    /**
     * Meetings in the actor's own calendar that concern this person: all of them when both use the same Google account,
     * otherwise those the person made or is invited to. Nobody else's calendar is read. Null without a connected calendar.
     */
    async meetingsOf(actor, userId, range) {
      const { connected, events } = await service.list(actor, range);
      if (!connected) return null;
      const accounts = await calendar.googleAccounts();
      const accountOf = (id) => accounts.find((a) => a.userId === id)?.email;
      const theirs = accountOf(userId);
      const shared = userId === actor.id || (theirs && sameEmail(theirs, accountOf(actor.id)));
      return events.filter((e) => e.isMeeting && e.myResponse !== 'declined'
        && (shared || (theirs && (sameEmail(e.organizerEmail, theirs) || e.guests.some((g) => sameEmail(g.email, theirs))))));
    },
  };
  return service;
}
