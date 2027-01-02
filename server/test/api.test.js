// Needs an empty MySQL database: set TEST_DB_HOST/PORT/USER/PASSWORD/NAME.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { choresIn, createDirectory, createGmailService, createNameFinder, missedIn } from '../src/business/gmailService.js';
import { GoogleError } from '../src/data/googleAuthClient.js';
import { createGmailClient } from '../src/data/gmailClient.js';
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
const expired = new Set(); // accounts whose sign-in Google no longer accepts
async function fakeGoogle(url, { method = 'GET', body, headers, signal } = {}) {
  const { hostname, pathname, searchParams } = new URL(url);
  const reply = (status, json) => new Response(json ? JSON.stringify(json) : null, { status });
  if (hostname === 'crm.test') return fakeCrm(JSON.parse(body));
  if (hostname === 'whatsapp.test') return fakeWhatsapp(JSON.parse(body));
  if (hostname === 'ollama.test') return fakeLocalAi(JSON.parse(body), reply);
  if (hostname === 'exp.host') return fakeExpo(JSON.parse(body), reply);
  if (hostname === 'api.openai.com') return fakeAi(JSON.parse(body), headers, reply, signal);
  if (hostname === 'oauth2.googleapis.com') {
    const email = body.get('code') ?? body.get('refresh_token').slice(3);
    if (expired.has(email)) return reply(400, { error: 'invalid_grant' });
    return reply(200, {
      access_token: `at:${email}`, refresh_token: `rt:${email}`, expires_in: 3600,
      scope: 'openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/gmail.readonly',
    });
  }
  const email = headers.Authorization.slice('Bearer at:'.length);
  if (hostname === 'openidconnect.googleapis.com') return reply(200, { email });
  if (hostname === 'gmail.googleapis.com') {
    assert.equal(method, 'GET', 'mail is only read');
    const threadId = pathname.split('/threads/')[1];
    if (threadId) mailReads.push(threadId);
    const [, wroteTo] = /^in:sent to:"(.+)"$/.exec(searchParams.get('q') ?? '') ?? [];
    if (wroteTo) return reply(200, wroteTo === 'old@friend.in' ? { threads: [{ id: 'long-ago' }] } : {});
    if (!threadId) assert.match(searchParams.get('q'), /newer_than:14d/);
    if (threadId) return reply(200, { id: threadId, messages: mail[threadId] });
    return reply(200, { threads: Object.keys(mail).map((id) => ({ id, historyId: String(mail[id].length) })) });
  }
  if (down.has(email)) return reply(503, { error: { message: 'down' } });
  if (method !== 'GET') assert.equal(searchParams.get('sendUpdates'), 'all');
  const events = eventsOf(email);
  const id = pathname.split('/events/')[1];
  googleCalls.push(`${method} ${email}`);
  const save = ({ conferenceData, ...event }) => {
    if (conferenceData !== undefined) {
      assert.equal(searchParams.get('conferenceDataVersion'), '1');
      event.hangoutLink = conferenceData ? 'https://meet.google.com/abc-defg-hij' : undefined;
    }
    events.set(event.id, { creator: { email, self: true }, organizer: { email, self: true }, ...event, updated: new Date().toISOString() });
    return reply(200, events.get(event.id));
  };
  if (method === 'POST') {
    const event = { id: `made${events.size}`, ...JSON.parse(body) };
    assert.match(event.id, /^[a-v0-9]{5,1024}$/);
    return save(event);
  }
  if (method === 'GET' && !id) {
    const { updatedMin, timeMin, timeMax, pageToken = 0 } = Object.fromEntries(searchParams);
    const found = [...events.values()].filter((e) => (!updatedMin || e.updated >= updatedMin)
      && (!timeMin || (new Date(e.end.dateTime ?? e.end.date) > new Date(timeMin)
        && new Date(e.start.dateTime ?? e.start.date) < new Date(timeMax))));
    const next = Number(pageToken) + 1; // one event per page, so paging is always tested
    return reply(200, { items: found.slice(next - 1, next), nextPageToken: next < found.length ? String(next) : undefined });
  }
  if (!events.has(id)) return reply(404, { error: { message: 'Not Found' } });
  if (method === 'GET') return reply(200, events.get(id));
  if (method === 'DELETE') { events.delete(id); return reply(204); }
  return save({ ...events.get(id), ...JSON.parse(body) });
}

