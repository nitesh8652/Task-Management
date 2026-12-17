const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';

/** Talks to Google's Calendar REST API. */
export function createGoogleCalendarClient(auth) {
  const { request } = auth;

  const events = (accessToken, method, path, body, query) => request(`${EVENTS_URL}${path}?${new URLSearchParams(query)}`, {
    method,
    headers: { Authorization: `Bearer ${accessToken}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  // sendUpdates=all makes Google email the attendees about every change.
  const NOTIFY = { sendUpdates: 'all' };
  const NOTIFY_WITH_MEET = { ...NOTIFY, conferenceDataVersion: 1 }; // without this Google ignores conferenceData
  const pathOf = (eventId) => `/${encodeURIComponent(eventId)}`;

  return {
    isConfigured: auth.isConfigured,
    authorizationUrl: (state) => auth.authorizationUrl(state, SCOPE),
    exchangeCode: auth.exchangeCode,
    refreshAccessToken: auth.refreshAccessToken,

    /** Safe to repeat: the event id is ours, so a retry never creates a duplicate. */
    async upsertEvent(accessToken, eventId, event) {
      try {
        await events(accessToken, 'PATCH', pathOf(eventId), event, NOTIFY);
      } catch (err) {
        if (err.status !== 404) throw err;
        await events(accessToken, 'POST', '', { id: eventId, ...event }, NOTIFY);
      }
    },

    /** Every event that matches, from all result pages. Repeating events come back one by one. */
    async listEvents(accessToken, query) {
      const items = [];
      let pageToken;
      do {
        const page = await events(accessToken, 'GET', '', undefined,
          { singleEvents: true, maxResults: 250, ...query, ...(pageToken && { pageToken }) });
        items.push(...(page.items ?? []));
        pageToken = page.nextPageToken;
      } while (pageToken);
      return items;
    },
    getEvent: (accessToken, eventId) => events(accessToken, 'GET', pathOf(eventId)),
    createEvent: (accessToken, event) => events(accessToken, 'POST', '', event, NOTIFY_WITH_MEET),
    patchEvent: (accessToken, eventId, changes) =>
      events(accessToken, 'PATCH', pathOf(eventId), changes, NOTIFY_WITH_MEET),

    async deleteEvent(accessToken, eventId) {
      try {
        await events(accessToken, 'DELETE', pathOf(eventId), undefined, NOTIFY);
      } catch (err) {
        if (err.status !== 404 && err.status !== 410) throw err; // already gone
      }
    },
  };
}
