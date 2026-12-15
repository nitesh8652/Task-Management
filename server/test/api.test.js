// Needs an empty MySQL database: set TEST_DB_HOST/PORT/USER/PASSWORD/NAME.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';

const { env } = process;
if (!env.TEST_DB_NAME) throw new Error('Set TEST_DB_NAME (its tables are dropped!) and the other TEST_DB_* variables.');

// ---- fake Google: one calendar per account. The OAuth code is the account's email,
// and the tokens contain it, so every call lands in the right calendar.
const calendars = new Map();
const eventsOf = (email) => {
  if (!calendars.has(email)) calendars.set(email, new Map());
  return calendars.get(email);
};
const googleCalls = [];
const down = new Set(); // accounts whose calendar is failing
async function fakeGoogle(url, { method = 'GET', body, headers } = {}) {
  const { hostname, pathname, searchParams } = new URL(url);
  const reply = (status, json) => new Response(json ? JSON.stringify(json) : null, { status });
  if (hostname === 'oauth2.googleapis.com') {
    const email = body.get('code') ?? body.get('refresh_token').slice(3);
    return reply(200, {
      access_token: `at:${email}`, refresh_token: `rt:${email}`, expires_in: 3600,
      scope: 'openid email https://www.googleapis.com/auth/calendar.events',
    });
  }
  const email = headers.Authorization.slice('Bearer at:'.length);
  if (hostname === 'openidconnect.googleapis.com') return reply(200, { email });
  if (down.has(email)) return reply(503, { error: { message: 'down' } });
  assert.equal(searchParams.get('sendUpdates'), 'all');
  const events = eventsOf(email);
  const id = pathname.split('/events/')[1];
  googleCalls.push(`${method} ${email}`);
  if (method === 'POST') {
    const event = JSON.parse(body);
    assert.match(event.id, /^[a-v0-9]{5,1024}$/);
    events.set(event.id, event);
    return reply(200, event);
  }
  if (!events.has(id)) return reply(404, { error: { message: 'Not Found' } });
  if (method === 'DELETE') { events.delete(id); return reply(204); }
  events.set(id, { ...events.get(id), ...JSON.parse(body) });
  return reply(200, events.get(id));
}

let server; let base; let ctx;
before(async () => {
  ctx = createApp({
    appUrl: 'http://app.test', secureCookies: false, secret: 'x'.repeat(40),
    db: {
      host: env.TEST_DB_HOST ?? '127.0.0.1', port: Number(env.TEST_DB_PORT ?? 3306),
      user: env.TEST_DB_USER, password: env.TEST_DB_PASSWORD, database: env.TEST_DB_NAME,
    },
    google: { clientId: 'id', clientSecret: 'secret', redirectUri: 'http://api.test/cb' },
  }, { fetch: fakeGoogle });
  for (const t of ['tm_calendar_sync', 'tm_google_connections', 'tm_personal_notes', 'tm_task_notes', 'tm_tasks', 'tm_users']) {
    await ctx.db.query(`DROP TABLE IF EXISTS ${t}`);
  }
  await ctx.db.migrate();
  await ctx.db.migrate(); // must be repeatable
  server = ctx.app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  server.close();
  await ctx.calendarService.sync();
  await ctx.db.close();
});

function client() {
  const jar = new Map();
  return async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      redirect: 'manual',
      headers: {
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [, k, v] = c.match(/^([^=]+)=([^;]*)/);
      jar.set(k, v);
    }
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { /* empty or redirect */ }
    return { status: res.status, body: json, location: res.headers.get('location') };
  };
}

const admin = client(); const asha = client(); const ben = client(); const anon = client();
const ids = {};
const due = '2027-01-10T12:00:00.000Z';
const password = 'password-1';

test('first admin setup works exactly once', async () => {
  assert.equal((await anon('GET', '/auth/status')).body.needsSetup, true);
  const res = await admin('POST', '/auth/setup', { name: 'Boss', email: 'Boss@Gmail.com', password });
  assert.equal(res.status, 201);
  assert.equal(res.body.user.role, 'admin');
  assert.equal(res.body.user.email, 'boss@gmail.com');
  assert.equal(res.body.user.passwordHash, undefined);
  assert.equal((await anon('POST', '/auth/setup', { name: 'X', email: 'x@x.com', password })).status, 403);
});

