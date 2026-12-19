import { X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { addDays, dayKey, parseDay } from '../lib/calendar.js';
import { personStyle } from '../lib/colors.js';
import { plainText, toLocalInput } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { useLoad } from '../lib/useLoad.js';
import { useSubmit } from '../lib/useSubmit.js';
import { Button, ErrorMessage, Field, inputClass, Modal, ModalActions } from './ui.jsx';

const HOUR_MS = 3_600_000;
const isEmail = (text) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(text);

function nextHour() {
  const d = new Date();
  d.setHours(d.getHours() + 1, 0, 0, 0);
  return d;
}

/** Starting values. `start` and `end` always have a time; an all-day event only uses their date. */
function initialTimes(event, startAt) {
  if (!event) {
    const start = startAt ?? nextHour();
    return { allDay: false, start: toLocalInput(start), end: toLocalInput(start.getTime() + HOUR_MS) };
  }
  if (!event.allDay) return { allDay: false, start: toLocalInput(event.start), end: toLocalInput(event.end) };
  return { allDay: true, start: `${event.start}T09:00`, end: `${dayKey(addDays(parseDay(event.end), -1))}T10:00` };
}

function Check({ label, hint, ...props }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 accent-brand" {...props} />
      <span><span className="font-semibold">{label}</span>{hint && <span className="block text-muted">{hint}</span>}</span>
    </label>
  );
}

/** Creates or edits an event in the user's own Google Calendar. `startAt` is a time picked in the calendar. */
export function EventForm({ event, startAt, header, onClose, onSaved }) {
  const { user } = useSession();
  const people = useLoad('/users');
  const [description] = useState(() => plainText(event?.description ?? ''));
  const [form, setForm] = useState(() => ({
    title: event?.title ?? '',
    description,
    location: event?.location ?? '',
    ...initialTimes(event, startAt),
    guests: (event?.guests ?? []).filter((g) => !g.self && !g.organizer).map((g) => g.email),
    meet: Boolean(event?.meetLink),
    repeat: '',
  }));
  const [typed, setTyped] = useState('');
  const change = (values) => setForm((f) => ({ ...f, ...values }));
  const set = (key) => (e) => change({ [key]: e.target.value });

  // All-day inputs give only a date; keep the time in case "All day" is switched off again.
  const withTime = (value, old) => (form.allDay ? value + old.slice(10) : value);
  const shown = (value) => (form.allDay ? value.slice(0, 10) : value);
  function setStart(value) {
    if (!value) return;
    const start = withTime(value, form.start);
    const length = Math.max(new Date(form.end) - new Date(form.start), 0);
    change({ start, end: toLocalInput(new Date(start).getTime() + length) }); // the event keeps its length
  }
  const setEnd = (value) => value && change({ end: withTime(value, form.end) });

  /** The guests, including any still being typed. */
  function allGuests() {
    const added = typed.split(/[\s,;]+/).filter(Boolean).map((g) => g.toLowerCase());
    const wrong = added.find((g) => !isEmail(g));
    if (wrong) throw new Error(`“${wrong}” is not an email address.`);
    return [...new Set([...form.guests, ...added])];
  }
  const add = useSubmit(async () => { change({ guests: allGuests() }); setTyped(''); });

  const { submit, busy, error } = useSubmit(async () => {
    const time = form.allDay
      ? { allDay: true, start: shown(form.start), end: dayKey(addDays(parseDay(shown(form.end)), 1)) }
      : {
        allDay: false,
        start: new Date(form.start).toISOString(),
        end: new Date(form.end).toISOString(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      };
    const body = {
      title: form.title,
      location: form.location,
      time,
      guests: allGuests(),
      meet: form.meet,
      // Left out when untouched, so formatting made in Google survives.
      ...(form.description !== description && { description: form.description }),
      ...(form.repeat && { repeat: form.repeat }),
    };
    onSaved(event
      ? await api.patch(`/google/events/${encodeURIComponent(event.id)}`, body)
      : await api.post('/google/events', body));
  });

  const suggestions = (people.data ?? []).filter((p) => p.active && p.email && p.id !== user.id && !form.guests.includes(p.email));
  const timeInput = form.allDay ? 'date' : 'datetime-local';

  return (
    <Modal title={event ? 'Edit event' : 'New event'} onClose={onClose}>
      {header}
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="Title" style={personStyle(event ? event.creator : user)} required maxLength={300} value={form.title} onChange={set('title')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts" type={timeInput} required value={shown(form.start)} onChange={(e) => setStart(e.target.value)} />
          <Field label="Ends" type={timeInput} required min={shown(form.start)} value={shown(form.end)}
            onChange={(e) => setEnd(e.target.value)} />
        </div>
        <Check label="All day" checked={form.allDay} onChange={(e) => change({ allDay: e.target.checked })} />
        {!event && (
          <Field label="Repeat" as="select" value={form.repeat} onChange={set('repeat')}>
            <option value="">Does not repeat</option>
            <option value="daily">Every day</option>
            <option value="weekly">Every week</option>
            <option value="monthly">Every month</option>
            <option value="yearly">Every year</option>
          </Field>
        )}

        <div>
          <label htmlFor="event-guests" className="mb-1.5 block text-sm font-semibold">Guests</label>
          <div className="flex gap-2">
            <input
              id="event-guests"
              type="text"
              inputMode="email"
              autoComplete="off"
              list="event-people"
              placeholder="name@example.com"
              className={inputClass}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (!typed.trim() || (e.key !== 'Enter' && e.key !== ',')) return;
                e.preventDefault();
                add.submit();
              }}
            />
            <Button variant="quiet" className="h-auto" onClick={() => add.submit()}>Add</Button>
          </div>
          <datalist id="event-people">
            {suggestions.map((p) => <option key={p.id} value={p.email}>{p.name}</option>)}
          </datalist>
          {form.guests.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {form.guests.map((guest) => (
                <li key={guest} className="flex max-w-full items-center gap-1 rounded-full bg-tint py-1 pr-1 pl-3 text-sm">
                  <span className="truncate">{guest}</span>
                  <button type="button" aria-label={`Remove ${guest}`} className="rounded-full p-1 text-muted hover:text-danger"
                    onClick={() => change({ guests: form.guests.filter((g) => g !== guest) })}>
                    <X className="size-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1.5 text-sm text-muted">Google emails guests an invitation when you save, and again when something changes.</p>
        </div>

        <Check label="Google Meet video call" hint="Adds a link that you can copy after saving." checked={form.meet}
          onChange={(e) => change({ meet: e.target.checked })} />
        <Field label="Location" maxLength={500} value={form.location} onChange={set('location')} />
        <Field label="Description" as="textarea" rows={3} maxLength={8000} value={form.description} onChange={set('description')} />
        <ErrorMessage>{error ?? add.error}</ErrorMessage>
        <ModalActions>
          <Button variant="quiet" onClick={onClose}>Cancel</Button>
          <Button type="submit" busy={busy}>{event ? 'Save event' : 'Create event'}</Button>
        </ModalActions>
      </form>
    </Modal>
  );
}