// ---- fake CRM (MCP over HTTP), Gmail and OpenAI
const crmProposal = (id, daysLate, more) => ({
  id, company: 'Alpha Finance', lender: 'Big Bank', owner: 'Diya Shah', status: 'Work in Progress',
  pendingWith: 'Lender', comment: 'shared', due: '2026-12-01', daysLate: String(daysLate), updatedOn: '2026-11-28', ...more,
});
let crmDown = false;
let crmReads = 0;
async function fakeCrm({ method, params }) {
  if (crmDown) return new Response('', { status: 502 });
  assert.equal(method, 'tools/call');
  crmReads += 1;
  const { sql } = params.arguments;
  assert.match(sql.trim(), /^SELECT/);
  const after = Number(/(?:St_id|id) > (\d+)/.exec(sql)?.[1] ?? 0);
  let rows = [];
  if (sql.includes('FROM status_updates')) {
    // 501 rows, so there is a second page
    rows = [crmProposal(1, 5), ...Array.from({ length: 500 }, (_, i) => crmProposal(i + 2, -3, { status: 'On Hold' }))]
      .filter((r) => r.id > after).slice(0, 500);
  } else if (sql.includes('FROM callingcalenders')) {
    rows = [[1, 9], [2, 14], [3, 15], [4, 508]]
      .map(([id, daysLate]) => ({ id, company: 'Big Bank', owner: 'diya', daysLate: String(daysLate), due: '2026-11-01' }));
  }
  else if (sql.includes('FROM borrowercontactdetailes')) rows = [{ id: 1, emails: 'cfo@alpha.in; ops@alpha.in', company: 'Alpha Finance' }];
  else if (sql.includes('FROM borrowers b')) rows = [{ id: 7, name: 'Alpha Finance', owner: 'Cara Crm' }, { id: 8, name: 'Beta', owner: 'Diya Shah' }];
  else if (sql.includes('FROM lenders l')) rows = [{ id: 9, name: 'Big Bank', owner: 'Diya Shah' }];
  else if (sql.includes('FROM teammembers')) rows = [{ name: 'Diya Shah', email: 'diya@ours.com' }, { name: 'Cara Crm', email: 'Cara@ours.com' }];
  const text = JSON.stringify({ row_count: rows.length, rows });
  return new Response(`event: message\ndata: ${JSON.stringify({ result: { content: [{ type: 'text', text }] } })}\n\n`);
}
const hoursAgo = (hours) => String(Date.now() - hours * 3_600_000);
const message = (hours, from, to, { labels = ['INBOX'], ...headers } = {}) => ({
  labelIds: labels, internalDate: hoursAgo(hours), snippet: 'Hello',
  payload: { headers: Object.entries({ From: from, To: to, Subject: 'Loan', ...headers }).map(([name, value]) => ({ name, value })) },
});
const ME = 'ben.mail@gmail.com';
const sent = { labels: ['SENT'] };
const mail = {
  reply: [message(50, '"Rao, CFO" <cfo@alpha.in>', ME, { labels: ['INBOX', 'UNREAD'] })],
  recent: [message(2, 'x@y.in', ME)],
  followup: [message(200, 'new@alpha.in', ME), message(100, ME, 'Team <diya@ours.com>, New Person <new@alpha.in>', sent)],
  outOfOffice: [message(100, ME, 'away@z.in', sent), message(99, 'away@z.in', ME, { 'Auto-Submitted': 'auto-replied' })],
  colleagueAnswered: [message(60, 'a@b.in', ME), message(40, 'sapna@ours.com', 'a@b.in')],
  newsletter: [message(60, 'hello@shop.com', ME, { 'List-Unsubscribe': '<https://shop.com>' })],
  robot: [message(60, 'no-reply@bank.com', ME)],
  otp: [message(60, 'care@lender.in', ME, { Subject: 'Your OTP for login' })],
  gemini: [message(60, 'Gemini <hello@google.com>', ME)],
  naukri: [message(60, 'Naukri <info@naukri.com>', ME)],
  alert: [message(60, 'care@shop.in', ME, { labels: ['INBOX', 'CATEGORY_UPDATES'] })],
  contactInUpdates: [message(60, 'ops@alpha.in', ME, { labels: ['INBOX', 'CATEGORY_UPDATES'] })],
  answeredUs: [message(90, ME, 'p@q.in', sent), message(60, 'p@q.in', ME, { labels: ['INBOX', 'CATEGORY_UPDATES'] })],
  internal: [message(90, ME, 'diya@ours.com', sent)],
  stranger: [message(60, 'cold@sales.in', ME)],
  wroteLongAgo: [message(60, 'old@friend.in', ME)],
  onlyCopied: [message(60, 'cfo@alpha.in', 'someone@else.in', { Cc: ME })],
  mailingList: [message(60, 'cfo@alpha.in', ME, { 'List-Id': '<news.alpha.in>' })],
};
const says = (text, mailed) => ({ ...mailed, snippet: text });
mail.refused = [says('We are not interested.', message(60, 'cfo@alpha.in', ME))];
mail.refusedAndThanked = [says('We will pass on this opportunity.', message(200, 'cfo@alpha.in', ME)), message(100, ME, 'cfo@alpha.in', sent)];
const mailReads = [];
const whatsappQuestions = [];
const indiaTime = (hours) => new Date(Date.now() + 5.5 * 3_600_000 - hours * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
let whatsappDown = false;
function fakeWhatsapp({ params: { name } }) {
  if (whatsappDown) return new Response('', { status: 502 });
  const text = name === 'list_chats' ? `Alpha - Bank  |  group  |  last: ${indiaTime(1)}  |  id: 1@g.us`
    : `Chat: Alpha - Bank (group), 1 messages\n[${indiaTime(1)}] 919876543210: Alpha has got the money`;
  return new Response(JSON.stringify({ result: { content: [{ type: 'text', text }] } }));
}
const pushes = [];
let pushDown = false;
function fakeExpo(messages, reply) {
  if (pushDown) return reply(503);
  pushes.push(...messages);
  return reply(200, { data: messages.map(({ to }) => (to.includes('gone')
    ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: 'x' })) });
}
const aiRequests = [];
const localRequests = [];
function fakeLocalAi(body, reply) {
  if (JSON.parse(body.messages[1].content).email) { // the search for refusals, in the background
    return reply(200, { choices: [{ finish_reason: 'stop', message: { content: '{"verdict":"open","quote":""}' } }] });
  }
  if (JSON.parse(body.messages[1].content).pending) { // the check on WhatsApp
    const { messages } = JSON.parse(body.messages[1].content);
    whatsappQuestions.push(messages);
    const content = JSON.stringify({ quote: messages.at(-1).text, reason: 'Said so', verdict: 'settled' });
    return reply(200, { choices: [{ finish_reason: 'stop', message: { content } }] });
  }
  localRequests.push(body);
  const { ref } = JSON.parse(body.messages[1].content).activeProposals.nearest[0];
  const content = JSON.stringify({ headline: 'Local answer.', insights: [], actions: [{ ref, reason: 'Late', nextStep: 'Call' }] });
  return reply(200, { choices: [{ finish_reason: 'stop', message: { content } }] });
}
let holdAi = null; // while set, the AI answers only after this promise
async function fakeAi(body, headers, reply, signal) {
  assert.equal(headers.Authorization, 'Bearer ai-key');
  aiRequests.push(body);
  if (holdAi) {
    await Promise.race([holdAi, new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); })]);
  }
  const input = JSON.parse(body.input);
  if (input.person) {
    const emails = [...input.emails.map(({ ref, subject }) => ({ ref, wants: `About ${subject}`, reply: 'Call' })), { ref: 'E99', wants: 'x', reply: 'x' }];
    const content = [{ type: 'output_text', text: JSON.stringify({ headline: 'Summary.', pending: `${input.person} open`, next: 'n', emails }) }];
    return reply(200, { status: 'completed', output: [{ content }] });
  }
  const { ref } = input.activeProposals.nearest[0];
  const answer = {
    headline: 'One deal is late.', insights: ['Diya has one.'],
    actions: [{ ref, reason: 'Late', nextStep: 'Call' }, { ref: 'R999', reason: 'Made up', nextStep: 'x' }],
  };
  return reply(200, { status: 'completed', output: [{ type: 'reasoning' }, { content: [{ type: 'output_text', text: JSON.stringify(answer) }] }] });
}

