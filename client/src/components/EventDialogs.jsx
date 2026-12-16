import { CalendarClock, Copy, ExternalLink, Link2, MapPin, Pencil, Repeat, UserRound, Users, Video } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { addDays, dayKey, formatWhen, toItems } from '../lib/calendar.js';
import { plainText } from '../lib/format.js';
import { useSubmit } from '../lib/useSubmit.js';
import { ConfirmDelete } from './ConfirmDelete.jsx';
import { EventForm } from './EventForm.jsx';
import { NameTag } from './NameTag.jsx';
import { Button, DeleteButton, ErrorMessage, IconButton, Modal } from './ui.jsx';

const RESPONSES = { accepted: 'Yes', tentative: 'Maybe', declined: 'No' };
const GUEST_STATUS = { accepted: 'Going', tentative: 'Maybe', declined: 'Not going', needsAction: 'No answer yet' };
const KINDS = { form: 'Task', 'event-form': 'Event' };
const eventPath = (event) => `/google/events/${encodeURIComponent(event.id)}`;

/** An event item's time as the API wants it, after moving it to `start`. */
export function timeOf(item, start) {
  if (item.allDay) {
    const days = Math.round((item.end - item.start) / 86_400_000);
    return { allDay: true, start: dayKey(start), end: dayKey(addDays(start, days)) };
  }
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const end = new Date(start.getTime() + (item.end - item.start));
  return { allDay: false, start: start.toISOString(), end: end.toISOString(), timeZone };
}

/** A link that lets anyone add a copy of the event to their own Google Calendar. */
function inviteLink(event, { start, end, allDay }) {
  const stamp = (d) => (allDay ? dayKey(d).replaceAll('-', '') : d.toISOString().replace(/[-:]|\.\d{3}/g, ''));
  const details = [event.meetLink && `Join: ${event.meetLink}`, plainText(event.description).slice(0, 1000)]
    .filter(Boolean).join('\n\n');
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE', text: event.title, dates: `${stamp(start)}/${stamp(end)}`, details, location: event.location,
  })}`;
}

/** Chooses between a new task and a new event. */
export function KindSwitch({ value, onChange }) {
  return (
    <div role="group" aria-label="What to create" className="mb-4 flex gap-0.5 rounded-lg border border-line p-1">
      {Object.entries(KINDS).map(([kind, label]) => (
        <button
          key={kind}
          type="button"
          aria-pressed={kind === value}
          onClick={() => onChange(kind)}
          className={`h-8 flex-1 rounded-md text-sm font-semibold transition-colors ${
            kind === value ? 'bg-tint text-brand-ink' : 'text-muted hover:text-ink'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Row({ icon: Icon, children }) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 size-4.5 shrink-0 text-muted" aria-hidden />
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  );
}

