import { z } from 'zod';

const text = (label, max) => z.string().trim().min(1, `${label} is required.`).max(max, `${label} is too long.`);
const optionalText = (max) => z.string().trim().max(max, 'This text is too long.').default('');
// bcrypt only reads the first 72 bytes
const password = z.string().min(8, 'Use at least 8 characters for the password.')
  .refine((p) => Buffer.byteLength(p) <= 72, 'This password is too long.');
const email = z.string().trim().toLowerCase().max(190).pipe(z.email('Enter a valid email address.'));
const optionalEmail = z.string().trim().toLowerCase().max(190).transform((text) => text || null)
  .pipe(z.email('Enter a valid email address.').nullable());
const id = z.coerce.number().int().positive();
const status = z.enum(['pending', 'on_progress', 'completed']);
const role = z.enum(['admin', 'employee']);

const scope = z.enum(['mine', 'given', 'involved', 'all']).default('all');
const MAX_CALENDAR_MS = 62 * 86_400_000;
const dateRange = (fields) => z.object({ ...fields, from: z.iso.datetime(), to: z.iso.datetime() })
  .transform((q) => ({ ...q, from: new Date(q.from), to: new Date(q.to) }))
  .refine(({ from, to }) => from < to && to - from <= MAX_CALENDAR_MS, 'Choose a shorter date range.');

const isTimeZone = (name) => {
  try { return Boolean(new Intl.DateTimeFormat('en', { timeZone: name })); } catch { return false; }
};
// An all-day event ends on the day after its last day, as in Google Calendar.
const eventTime = z.discriminatedUnion('allDay', [
  z.object({ allDay: z.literal(true), start: z.iso.date(), end: z.iso.date() }),
  z.object({
    allDay: z.literal(false), start: z.iso.datetime(), end: z.iso.datetime(),
    timeZone: z.string().max(64).refine(isTimeZone, 'Unknown time zone.'),
  }),
], { error: 'Choose when the event starts and ends.' })
  .refine(({ start, end }) => new Date(start) < new Date(end), 'The event must end after it starts.');
const eventDetails = {
  description: z.string().trim().max(8000, 'The description is too long.').optional(),
  location: z.string().trim().max(500, 'The location is too long.').optional(),
  guests: z.array(email).max(100, 'Invite at most 100 guests.').transform((list) => [...new Set(list)]).optional(),
  meet: z.boolean().optional(),
};

export const schemas = {
  id,
  setup: z.object({ name: text('Name', 80), email, password }),
  login: z.object({ login: z.string().max(190), password: z.string().max(200) }),
  changePassword: z.object({ currentPassword: z.string().max(200), newPassword: password }),
  createUser: z.object({ name: text('Name', 80), email: optionalEmail.default(null), password, role: role.default('employee') }),
  updateUser: z.object({
    name: text('Name', 80), email: optionalEmail, role, active: z.boolean(), password,
  }).partial(),
  listTasks: z.object({
    scope,
    status: status.optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
  }),
  calendar: dateRange({ scope }),
  dateRange: dateRange({}),
  eventId: z.string().regex(/^[\w@.-]{1,1024}$/, 'This event does not exist.'),
  event: z.object({
    title: text('Title', 300),
    time: eventTime,
    repeat: z.enum(['daily', 'weekly', 'monthly', 'yearly']).optional(),
    ...eventDetails,
  }),
  eventChanges: z.object({ title: text('Title', 300).optional(), time: eventTime.optional(), ...eventDetails }),
  eventResponse: z.object({ response: z.enum(['accepted', 'tentative', 'declined']) }),
  task: z.object({
    title: text('Title', 160),
    description: optionalText(5000),
    dueAt: z.iso.datetime({ error: 'Choose a due date and time.' }).transform((s) => new Date(s))
      .refine((d) => d.getUTCFullYear() >= 2000 && d.getUTCFullYear() < 2100, 'Choose a realistic due date.'),
    assignedTo: z.number({ error: 'Choose who should do this task.' }).int().positive(),
  }),
  // The receiver's two status choices; "pending" is only where a task starts.
  taskStatus: z.object({ status: z.enum(['on_progress', 'completed']) }),
  taskNote: z.object({ body: text('Note', 2000) }),
  personalNote: z.object({ title: text('Title', 160), body: optionalText(10_000) }),
  chores: z.object({
    person: z.string().max(40).default(''), fresh: z.literal('1').optional().transform(Boolean),
  }),
  choreRef: z.string().regex(/^(task|deal|call|mandate)-\d{1,15}$/, 'This entry does not exist.'),
  choreComment: z.object({ body: text('Comment', 2000) }),
  choreKey: z.object({ key: z.string().min(1).max(300) }),
  // due says which follow-up of a CRM entry is meant; tasks need none.
  choreCompleted: z.object({ completed: z.boolean(), due: z.iso.date().optional() }),
  analysis: z.object({ model: z.string().max(40).optional() }),
  googleTarget: z.enum(['both', 'calendar', 'gmail']),
  googleService: z.enum(['calendar', 'gmail']),
  pushDevice: z.object({ token: z.string().max(200).regex(/^Expo(nent)?PushToken\[[^\]\s]+\]$/, 'This is not a notification address.') }),
  markRead: z.object({ upToId: id }),
};