test('only admins add people, and login is required', async () => {
  assert.equal((await anon('GET', '/tasks')).status, 401);
  for (const [key, name] of [['asha', 'Asha'], ['ben', 'Ben']]) {
    const res = await admin('POST', '/users', { name, email: `${key}@gmail.com`, password });
    assert.equal(res.status, 201);
    ids[key] = res.body.id;
  }
  assert.equal((await admin('POST', '/users', { name: 'Dup', email: 'asha@gmail.com', password })).status, 409);
  assert.equal((await anon('POST', '/auth/login', { email: 'asha@gmail.com', password: 'wrong' })).status, 401);
  assert.equal((await asha('POST', '/auth/login', { email: 'asha@gmail.com', password })).status, 200);
  assert.equal((await ben('POST', '/auth/login', { email: 'ben@gmail.com', password })).status, 200);
  assert.equal((await asha('POST', '/users', { name: 'N', email: 'n@n.com', password })).status, 403);
  assert.equal((await asha('GET', '/google/status')).body.connected, false);
});

test('any employee gives a task; it shows who gave it and when', async () => {
  const res = await asha('POST', '/tasks', { title: 'Write 100% report', description: 'Q4', dueAt: due, assignedTo: ids.ben });
  assert.equal(res.status, 201);
  ids.task = res.body.id;
  assert.equal(res.body.creator.name, 'Asha');
  assert.ok(Math.abs(Date.now() - new Date(res.body.assignedAt)) < 10_000, 'time is stored as UTC');
  assert.equal(res.body.dueAt, due);
  assert.equal((await ben('GET', '/tasks?scope=mine')).body.items.length, 1);
  assert.equal((await asha('GET', '/tasks?scope=mine')).body.items.length, 0);
  assert.equal((await asha('GET', '/tasks?scope=given')).body.items.length, 1);
  assert.equal((await admin('GET', '/tasks?search=100%25')).body.items.length, 1);
  assert.equal((await admin('GET', '/tasks?search=1%25r')).body.items.length, 0, '% is matched literally');
  assert.equal((await asha('POST', '/tasks', { title: '', dueAt: due, assignedTo: ids.ben })).status, 400);
  assert.equal((await asha('POST', '/tasks', { title: 'x', dueAt: due, assignedTo: 9999 })).status, 400);
});

test('the calendar lists tasks by due date', async () => {
  const get = (person, query) => person('GET', `/tasks/calendar?${query}`);
  const january = 'from=2027-01-01T00:00:00.000Z&to=2027-02-01T00:00:00.000Z';
  assert.deepEqual((await get(ben, `${january}&scope=mine`)).body.map((t) => t.id), [ids.task]);
  assert.equal((await get(asha, `${january}&scope=mine`)).body.length, 0);
  assert.equal((await get(asha, `${january}&scope=given`)).body[0].permissions.manage, true);
  assert.equal((await get(ben, `from=${due}&to=2027-01-11T00:00:00.000Z`)).body.length, 1, 'the start counts');
  assert.equal((await get(ben, `from=2027-01-01T00:00:00.000Z&to=${due}`)).body.length, 0, 'the end does not');
  assert.equal((await get(ben, 'from=2027-01-01T00:00:00.000Z&to=2028-01-01T00:00:00.000Z')).status, 400);
  assert.equal((await get(anon, january)).status, 401);
});

test('only the receiver changes status', async () => {
  const path = `/tasks/${ids.task}/status`;
  assert.equal((await asha('PATCH', path, { status: 'completed' })).status, 403);
  assert.equal((await ben('PATCH', path, { status: 'on_progress' })).body.status, 'on_progress');
  const done = await ben('PATCH', path, { status: 'completed' });
  assert.ok(done.body.completedAt);
  assert.equal((await ben('GET', '/tasks?scope=mine&status=completed')).body.counts.completed, 1);
  assert.equal((await ben('PATCH', path, { status: 'on_progress' })).body.completedAt, null);
});