let server; let base; let ctx;
const config = {
    appUrl: 'http://app.test', secureCookies: false, secret: 'x'.repeat(40),
    db: {
      host: env.TEST_DB_HOST ?? '127.0.0.1', port: Number(env.TEST_DB_PORT ?? 3306),
      user: env.TEST_DB_USER, password: env.TEST_DB_PASSWORD, database: env.TEST_DB_NAME,
    },
    google: { clientId: 'id', clientSecret: 'secret', redirectUri: 'http://api.test/cb' },
    crm: { url: 'http://crm.test/key', database: env.TEST_DB_NAME },
    ai: { key: 'ai-key', model: 'test-model', local: { url: 'http://ollama.test/v1', key: 'ollama', model: 'x/qwen:1', contextTokens: 4096 } },
};
before(async () => {
  ctx = createApp(config, { fetch: fakeGoogle });
  for (const t of ['tm_push_devices', 'tm_chore_comments', 'tm_chore_completions', 'tm_gmail_connections', 'tm_calendar_sync', 'tm_google_connections', 'tm_personal_notes', 'tm_task_notes', 'tm_tasks', 'tm_users']) {
    await ctx.db.query(`DROP TABLE IF EXISTS ${t}`);
  }
  await ctx.db.query('DROP TABLE IF EXISTS teammembers'); // the CRM's table
  await ctx.db.query('CREATE TABLE teammembers (FirstName VARCHAR(45), LastName VARCHAR(45), Email_address VARCHAR(45), password VARCHAR(80))');
  await ctx.db.query("INSERT INTO teammembers VALUES ('Cara', 'Crm', ' Cara@ours.com', 'crm-pw')");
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

function client(address = () => base) {
  const jar = new Map();
  return async (method, path, body) => {
    const res = await fetch(address() + path, {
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

/** Waits until a summary is finished and returns it. */
async function written(call, path) {
  for (let i = 0; i < 200; i += 1) {
    const { body } = await call('GET', path);
    if (!body.job) return body.summary;
    await new Promise((resolve) => { setTimeout(resolve, 10); });
  }
  throw new Error('The summary was not finished.');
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
  assert.equal((await anon('POST', '/auth/login', { login: 'asha@gmail.com', password: 'wrong' })).status, 401);
  assert.equal((await asha('POST', '/auth/login', { login: 'asha@gmail.com', password })).status, 200);
  assert.equal((await ben('POST', '/auth/login', { login: 'ben@gmail.com', password })).status, 200);
  assert.equal((await asha('POST', '/users', { name: 'N', email: 'n@n.com', password })).status, 403);
  assert.equal((await asha('GET', '/google/connections')).body.calendar.connected, false);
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

test('each person has their own colour, the same one everywhere', async () => {
  // Adding "Dup" failed and used up an id; that must not change or repeat anyone's colour.
  const { body: late } = await admin('POST', '/users', { name: 'Late', email: 'late@gmail.com', password });
  assert.equal(late.colorIndex, 3);
  const team = (await admin('GET', '/users')).body;
  assert.equal(new Set(team.map((p) => p.colorIndex)).size, team.length);
  assert.equal((await ben('GET', '/auth/me')).body.user.colorIndex, 2);
  const [task] = (await ben('GET', '/tasks?scope=mine')).body.items;
  assert.deepEqual([task.creator.colorIndex, task.assignee.colorIndex], [1, 2]);
  // Deactivated people keep their place.
  await admin('PATCH', `/users/${late.id}`, { active: false });
  const { body: next } = await admin('POST', '/users', { name: 'Next', email: 'next@gmail.com', password });
  assert.equal(next.colorIndex, 4);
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
  const { location } = await person('GET', '/google/connect/calendar');
  const state = new URL(location).searchParams.get('state');
  const res = await person('GET', `/google/callback?state=${state}&code=${email}`);
  assert.equal(res.location, 'http://app.test/connections?connected=1');
  await ctx.calendarService.sync();
}
const summaries = (email) => [...eventsOf(email).values()].map((e) => e.summary);
const only = (email) => {
  assert.equal(eventsOf(email).size, 1);
  return [...eventsOf(email).values()][0];
};

test('each person connects their own Google account', async () => {
  assert.equal((await anon('GET', '/google/connections')).status, 401);
  assert.match((await ben('GET', '/google/callback?state=forged&code=c')).location, /error=/);

  // Asha gave the task but has not connected: it goes to Ben's own calendar.
  await connectGoogle(ben, 'ben.cal@gmail.com');
  assert.equal(only('ben.cal@gmail.com').summary, '[On progress] Write 100% report');
  assert.equal(only('ben.cal@gmail.com').end.dateTime, due);
  assert.deepEqual(only('ben.cal@gmail.com').attendees, []);
  assert.equal((await ben('GET', '/google/connections')).body.calendar.email, 'ben.cal@gmail.com');
  assert.equal((await asha('GET', '/google/connections')).body.calendar.connected, false, 'connections are private');
  const [row] = await ctx.db.query('SELECT refresh_token AS token FROM tm_google_connections');
  assert.ok(!row.token.includes('rt:'), 'token is encrypted');

  // Once Asha connects, the event moves to her calendar and invites Ben's connected account.
  await connectGoogle(asha, 'asha.cal@gmail.com');
  assert.equal(eventsOf('ben.cal@gmail.com').size, 0);
  assert.deepEqual(only('asha.cal@gmail.com').attendees, [{ email: 'ben.cal@gmail.com' }]);
});

test('a sign-in started by one person cannot finish for another', async () => {
  const shared = client();
  await shared('POST', '/auth/login', { login: 'asha@gmail.com', password });
  const state = new URL((await shared('GET', '/google/connect/calendar')).location).searchParams.get('state');
  await shared('POST', '/auth/login', { login: 'ben@gmail.com', password });
  assert.match((await shared('GET', `/google/callback?state=${state}&code=asha.cal@gmail.com`)).location, /error=/);
  assert.equal((await ben('GET', '/google/connections')).body.calendar.email, 'ben.cal@gmail.com');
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
  const waiting = (await asha('GET', '/google/connections')).body.calendar;
  assert.equal(waiting.pending, 1);
  assert.match(waiting.lastError, /down/);
  const bens = (await ben('GET', '/google/connections')).body.calendar;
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
  assert.equal((await asha('GET', '/google/connections')).body.calendar.pending, 0);

  // Disconnecting affects only Ben. Reconnecting finds the same event again.
  assert.equal((await ben('POST', '/google/disconnect/calendar')).status, 204);
  assert.equal((await ben('GET', '/google/connections')).body.calendar.connected, false);
  assert.equal((await asha('GET', '/google/connections')).body.calendar.connected, true);
  await connectGoogle(ben, 'ben.cal@gmail.com');
  assert.deepEqual(summaries('ben.cal@gmail.com'), ['Own task']);
  await ben('DELETE', `/tasks/${own.body.id}`);
  await ctx.calendarService.sync();
  assert.equal(eventsOf('ben.cal@gmail.com').size, 0);
  assert.equal((await ctx.db.query('SELECT * FROM tm_calendar_sync')).length, 0);
});

const january = 'from=2027-01-01T00:00:00.000Z&to=2027-02-01T00:00:00.000Z';
const googleEvents = async (person) => (await person('GET', `/google/events?${january}`)).body;
const lesson = { allDay: false, start: '2027-01-12T09:00:00.000Z', end: '2027-01-12T10:00:00.000Z', timeZone: 'Asia/Kolkata' };

test('events made in Google show for their owner only, next to tasks', async () => {
  const bens = eventsOf('ben.cal@gmail.com');
  const self = { organizer: { self: true } };
  bens.set('meeting', { id: 'meeting', summary: 'Dentist', ...self, start: { dateTime: lesson.start }, end: { dateTime: lesson.end } });
  bens.set('holiday', { id: 'holiday', summary: 'Trip', ...self, start: { date: '2027-01-20' }, end: { date: '2027-01-22' } });
  bens.set('later', { id: 'later', summary: 'Later', ...self, start: { date: '2027-03-01' }, end: { date: '2027-03-02' } });
  const given = await asha('POST', '/tasks', { title: 'Joint task', description: 'Keep me', dueAt: due, assignedTo: ids.ben });
  ids.joint = given.body.id;
  await ctx.calendarService.sync();
  const [taskEvent] = eventsOf('asha.cal@gmail.com').values();
  bens.set(taskEvent.id, { ...taskEvent, organizer: { email: 'asha.cal@gmail.com' } }); // the invited copy

  const { connected, events } = await googleEvents(ben);
  assert.equal(connected, true);
  assert.deepEqual(events.map((e) => e.title), ['Dentist', 'Trip'], 'without the task, which the calendar shows itself');
  assert.deepEqual([events[1].allDay, events[1].start, events[1].end], [true, '2027-01-20', '2027-01-22']);
  assert.deepEqual((await googleEvents(asha)).events, []);
  assert.deepEqual(await googleEvents(admin), { connected: false, events: [], tasksChanged: false });
  assert.equal((await anon('GET', `/google/events?${january}`)).status, 401);
  assert.equal((await admin('POST', '/google/events', { title: 'x', time: lesson })).status, 400);
  assert.equal((await ben('GET', `/tasks/calendar?${january}&scope=involved`)).body.length, 1);
  assert.equal((await asha('GET', `/tasks/calendar?${january}&scope=involved`)).body.length, 1);
  assert.equal((await admin('GET', `/tasks/calendar?${january}&scope=involved`)).body.length, 0);
});

test('events can have guests and a Meet link, and can be changed and deleted', async () => {
  const made = await asha('POST', '/google/events', {
    title: 'Planning', time: lesson, guests: ['Ben@gmail.com', 'ben@gmail.com', 'x@y.com'], meet: true, repeat: 'weekly',
  });
  assert.equal(made.status, 201);
  assert.equal(made.body.meetLink, 'https://meet.google.com/abc-defg-hij');
  assert.deepEqual(made.body.guests.map((g) => g.email), ['ben@gmail.com', 'x@y.com']);
  const stored = eventsOf('asha.cal@gmail.com').get(made.body.id);
  assert.deepEqual(stored.recurrence, ['RRULE:FREQ=WEEKLY']);
  assert.equal(stored.start.timeZone, 'Asia/Kolkata');

  stored.attendees[0].responseStatus = 'accepted';
  const path = `/google/events/${made.body.id}`;
  const edited = await asha('PATCH', path, {
    guests: ['ben@gmail.com', 'new@y.com'], time: { allDay: true, start: '2027-01-12', end: '2027-01-13' },
  });
  assert.deepEqual(edited.body.guests.map((g) => [g.email, g.response]),
    [['ben@gmail.com', 'accepted'], ['new@y.com', undefined]], 'answers are kept');
  assert.equal(edited.body.allDay, true);
  assert.equal(eventsOf('asha.cal@gmail.com').get(made.body.id).start.dateTime, null);
  assert.equal(edited.body.title, 'Planning');
  assert.ok(edited.body.meetLink);
  assert.equal((await asha('PATCH', path, { meet: false })).body.meetLink, null);

  assert.equal((await asha('POST', '/google/events', { title: 'x', time: { ...lesson, end: lesson.start } })).status, 400);
  assert.equal((await asha('POST', '/google/events', { title: 'x', time: { ...lesson, timeZone: 'Mars' } })).status, 400);
  assert.equal((await asha('POST', '/google/events', { title: 'x', time: lesson, guests: ['nope'] })).status, 400);
  assert.equal((await asha('DELETE', path)).status, 204);
  assert.equal((await asha('DELETE', path)).status, 404);
});

test('a guest can answer an invitation but not change the event', async () => {
  eventsOf('ben.cal@gmail.com').set('invite', {
    id: 'invite', summary: 'Party', organizer: { email: 'z@z.com' }, start: { dateTime: lesson.start }, end: { dateTime: lesson.end },
    attendees: [{ email: 'z@z.com', organizer: true, responseStatus: 'accepted' }, { email: 'ben.cal@gmail.com', self: true, responseStatus: 'needsAction' }],
  });
  const answer = await ben('POST', '/google/events/invite/response', { response: 'tentative' });
  assert.equal(answer.body.myResponse, 'tentative');
  assert.equal(answer.body.guests[0].response, 'accepted');
  assert.equal(answer.body.canEdit, false);
  assert.equal((await ben('PATCH', '/google/events/invite', { title: 'Mine' })).status, 403);
  assert.equal((await ben('DELETE', '/google/events/invite')).status, 403);
  down.add('ben.cal@gmail.com');
  assert.equal((await ben('GET', `/google/events?${january}`)).status, 502);
  down.clear();
});

test('a task follows edits that its giver makes in Google', async () => {
  const load = async () => (await asha('GET', `/tasks/calendar?${january}&scope=given`)).body.find((t) => t.id === ids.joint);
  const [event] = eventsOf('asha.cal@gmail.com').values();
  const editInGoogle = (changes) => Object.assign(event, changes, { updated: new Date().toISOString() });
  eventsOf('asha.cal@gmail.com').set(event.id, event);

  editInGoogle({ summary: 'Renamed', end: { dateTime: '2027-01-15T18:00:00+05:30' } });
  assert.equal((await googleEvents(asha)).tasksChanged, true);
  assert.equal((await load()).title, 'Renamed');
  assert.equal((await load()).dueAt, '2027-01-15T12:30:00.000Z');
  assert.equal((await load()).description, 'Keep me');
  assert.equal((await googleEvents(asha)).tasksChanged, false, 'nothing new');

  // The status in front of the title is ours, not part of the title.
  await ben('PATCH', `/tasks/${ids.joint}/status`, { status: 'on_progress' });
  await ctx.calendarService.sync();
  assert.equal((await googleEvents(asha)).tasksChanged, false);
  Object.assign(event, eventsOf('asha.cal@gmail.com').get(event.id));
  eventsOf('asha.cal@gmail.com').set(event.id, event);
  editInGoogle({ summary: '[On progress] Renamed again' });
  await ctx.calendarService.pullAll();
  assert.equal((await load()).title, 'Renamed again');

  // A change here that is still waiting to be sent wins over an older edit in Google.
  down.add('asha.cal@gmail.com');
  const edit = { title: 'From the app', description: '', dueAt: due, assignedTo: ids.ben };
  await asha('PUT', `/tasks/${ids.joint}`, edit);
  await ctx.calendarService.sync();
  down.clear();
  editInGoogle({ summary: 'Older' });
  await ctx.calendarService.pullAll();
  assert.equal((await load()).title, 'From the app');

  // The receiver's copy cannot change the task.
  Object.assign(eventsOf('ben.cal@gmail.com').get(event.id), { summary: 'By Ben', updated: new Date().toISOString() });
  await googleEvents(ben);
  assert.equal((await load()).title, 'From the app');
});

test('people who share a Google account see who created each event', async () => {
  const shared = 'office@gmail.com';
  await connectGoogle(asha, shared);
  const alone = await asha('POST', '/google/events', { title: 'By Asha', time: lesson });
  assert.deepEqual(alone.body.creator, { name: 'Asha', colorIndex: 1, isMe: true });
  eventsOf(shared).set('direct', {
    id: 'direct', summary: 'Made in Google', creator: { email: shared, self: true }, organizer: { self: true },
    start: { dateTime: lesson.start }, end: { dateTime: lesson.end },
  });
  eventsOf(shared).set('outside', {
    id: 'outside', summary: 'From outside', creator: { email: 'z@z.com' }, organizer: { email: 'z@z.com' },
    start: { dateTime: lesson.start }, end: { dateTime: lesson.end }, extendedProperties: { shared: { taskAppUserId: String(ids.ben) } },
  });
  const creators = async (person) => Object.fromEntries((await googleEvents(person)).events.map((e) => [e.title, e.creator]));
  assert.deepEqual((await creators(asha))['Made in Google'], { name: 'Asha', colorIndex: 1, isMe: true }, 'only Asha uses this account');

  await connectGoogle(ben, shared);
  await ben('POST', '/google/events', { title: 'By Ben', time: lesson });
  assert.deepEqual(await creators(asha), {
    'By Asha': { name: 'Asha', colorIndex: 1, isMe: true },
    'By Ben': { name: 'Ben', colorIndex: 2, isMe: false },
    'Made in Google': { name: null, isMe: false },
    'From outside': { name: 'z@z.com', isMe: false },
  });
  assert.deepEqual((await creators(ben))['By Ben'], { name: 'Ben', colorIndex: 2, isMe: true });

  // A task between them is one event, without inviting their own account.
  const joint = [...eventsOf(shared).values()].filter((e) => e.summary.includes('From the app'));
  assert.equal(joint.length, 1);
  assert.deepEqual(joint[0].attendees, []);
});

test('only admins see the CRM follow-ups, with every page and one name per person', async () => {
  assert.equal((await anon('GET', '/followups/crm')).status, 401);
  assert.equal((await ben('GET', '/followups/crm')).status, 403);
  crmDown = true;
  assert.equal((await admin('GET', '/followups/crm')).status, 502);
  crmDown = false; // a failure is not remembered
  const { body } = await admin('GET', '/followups/crm');
  assert.equal(body.items.length, 505);
  assert.equal(body.items.filter((i) => i.kind === 'hold').length, 500);
  assert.equal(body.items.find((i) => i.kind === 'call').owner, 'Diya Shah');
  assert.equal(body.items.find((i) => i.kind === 'active').daysLate, 5);
});

test('Gmail shows missed replies and follow-ups to its owner only', async () => {
  assert.deepEqual((await ben('GET', '/followups/gmail')).body, { configured: true, connected: false });
  const { location } = await ben('GET', '/google/connect/gmail');
  const url = new URL(location);
  assert.match(url.searchParams.get('scope'), /gmail\.readonly$/);
  const done = await ben('GET', `/google/callback?state=${url.searchParams.get('state')}&code=${ME}`);
  assert.equal(done.location, 'http://app.test/connections?connected=1');

  const { body } = await ben('GET', '/followups/gmail');
  assert.equal(body.email, ME);
  assert.equal(body.checked, Object.keys(mail).length);
  const found = Object.fromEntries(body.items.map((i) => [i.id, i]));
  assert.deepEqual(Object.keys(found).sort(), ['followup', 'outOfOffice', 'reply', 'wroteLongAgo']);
  assert.deepEqual(found.reply.person, { name: 'Rao, CFO', email: 'cfo@alpha.in', company: 'Alpha Finance' });
  assert.equal(found.reply.type, 'reply');
  assert.equal(found.reply.days, 2);
  assert.equal(found.reply.unread, true);
  assert.equal(found.reply.link, 'https://mail.google.com/mail/?authuser=ben.mail%40gmail.com#all/reply');
  assert.equal(found.followup.type, 'follow_up');
  assert.deepEqual(found.followup.person, { name: 'New Person', email: 'new@alpha.in', company: 'Alpha Finance' });

  const reads = mailReads.length;
  await ben('GET', '/followups/gmail?fresh=1');
  assert.equal(mailReads.length, reads, 'no second scan within a minute');
  assert.equal((await asha('GET', '/followups/gmail')).body.connected, false);
  assert.equal((await ben('GET', '/google/connections')).body.calendar.email !== ME, true, 'the calendar account stays as it was');
  const [row] = await ctx.db.query('SELECT refresh_token AS token FROM tm_gmail_connections');
  assert.ok(!row.token.includes('rt:'), 'token is encrypted');
  assert.equal((await ben('POST', '/google/disconnect/gmail')).status, 204);
  assert.equal((await ben('GET', '/followups/gmail')).body.connected, false);
});

test('chores join tasks, CRM and mail; only admins see other people', async () => {
  assert.equal((await anon('GET', '/chores')).status, 401);
  const own = (await ben('GET', '/chores')).body;
  assert.deepEqual(own.people.map((p) => p.user?.name), ['Ben']);
  assert.equal(own.gmail.connected, false);
  const { body } = await admin('GET', '/chores');
  assert.equal(body.gmail.connected, false);
  assert.ok(body.people.every((p) => ['Diya Shah', 'Cara Crm'].includes(p.name) || p.key === 'none'), 'only the team in the CRM');
  const diya = body.people.find((p) => p.name === 'Diya Shah');
  assert.deepEqual(diya.crm.late.map((i) => i.daysLate), [5, 9, 14], 'more than 2 weeks late is left out');

  assert.ok(body.crm.loadedAt);
  const reads = crmReads;
  await admin('GET', '/chores');
  assert.equal(crmReads, reads, 'a recent copy is used');
  assert.equal((await admin('GET', '/chores?fresh=1')).status, 200);

  // The mailbox an admin connects also serves the others, but only with their own mail.
  const url = new URL((await admin('GET', '/google/connect/gmail')).location);
  await admin('GET', `/google/callback?state=${url.searchParams.get('state')}&code=${ME}`);
  mail.forBen = [message(5, 'a@b.in', ME, { Subject: 'For Ben' })];
  mail.forBen[0].snippet = 'Dear Ben, please call';
  const { body: bens } = await ben('GET', '/chores');
  assert.equal(bens.gmail.connected, true);
  assert.deepEqual(bens.people.map((p) => p.emails.missed.map((m) => m.subject)), [['For Ben']]);
  const everyone = (await admin('GET', '/chores')).body.people;
  assert.ok(everyone.find((p) => p.key === 'none').emails.missed.length >= 1);
  delete mail.forBen;
  await admin('POST', '/google/disconnect/gmail');
});

test('chores can be commented on and completed, by those who see them', async () => {
  const diya = async () => (await admin('GET', '/chores')).body.people.find((p) => p.name === 'Diya Shah');
  const [deal] = (await diya()).crm.late;
  const item = `/chores/items/${deal.ref}`;
  assert.equal(deal.ref, 'deal-1');
  assert.equal((await ben('POST', `${item}/comments`, { body: 'x' })).status, 404, 'not his');
  assert.equal((await ben('PUT', `${item}/completed`, { completed: true, due: deal.due })).status, 404);
  assert.equal((await admin('POST', `${item}/comments`, { body: ' ' })).status, 400);
  assert.equal((await admin('POST', `${item}/comments`, { body: 'Called them' })).status, 201);
  assert.equal((await admin('PUT', `${item}/completed`, { completed: true, due: '2020-01-01' })).status, 404, 'another follow-up');
  assert.equal((await admin('PUT', `${item}/completed`, { completed: true })).status, 400);
  assert.equal((await admin('PUT', `${item}/completed`, { completed: true, due: deal.due })).status, 204);
  let now = await diya();
  assert.deepEqual(now.crm.late.map((i) => i.daysLate), [9, 14]);
  assert.deepEqual(now.done.map((i) => [i.ref, i.company, i.due, i.comments[0].body]), [['deal-1', 'Alpha Finance', deal.due, 'Called them']]);
  assert.equal((await admin('PUT', `${item}/completed`, { completed: false, due: deal.due })).status, 204);
  now = await diya();
  assert.equal(now.crm.late.length, 3);
  assert.equal(now.done.length, 0);
  assert.equal(now.crm.late[0].comments[0].body, 'Called them');

  const own = async () => (await ben('GET', '/chores')).body.people[0];
  const { body: task } = await admin('POST', '/tasks', { title: 'Late one', dueAt: new Date(Date.now() - 3_600_000).toISOString(), assignedTo: (await own()).user.id });
  const isIt = (i) => i.id === task.id;
  assert.ok([...(await own()).tasks.late, ...(await own()).tasks.today].find(isIt).canComplete);
  assert.equal((await admin('PUT', `/chores/items/task-${task.id}/completed`, { completed: true })).status, 403, 'only the receiver');
  assert.equal((await ben('POST', `/chores/items/task-${task.id}/comments`, { body: 'Done soon' })).status, 201);
  assert.equal((await ben('PUT', `/chores/items/task-${task.id}/completed`, { completed: true })).status, 204);
  assert.equal((await own()).done.find(isIt).comments[0].author.name, 'Ben');
  assert.ok(!(await own()).tasks.late.some(isIt));
  assert.equal((await ben('PUT', `/chores/items/task-${task.id}/completed`, { completed: false })).status, 204);
  assert.ok((await own()).tasks.late.some(isIt));
  assert.equal((await admin('DELETE', `/tasks/${task.id}`)).status, 204);
});

test('the chores summary covers only people the reader may see, and lists each unanswered mail', async () => {
  const path = '/chores/summary';
  const write = async (call, query = '', body) => {
    assert.equal((await call('POST', path + query, body)).status, 202);
    return written(call, path + query);
  };
  assert.equal((await ben('GET', path)).body.summary, null);
  assert.equal((await write(ben, '?person=user-1')).pending, 'Ben open', 'always their own');
  assert.equal((await ben('GET', path)).body.summary.headline, 'Summary.');
  assert.equal((await ben('GET', path)).body.models.length, 2);
  assert.equal((await ben('POST', path, { model: 'nope' })).status, 400);
  assert.equal((await write(ben, '', { model: 'openai' })).model.id, 'openai', 'everyone may choose');
  assert.equal((await admin('POST', path)).status, 400, 'an admin chooses a person');

  const state = new URL((await admin('GET', '/google/connect/gmail')).location).searchParams.get('state');
  await admin('GET', `/google/callback?state=${state}&code=${ME}`);
  const { people } = (await admin('GET', '/chores')).body;
  const nobody = people.find((p) => p.key === 'none');
  const body = await write(admin, '?person=none');
  assert.ok(body.emails.length >= 2);
  assert.deepEqual(body.emails.map((m) => m.id), nobody.emails.missed.map((m) => m.id), 'none is missing or made up');
  assert.ok(body.emails.every((m) => m.link.startsWith('https://mail.google.com/') && m.wants === `About ${m.subject}`));
  assert.equal((await ben('GET', path)).body.summary.pending, 'Ben open', 'summaries are not shared');
  await admin('POST', '/google/disconnect/gmail');
  aiRequests.length = 0;
});

test('summaries are written one at a time; the others queue and can be stopped', async () => {
  const path = '/chores/summary';
  const jobOf = async (call) => (await call('GET', path)).body.job;
  const { body: old } = await ben('GET', path);
  const forDiya = `${path}?person=${(await admin('GET', '/chores')).body.people.find((p) => p.name === 'Diya Shah').key}`;
  let release;
  holdAi = new Promise((resolve) => { release = resolve; });
  aiRequests.length = 0;
  for (const [call, address] of [[ben, path], [asha, path], [admin, forDiya]]) assert.equal((await call('POST', address)).status, 202);
  assert.equal((await ben('POST', path)).status, 202, 'a second click changes nothing');
  assert.equal(aiRequests.length, 1, 'only one reaches the AI');
  assert.deepEqual([await jobOf(ben), await jobOf(asha), (await admin('GET', forDiya)).body.job], [{ ahead: null }, { ahead: 1 }, { ahead: 2 }]);

  assert.equal((await asha('DELETE', path)).status, 204); // leaves the queue
  assert.equal(await jobOf(asha), null);
  assert.deepEqual((await admin('GET', forDiya)).body.job, { ahead: 1 });
  await ben('DELETE', path); // stops the running one, so the next starts
  const stopped = (await ben('GET', path)).body;
  assert.deepEqual([stopped.job, stopped.failure, stopped.summary], [null, null, old.summary]);
  for (let i = 0; i < 100 && aiRequests.length < 2; i += 1) await new Promise((resolve) => { setTimeout(resolve, 10); });
  assert.deepEqual((await admin('GET', forDiya)).body.job, { ahead: null });
  release();
  holdAi = null;
  assert.equal((await written(admin, forDiya)).pending, 'Diya Shah open');
  assert.equal(aiRequests.length, 2, 'the one that left the queue was never sent');
  assert.equal((await asha('GET', path)).body.summary, null);
  aiRequests.length = 0;
});

test('what WhatsApp settles leaves the pending work, until someone puts it back', async (t) => {
  const second = createApp({ ...config, whatsapp: { url: 'http://whatsapp.test/key' } }, { fetch: fakeGoogle });
  const listening = second.app.listen(0);
  t.after(async () => { listening.close(); await second.calendarService.sync(); await second.db.close(); });
  const address = () => `http://127.0.0.1:${listening.address().port}/api`;
  const [boss, worker] = [client(address), client(address)];
  await boss('POST', '/auth/login', { login: (await admin('GET', '/auth/me')).body.user.email, password });
  await worker('POST', '/auth/login', { login: (await ben('GET', '/auth/me')).body.user.email, password });
  const diya = async () => (await boss('GET', '/chores')).body.people.find((p) => p.name === 'Diya Shah');
  const before = await diya();
  assert.deepEqual([before.crm.late.length, before.settled], [3, []]);
  const path = `/chores/summary?person=${before.key}`;
  const write = async () => {
    assert.equal((await boss('POST', path, { model: 'openai' })).status, 202);
    return written(boss, path);
  };

  aiRequests.length = 0;
  const summary = await write();
  assert.deepEqual(summary.whatsapp, { state: 'ok', matched: 1, settled: 1 });
  assert.equal(whatsappQuestions.length, 1, 'only the entry with messages is asked about');
  assert.ok(!JSON.stringify(aiRequests).includes('got the money'), 'WhatsApp does not go to OpenAI');
  assert.equal(JSON.parse(aiRequests[0].input).counts.crmFollowUpsLate, 2, 'the summary is about the rest');
  const after = await diya();
  assert.deepEqual(after.crm.late.map((i) => i.daysLate), [9, 14]);
  const [{ key, ref, company, settled }] = after.settled;
  assert.deepEqual([ref, company, settled.quote, settled.chat], ['deal-1', 'Alpha Finance', 'Alpha has got the money', 'Alpha - Bank']);

  assert.equal((await worker('POST', '/chores/keep-pending', { key })).status, 404, 'not his');
  assert.equal((await boss('POST', '/chores/keep-pending', { key })).status, 204);
  assert.equal((await diya()).crm.late.length, 3);
  await write();
  assert.equal((await diya()).crm.late.length, 3, 'it stays pending');
  whatsappDown = true;
  assert.equal((await write()).whatsapp.state, 'error', 'the summary is written all the same');
  aiRequests.length = 0;
});

test('a long mailbox is read to the end in the background, until it is disconnected', async () => {
  const planned = [];
  let cancelled = 0;
  let limited = false;
  const listed = Array.from({ length: 250 }, (_, i) => ({ id: `t${i}`, historyId: '1' }));
  const service = createGmailService({
    gmail: { getConnection: async () => ({ email: ME, refreshToken: 'x' }), deleteConnection: async () => {} },
    client: {
      isConfigured: true, refreshAccessToken: async () => ({ accessToken: 'a' }), hasWrittenTo: async () => false,
      listThreads: async () => {
        if (limited) throw new GoogleError('Google: Quota exceeded', 403);
        return { threads: listed, more: false };
      }, getThread: async () => [],
    },
    users: { list: async () => [] }, crmService: { directory: async () => ({ contacts: [], team: [] }) }, cipher: { decrypt: (x) => x },
    later: (run) => { planned.push(run); return () => { cancelled += 1; }; },
  });
  const state = async () => { const { checked, total, scanning } = await service.followups({ id: 1 }); return [checked, total, scanning]; };
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 20); });
  assert.deepEqual(await state(), [120, 250, true]);
  limited = true;
  planned.shift()();
  await settle();
  assert.deepEqual(await state(), [120, 250, true], 'a limit by Google only delays the rest');
  limited = false;
  planned.shift()();
  await settle();
  assert.deepEqual(await state(), [240, 250, true]);
  planned.shift()();
  await settle();
  assert.deepEqual(await state(), [250, 250, false]);
  assert.equal(planned.length, 0, 'nothing is planned when everything is read');

  await service.disconnect({ id: 1 });
  await state();
  const before = cancelled;
  await service.disconnect({ id: 1 });
  assert.equal(cancelled, before + 1, 'disconnecting stops the next scan');
});

test('refused deals are not waited for, whether phrases or the AI find them', async () => {
  const directory = createDirectory({ ours: [ME], contacts: [{ emails: 'a@b.in', company: 'B' }] });
  const now = Date.now();
  const at = (hours, isOurs, text) => ({
    labels: [], at: now - hours * 3_600_000, text, snippet: '', headers: { from: isOurs ? ME : 'a@b.in', to: isOurs ? 'a@b.in' : ME, subject: 'Loan' },
  });
  const open = (...messages) => missedIn({ id: 'x', messages }, directory, now)?.type ?? null;
  assert.equal(open(at(200, false, 'Not interested.'), at(100, true, 'Thank you')), null);
  assert.equal(open(at(200, false, 'Not interested.'), at(100, true, 'Thanks'), at(50, false, 'Please send the new proposal')), 'reply');
  assert.equal(open(at(200, false, 'Any news?'), at(100, true, 'The lender has declined the proposal.')), null);
  assert.equal(open(at(200, true, 'Attached.')), 'follow_up');

  const threads = {
    no: [at(90, false, 'Let us close this here')], yes: [at(80, false, 'Please call')], broken: [at(70, false, 'Hello there')],
    phrase: [at(60, false, 'Not interested.')], waiting: [at(100, true, 'Any update?')],
  };
  const asked = [];
  let down = true;
  let time = now;
  const service = createGmailService({
    now: () => time,
    log: { error() {} },
    gmail: { getConnection: async () => ({ email: ME, refreshToken: 'x' }) },
    client: {
      isConfigured: true, refreshAccessToken: async () => ({ accessToken: 'a' }), hasWrittenTo: async () => true,
      listThreads: async () => ({ threads: Object.keys(threads).map((id) => ({ id, historyId: '1' })), more: false }),
      getThread: async (token, id) => threads[id],
    },
    users: { list: async () => [] }, cipher: { decrypt: (x) => x },
    crmService: { directory: async () => ({ contacts: [{ emails: 'a@b.in', company: 'B' }], team: [] }) },
    judgeRefusal: async ({ text }) => {
      asked.push(text);
      if (down && text.startsWith('Hello')) throw new Error('down');
      return text.startsWith('Let us');
    },
  });
  const ids = async () => (await service.followups({ id: 1 }, { fresh: true })).items.map((i) => i.id).sort();
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 20); });
  await ids();
  await settle();
  assert.deepEqual(asked, ['Hello there', 'Please call', 'Let us close this here'], 'only open mail from them, the newest first');
  assert.deepEqual(await ids(), ['broken', 'waiting', 'yes'], 'a failure hides nothing');
  asked.length = 0; down = false; time += 120_000;
  await ids();
  await settle();
  assert.deepEqual(asked, ['Hello there'], 'each mail is judged once');
});

test('all pages of the conversation list are joined', async () => {
  const pages = { first: { threads: [{ id: 'a' }, { id: 'b' }], nextPageToken: 'two' }, two: { threads: [{ id: 'b' }, { id: 'c' }] } };
  const gmail = createGmailClient({ request: async (url) => pages[new URL(url).searchParams.get('pageToken') ?? 'first'] });
  assert.deepEqual(await gmail.listThreads('t', 'q', 10), { threads: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], more: false });
});

test('mail belongs to whoever signed it or is greeted', () => {
  const people = [{ key: 'd', name: 'Diya Shah', emails: ['diya@ours.com'] }, { key: 't', name: 'Tanu Rao', emails: ['shared@ours.com'] }];
  const directory = createDirectory({ ours: ['shared@ours.com'], contacts: [{ emails: 'a@b.in', company: 'B' }] });
  const now = Date.now();
  const mailOf = (hours, from, to, text) => ({ labels: [], at: now - hours * 3_600_000, text, snippet: '', headers: { from, to, subject: 'Loan' } });
  const of = (...messages) => choresIn({ id: 'x', messages }, directory, createNameFinder(people, 'shared@ours.com'), { now });
  const ask = mailOf(5, 'a@b.in', 'shared@ours.com', 'Dear Diya,\nPlease send the sheet.\nRegards, Tanu');
  assert.deepEqual([of(ask).type, of(ask).names], ['reply', ['d']]);
  const answered = of(ask, mailOf(2, 'shared@ours.com', 'a@b.in', 'Attached.\n\nThanks & Regards,\nDiya Shah'));
  assert.equal(answered, null);
  assert.deepEqual(of(mailOf(5, 'a@b.in', 'shared@ours.com', 'Dear Sir')).names, [], 'the shared address names nobody');
});

test('the AI analysis is for admins and only names things from our data', async () => {
  assert.equal((await ben('POST', '/followups/analysis')).status, 403);
  assert.equal((await admin('GET', '/followups/analysis')).body.analysis, null);
  const { body } = await admin('POST', '/followups/analysis');
  assert.equal(body.actions.length, 1, 'unknown refs are dropped');
  assert.equal(body.actions[0].title, 'Alpha Finance');
  assert.equal(body.actions[0].detail, 'Big Bank');
  assert.equal(body.usedGmail, false);
  assert.equal(aiRequests[0].store, false);
  assert.equal(JSON.parse(aiRequests[0].input).activeProposals.missed, 1);
  assert.equal((await admin('GET', '/followups/analysis')).body.analysis.headline, 'One deal is late.');

  const local = await admin('POST', '/followups/analysis', { model: 'local' });
  assert.equal(local.body.headline, 'Local answer.');
  assert.deepEqual(local.body.model, { id: 'local', name: 'qwen (local)' });
  assert.equal(localRequests[0].model, 'x/qwen:1');
  assert.equal(aiRequests.length, 1, 'OpenAI is not asked');
  assert.equal((await admin('POST', '/followups/analysis', { model: 'nope' })).status, 400);
});

test('password changes and deactivation end sessions; admins keep access', async () => {
  const other = client();
  await other('POST', '/auth/login', { login: 'ben@gmail.com', password });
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

test('an admin deletes a person; their tasks stay', async () => {
  const leaver = { name: 'Leaver', email: 'leaver@gmail.com', password };
  const { id } = (await admin('POST', '/users', leaver)).body;
  const them = client();
  await them('POST', '/auth/login', { login: leaver.email, password });
  const task = (await admin('POST', '/tasks', { title: 'Left behind', dueAt: due, assignedTo: id })).body;
  await ctx.db.query("INSERT INTO tm_gmail_connections (user_id, email, refresh_token) VALUES (?, 'x@y.in', 'x')", [id]);

  assert.equal((await asha('DELETE', `/users/${id}`)).status, 403);
  const boss = (await admin('GET', '/auth/me')).body.user.id;
  assert.equal((await admin('DELETE', `/users/${boss}`)).status, 400);
  assert.equal((await admin('DELETE', `/users/${id}`)).status, 204);
  assert.equal((await admin('DELETE', `/users/${id}`)).status, 404);
  assert.equal((await admin('PATCH', `/users/${id}`, { active: true })).status, 404);

  assert.equal((await them('GET', '/auth/me')).status, 401);
  assert.equal((await them('POST', '/auth/login', { login: leaver.email, password })).status, 401);
  assert.ok(!(await admin('GET', '/users')).body.some((u) => u.id === id));
  assert.ok((await admin('GET', '/users')).body.some((u) => u.id === ids.ben), 'deactivated people stay in the list');
  assert.equal((await ctx.db.query('SELECT * FROM tm_gmail_connections WHERE user_id = ?', [id])).length, 0);
  const kept = (await admin('GET', '/tasks?search=behind')).body.items;
  assert.deepEqual(kept.map((t) => [t.id, t.assignee.name]), [[task.id, 'Leaver']]);
  assert.equal((await admin('POST', '/users', leaver)).status, 201, 'the email can be used again');
});

test('a person without an email logs in with their name', async () => {
  const add = (body) => admin('POST', '/users', { password, ...body });
  const { status, body: meera } = await add({ name: 'Meera  Iyer', email: '' });
  assert.deepEqual([status, meera.email], [201, null]);
  assert.equal((await add({ name: 'meera iyer' })).status, 409, 'the name must be free');
  assert.equal((await add({ name: 'asha@gmail.com' })).status, 400, 'a name cannot pass for an email');
  assert.equal((await add({ name: 'Bad', email: 'bad' })).status, 400);

  const them = client();
  assert.equal((await them('POST', '/auth/login', { login: ' MEERA iyer', password })).body.user.email, null);
  const task = (await admin('POST', '/tasks', { title: 'No mail', dueAt: due, assignedTo: meera.id })).body;
  assert.equal(task.assignee.email, null, 'nobody is invited');
  assert.equal((await them('GET', '/chores')).status, 200);
  assert.equal((await admin('GET', '/followups/gmail')).status, 200);

  assert.equal((await admin('PATCH', `/users/${meera.id}`, { email: 'meera@gmail.com' })).body.email, 'meera@gmail.com');
  assert.equal((await them('POST', '/auth/login', { login: 'meera iyer', password })).status, 401);
  assert.equal((await them('POST', '/auth/login', { login: 'Meera@gmail.com', password })).status, 200);
  assert.equal((await admin('PATCH', `/users/${meera.id}`, { role: 'employee' })).body.email, 'meera@gmail.com', 'other edits keep it');
});

test('one sign-in connects calendar and mail, and an expired one is shown', async () => {
  const { id } = (await admin('POST', '/users', { name: 'Both', password })).body;
  const them = client();
  await them('POST', '/auth/login', { login: 'both', password });
  const url = new URL((await them('GET', '/google/connect/both')).location);
  assert.match(url.searchParams.get('scope'), /calendar\.events .*gmail\.readonly/);
  const back = await them('GET', `/google/callback?state=${url.searchParams.get('state')}&code=both@gmail.com`);
  assert.equal(back.location, 'http://app.test/connections?connected=1');
  const { calendar, gmail } = (await them('GET', '/google/connections')).body;
  assert.deepEqual([calendar.email, calendar.expired, gmail.email, gmail.expired], ['both@gmail.com', false, 'both@gmail.com', false]);
  assert.equal((await them('GET', '/google/connect/nope')).status, 400);

  expired.add('both@gmail.com');
  assert.equal((await them('GET', '/google/connections')).body.gmail.expired, true);
  expired.clear();
  assert.equal((await them('POST', '/google/disconnect/gmail')).status, 204);
  const after = (await them('GET', '/google/connections')).body;
  assert.deepEqual([after.calendar.connected, after.gmail.connected], [true, false], 'each can be disconnected alone');
  await admin('DELETE', `/users/${id}`);
});

test('the summary names the coming meetings from the calendar of whoever asks', async () => {
  const person = async (name, account) => {
    const { id } = (await admin('POST', '/users', { name, password })).body;
    const call = client();
    await call('POST', '/auth/login', { login: name, password });
    if (account) {
      const state = new URL((await call('GET', '/google/connect/calendar')).location).searchParams.get('state');
      await call('GET', `/google/callback?state=${state}&code=${account}`);
    }
    return { id, call, titles: async () => {
      await call('POST', '/chores/summary');
      return (await written(call, '/chores/summary')).meetings;
    } };
  };
  const day = 86_400_000;
  const one = await person('Meeta', 'team.cal@gmail.com');
  const two = await person('Nikhil', 'team.cal@gmail.com');
  const none = await person('Omkar');
  const at = (ms) => new Date(Date.now() + ms).toISOString();
  const book = (title, ms) => one.call('POST', '/google/events', {
    title, time: { allDay: false, start: at(ms), end: at(ms + 1_800_000), timeZone: 'Asia/Kolkata' },
  });
  assert.equal((await book('Call with Big Bank', day)).status, 201);
  await book('Next month', 30 * day);
  const focus = [...eventsOf('team.cal@gmail.com').values()][0];
  eventsOf('team.cal@gmail.com').set('focus', { ...focus, id: 'focus', summary: 'Focus', eventType: 'focusTime' });

  aiRequests.length = 0;
  const found = await one.titles();
  assert.deepEqual([found.state, found.items.map((m) => m.title)], ['ok', ['Call with Big Bank']]);
  assert.ok(!JSON.stringify(aiRequests).includes('Big Bank'), 'titles do not go to the AI');
  assert.deepEqual((await two.titles()).items.map((m) => m.title), ['Call with Big Bank'], 'a shared account shows them too');
  assert.equal((await none.titles()).state, 'not_connected');
  for (const { id } of [one, two, none]) await admin('DELETE', `/users/${id}`);
});

/** A phone: no cookies, the token goes in a header. */
function phone() {
  let token;
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, cookies: res.headers.getSetCookie(), body: await res.json().catch(() => null) };
  };
  call.use = (next) => { token = next; };
  return call;
}
const until = async (check) => {
  for (let i = 0; i < 200 && !(await check()); i += 1) await new Promise((resolve) => { setTimeout(resolve, 10); });
  assert.ok(await check());
};
/** Long enough for a notification that should not come. */
const settle = () => new Promise((resolve) => { setTimeout(resolve, 150); });

test('the phone app logs in with a token and gets notifications', async () => {
  const pw = 'phone-pass-1';
  const people = {};
  for (const name of ['Giver', 'Doer', 'Third']) {
    people[name] = (await admin('POST', '/users', { name, email: `${name}@phone.in`, password: pw })).body.id;
  }
  const login = async (call, name, secret = pw) => {
    const res = await call('POST', '/auth/mobile/login', { login: `${name}@phone.in`, password: secret });
    call.use(res.body.token);
    return res;
  };
  const giver = phone(); const doer = phone(); const third = phone();
  assert.equal((await login(phone(), 'Giver', 'wrong')).status, 401);
  assert.equal((await giver('GET', '/tasks')).status, 401);
  const started = await login(giver, 'Giver');
  assert.equal(started.status, 200);
  assert.deepEqual(started.cookies, []);
  await login(doer, 'Doer'); await login(third, 'Third');
  assert.equal((await giver('GET', '/auth/me')).body.user.name, 'Giver');
  const forged = phone(); forged.use('nonsense');
  assert.equal((await forged('GET', '/tasks')).status, 401);

  // The website still gets a cookie, and never a token that scripts could read.
  const web = await phone()('POST', '/auth/login', { login: 'giver@phone.in', password: pw });
  assert.equal(web.body.token, undefined);
  assert.match(web.cookies[0], /^session=.*HttpOnly/);

  const [doerPhone, goneDoer, giverPhone] = ['doer', 'gone-doer', 'giver'].map((n) => `ExponentPushToken[${n}]`);
  assert.equal((await phone()('POST', '/push/devices', { token: doerPhone })).status, 401);
  assert.equal((await doer('POST', '/push/devices', { token: 'https://x.in' })).status, 400);
  assert.equal((await doer('POST', '/push/devices', { token: doerPhone })).status, 204);
  assert.equal((await doer('POST', '/push/devices', { token: doerPhone })).status, 204, 'may be repeated');
  await doer('POST', '/push/devices', { token: goneDoer });
  await giver('POST', '/push/devices', { token: giverPhone });

  const input = { title: 'Secret title', description: '', dueAt: due, assignedTo: people.Doer };
  const { status, body: task } = await giver('POST', '/tasks', input);
  assert.equal(status, 201);
  await until(() => pushes.length === 2);
  assert.deepEqual(pushes.map((p) => p.to).sort(), [doerPhone, goneDoer].sort());
  assert.ok(!JSON.stringify(pushes).includes('Secret title'), 'titles do not go to Expo');
  const count = async () => (await ctx.db.query('SELECT COUNT(*) AS n FROM tm_push_devices WHERE token = ?', [goneDoer]))[0].n;
  await until(async () => (await count()) === 0);

  assert.equal((await third('PATCH', `/tasks/${task.id}/status`, { status: 'completed' })).status, 403);
  assert.equal((await doer('PATCH', `/tasks/${task.id}/status`, { status: 'completed' })).body.status, 'completed');
  await doer('POST', `/tasks/${task.id}/notes`, { body: 'Done' });
  await until(() => pushes.length === 3);
  assert.equal(pushes[2].to, giverPhone);
  assert.equal(pushes[2].data.path, '/inbox');

  // No notification for an edit or for your own task; one for a hand-over.
  await giver('PUT', `/tasks/${task.id}`, { ...input, title: 'Edited' });
  await giver('POST', '/tasks', { ...input, assignedTo: people.Giver });
  await settle();
  assert.equal(pushes.length, 3);
  await giver('PUT', `/tasks/${task.id}`, { ...input, assignedTo: people.Third });
  await giver('PUT', `/tasks/${task.id}`, input);
  await until(() => pushes.length === 4);
  assert.equal(pushes[3].to, doerPhone);

  pushDown = true;
  const { error } = console;
  const logged = []; console.error = (text) => logged.push(text);
  assert.equal((await giver('POST', '/tasks', input)).status, 201);
  await until(() => logged.length === 1);
  console.error = error;
  pushDown = false;

  // A new password ends other logins and their notifications; the phone gets a new token.
  const old = phone(); await login(old, 'Doer');
  const changed = await doer('POST', '/auth/password', { currentPassword: pw, newPassword: 'phone-pass-2' });
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.cookies, []);
  assert.equal((await old('GET', '/tasks')).status, 401);
  doer.use(changed.body.token);
  assert.equal((await doer('GET', '/tasks')).status, 200);
  await giver('POST', '/tasks', input);
  await settle();
  assert.equal(pushes.length, 4);

  // Whoever logs in on a phone gets its notifications; logging out ends them.
  await third('POST', '/push/devices', { token: doerPhone });
  await doer('DELETE', '/push/devices', { token: doerPhone });
  await giver('POST', '/tasks', { ...input, assignedTo: people.Third });
  await until(() => pushes.length === 5);
  assert.equal((await third('DELETE', '/push/devices', { token: doerPhone })).status, 204);
  await giver('POST', '/tasks', { ...input, assignedTo: people.Third });
  await settle();
  assert.equal(pushes.length, 5);

  await admin('PATCH', `/users/${people.Third}`, { active: false });
  assert.equal((await third('GET', '/tasks')).status, 401);
});

test('a CRM team member logs in with the CRM password and sees the companies they handle', async () => {
  const cara = client();
  assert.equal((await cara('POST', '/auth/login', { login: 'cara@ours.com', password: 'wrong' })).status, 401);
  const { status, body } = await cara('POST', '/auth/login', { login: 'Cara@ours.com', password: 'crm-pw' });
  assert.deepEqual([status, body.user.name, body.user.role], [200, 'Cara Crm', 'employee']);
  const again = await client()('POST', '/auth/login', { login: 'cara@ours.com', password: 'crm-pw' });
  assert.equal(again.body.user.id, body.user.id);
  const { body: clients } = await cara('GET', '/clients');
  assert.deepEqual([clients.member, clients.borrowers.map((b) => b.name), clients.lenders], ['Cara Crm', ['Alpha Finance'], []]);
  assert.equal((await admin('GET', '/clients')).body.borrowers.length, 2);
  assert.equal((await anon('GET', '/clients')).status, 401);
});