function EventView({ event: initial, onOpen, onClose, onChanged }) {
  const [event, setEvent] = useState(initial);
  const [copied, setCopied] = useState('');
  const [item] = toItems([], [event]);
  const when = formatWhen(item);
  const description = plainText(event.description);
  const link = inviteLink(event, item);
  const invitation = [
    event.title, when, event.location && `Where: ${event.location}`, event.meetLink && `Join: ${event.meetLink}`,
    `Add to your calendar: ${link}`,
  ].filter(Boolean).join('\n');

  const copy = useSubmit(async (what, text) => {
    setCopied('');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      throw new Error(`Your browser did not allow copying. Copy it yourself: ${text}`);
    }
    setCopied(`${what} copied.`);
  });
  const answer = useSubmit(async (response) => {
    setEvent(await api.post(`${eventPath(event)}/response`, { response }));
    onChanged();
  });

  return (
    <Modal title={event.title} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <Row icon={CalendarClock}>{when}</Row>
        <Row icon={UserRound}>
          {event.creator.name
            ? <>Created by <NameTag user={event.creator} />{event.creator.isMe && ' (you)'}</>
            : 'Created in Google Calendar, with an account that several people share'}
        </Row>
        {event.repeats && <Row icon={Repeat}>Repeats. Changes made here apply only to this occurrence.</Row>}
        {event.meetLink && (
          <Row icon={Video}>
            <div className="flex flex-wrap items-center gap-2">
              <a href={event.meetLink} target="_blank" rel="noreferrer"
                className="inline-flex h-10 items-center rounded-md bg-brand px-4 font-semibold text-white hover:bg-brand-hover">
                Join video call
              </a>
              <IconButton icon={Copy} label="Copy video call link" onClick={() => copy.submit('Video call link', event.meetLink)} />
            </div>
            <p className="mt-1 text-muted">{event.meetLink.replace('https://', '')}</p>
          </Row>
        )}
        {event.location && <Row icon={MapPin}>{event.location}</Row>}
        {event.guests.length > 0 && (
          <Row icon={Users}>
            <ul className="space-y-1">
              {event.guests.map((g) => (
                <li key={g.email} className="flex flex-wrap justify-between gap-x-3">
                  <span className="min-w-0 break-words">{g.name ?? g.email}{g.self ? ' (you)' : ''}</span>
                  <span className="text-muted">{g.organizer ? 'Organizer' : GUEST_STATUS[g.response]}</span>
                </li>
              ))}
            </ul>
          </Row>
        )}
        {description && <p className="max-h-60 overflow-y-auto break-words whitespace-pre-wrap">{description}</p>}

        {event.myResponse && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <span className="mr-auto">Invited by {event.organizer}. Going?</span>
            {Object.entries(RESPONSES).map(([value, label]) => (
              <Button key={value} variant={event.myResponse === value ? 'primary' : 'quiet'} disabled={answer.busy}
                aria-pressed={event.myResponse === value} onClick={() => answer.submit(value)}>
                {label}
              </Button>
            ))}
          </div>
        )}
        <ErrorMessage>{answer.error ?? copy.error}</ErrorMessage>

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <Button variant="quiet" icon={Link2} onClick={() => copy.submit('Invite link', link)}>Copy invite link</Button>
          <Button variant="quiet" icon={Copy} onClick={() => copy.submit('Invitation', invitation)}>Copy invitation</Button>
          <div className="ml-auto flex">
            {event.link && (
              <a href={event.link} target="_blank" rel="noreferrer" aria-label="Open in Google Calendar" title="Open in Google Calendar"
                className="grid size-9 place-items-center rounded-md text-muted hover:bg-tint hover:text-brand-ink">
                <ExternalLink className="size-4.5" aria-hidden />
              </a>
            )}
            {event.canEdit && (
              <>
                <IconButton icon={Pencil} label="Edit event" onClick={() => onOpen({ type: 'event-form', event })} />
                <DeleteButton label="Delete event" onClick={() => onOpen({ type: 'event-delete', event })} />
              </>
            )}
          </div>
        </div>
        <p role="status" className="text-muted">
          {copied || 'Anyone with the invite link can add a copy to their own calendar. To put people on the guest list, add them as guests.'}
        </p>
      </div>
    </Modal>
  );
}

/**
 * The pop-ups for a Google event.
 * dialog: { type: 'event' | 'event-form' | 'event-delete', event, dueAt }
 */
export function EventDialogs({ dialog, formHeader, onOpen, onClose, onDone, onChanged }) {
  const { type, event, dueAt } = dialog;
  if (type === 'event') return <EventView event={event} onOpen={onOpen} onClose={onClose} onChanged={onChanged} />;
  if (type === 'event-form') {
    // The saved event opens, so its links can be copied right away.
    const saved = (result) => {
      onDone(event ? 'Event saved' : 'Event created');
      onOpen({ type: 'event', event: result });
    };
    return <EventForm event={event} startAt={dueAt} header={!event && formHeader} onClose={onClose} onSaved={saved} />;
  }
  return (
    <ConfirmDelete title="Delete this event?" onClose={onClose}
      onConfirm={async () => { await api.delete(eventPath(event)); onDone('Event deleted'); }}>
      “{event.title}” will be removed from your Google Calendar
      {event.guests.some((g) => !g.self) ? ', and Google will tell the guests that it is cancelled' : ''}.
      {event.repeats ? ' Other occurrences stay.' : ''}
    </ConfirmDelete>
  );
}