test("the receiver's note reaches the person who gave the task", async () => {
  assert.equal((await asha('POST', `/tasks/${ids.task}/notes`, { body: 'hi' })).status, 403);
  assert.equal((await ben('POST', `/tasks/${ids.task}/notes`, { body: 'Need the numbers' })).status, 201);
  assert.equal((await asha('GET', '/inbox/unread')).body.unread, 1);
  const [note] = (await asha('GET', '/inbox')).body;
  assert.equal(note.body, 'Need the numbers');
  assert.equal(note.sender.name, 'Ben');
  assert.equal((await ben('GET', '/inbox')).body.length, 0);
  await asha('POST', '/inbox/read', { upToId: note.id });
  assert.equal((await asha('GET', '/inbox/unread')).body.unread, 0);
});

test('personal notes are private', async () => {
  const { body: note } = await asha('POST', '/notes', { title: 'Remember', body: 'milk' });
  assert.equal((await ben('GET', '/notes')).body.length, 0);
  assert.equal((await admin('GET', '/notes')).body.length, 0);
  assert.equal((await ben('PUT', `/notes/${note.id}`, { title: 'x' })).status, 404);
  assert.equal((await ben('DELETE', `/notes/${note.id}`)).status, 404);
  assert.equal((await asha('PUT', `/notes/${note.id}`, { title: 'Remember', body: 'eggs' })).body.body, 'eggs');
  assert.equal((await asha('DELETE', `/notes/${note.id}`)).status, 204);
});

async function connectGoogle(person, email) {
  const { location } = await person('GET', '/google/connect');
  const state = new URL(location).searchParams.get('state');
  const res = await person('GET', `/google/callback?state=${state}&code=${email}`);
  assert.equal(res.location, 'http://app.test/calendar?connected=1');
  await ctx.calendarService.sync();
}
const summaries = (email) => [...eventsOf(email).values()].map((e) => e.summary);
const only = (email) => {
  assert.equal(eventsOf(email).size, 1);
  return [...eventsOf(email).values()][0];
};

test('each person connects their own Google account', async () => {
  assert.equal((await anon('GET', '/google/status')).status, 401);
  assert.match((await ben('GET', '/google/callback?state=forged&code=c')).location, /error=/);

  // Asha gave the task but has not connected: it goes to Ben's own calendar.
  await connectGoogle(ben, 'ben.cal@gmail.com');
  assert.equal(only('ben.cal@gmail.com').summary, '[On progress] Write 100% report');
  assert.equal(only('ben.cal@gmail.com').end.dateTime, due);
  assert.deepEqual(only('ben.cal@gmail.com').attendees, []);
  assert.equal((await ben('GET', '/google/status')).body.email, 'ben.cal@gmail.com');
  assert.equal((await asha('GET', '/google/status')).body.connected, false, 'connections are private');
  const [row] = await ctx.db.query('SELECT refresh_token AS token FROM tm_google_connections');
  assert.ok(!row.token.includes('rt:'), 'token is encrypted');

  // Once Asha connects, the event moves to her calendar and invites Ben's connected account.
  await connectGoogle(asha, 'asha.cal@gmail.com');
  assert.equal(eventsOf('ben.cal@gmail.com').size, 0);
  assert.deepEqual(only('asha.cal@gmail.com').attendees, [{ email: 'ben.cal@gmail.com' }]);
});

test('a sign-in started by one person cannot finish for another', async () => {
  const shared = client();
  await shared('POST', '/auth/login', { email: 'asha@gmail.com', password });
  const state = new URL((await shared('GET', '/google/connect')).location).searchParams.get('state');
  await shared('POST', '/auth/login', { email: 'ben@gmail.com', password });
  assert.match((await shared('GET', `/google/callback?state=${state}&code=asha.cal@gmail.com`)).location, /error=/);
  assert.equal((await ben('GET', '/google/status')).body.email, 'ben.cal@gmail.com');
});

test('calendar events follow edits, hand-overs, outages and deletes', async () => {
  const boss = (await admin('GET', '/auth/me')).body.user.id;
  const edit = { title: 'New title', description: '', dueAt: due, assignedTo: boss };
  assert.equal((await ben('PUT', `/tasks/${ids.task}`, edit)).status, 403);
  assert.equal((await asha('PUT', `/tasks/${ids.task}`, edit)).body.status, 'pending');
  await ctx.calendarService.sync();
  assert.equal(only('asha.cal@gmail.com').summary, 'New title');
  assert.deepEqual(only('asha.cal@gmail.com').attendees, [{ email: 'boss@gmail.com' }], 'not connected: login email');

  // Asha's calendar is down: her change waits, Ben's still goes through.
  down.add('asha.cal@gmail.com');
  assert.equal((await admin('PATCH', `/tasks/${ids.task}/status`, { status: 'completed' })).status, 200);
  const own = await ben('POST', '/tasks', { title: 'Own task', description: '', dueAt: due, assignedTo: ids.ben });
  await ctx.calendarService.sync();
  assert.deepEqual(summaries('ben.cal@gmail.com'), ['Own task']);
  const waiting = (await asha('GET', '/google/status')).body;
  assert.equal(waiting.pending, 1);
  assert.match(waiting.lastError, /down/);
  const bens = (await ben('GET', '/google/status')).body;
  assert.equal(bens.pending, 0);
  assert.equal(bens.lastError, null);
  down.clear();
  await ctx.db.query('UPDATE tm_calendar_sync SET next_attempt_at = CURRENT_TIMESTAMP');
  await ctx.calendarService.sync();
  assert.equal(only('asha.cal@gmail.com').summary, '[Completed] New title');
  assert.equal(googleCalls.filter((c) => c === 'POST asha.cal@gmail.com').length, 1, 'never duplicated');

  assert.equal((await ben('DELETE', `/tasks/${ids.task}`)).status, 403);
  assert.equal((await asha('DELETE', `/tasks/${ids.task}`)).status, 204);
  await ctx.calendarService.sync();
  assert.equal(eventsOf('asha.cal@gmail.com').size, 0);
  assert.equal((await asha('GET', '/google/status')).body.pending, 0);

  // Disconnecting affects only Ben. Reconnecting finds the same event again.
  assert.equal((await ben('POST', '/google/disconnect')).status, 204);
  assert.equal((await ben('GET', '/google/status')).body.connected, false);
  assert.equal((await asha('GET', '/google/status')).body.connected, true);
  await connectGoogle(ben, 'ben.cal@gmail.com');
  assert.deepEqual(summaries('ben.cal@gmail.com'), ['Own task']);
  await ben('DELETE', `/tasks/${own.body.id}`);
  await ctx.calendarService.sync();
  assert.equal(eventsOf('ben.cal@gmail.com').size, 0);
  assert.equal((await ctx.db.query('SELECT * FROM tm_calendar_sync')).length, 0);
});

test('password changes and deactivation end sessions; admins keep access', async () => {
  const other = client();
  await other('POST', '/auth/login', { email: 'ben@gmail.com', password });
  assert.equal((await ben('POST', '/auth/password', { currentPassword: 'nope', newPassword: 'password-2' })).status, 400);
  assert.equal((await ben('POST', '/auth/password', { currentPassword: password, newPassword: 'password-2' })).status, 200);
  assert.equal((await ben('GET', '/auth/me')).status, 200);
  assert.equal((await other('GET', '/auth/me')).status, 401);
  assert.equal((await admin('PATCH', `/users/${ids.ben}`, { active: false })).body.active, false);
  assert.equal((await ben('GET', '/auth/me')).status, 401);
  assert.equal((await asha('GET', '/users')).body.some((u) => u.id === ids.ben), false);
  const boss = (await admin('GET', '/auth/me')).body.user.id;
  assert.equal((await admin('PATCH', `/users/${boss}`, { role: 'employee' })).status, 400);
});
