import { CircleCheck, Clock, MessageCircle, MessageSquarePlus, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSubmit } from '../lib/useSubmit.js';
import { NameTag } from './NameTag.jsx';
import { Button, ErrorMessage, inputClass } from './ui.jsx';

const TONES = {
  bad: { box: 'bg-danger-tint text-danger', icon: X },
  wait: { box: 'bg-tint text-brand-ink', icon: Clock },
  done: { box: 'bg-done-tint text-done', icon: CircleCheck },
  whatsapp: { box: 'bg-done-tint text-done', icon: MessageCircle },
};

function Badge({ tone, children }) {
  const { box, icon: Icon } = TONES[tone];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${box}`}>
      <Icon className="size-3.5" aria-hidden />{children}
    </span>
  );
}

function Comments({ items }) {
  if (!items.length) return null;
  return (
    <ul aria-label="Comments" className="mt-2 space-y-2 border-l-2 border-line pl-3">
      {items.map(({ id, author, body, createdAt }) => (
        <li key={id}>
          <p className="text-xs text-muted"><NameTag user={author} />, {formatDateTime(createdAt)}</p>
          <p className="mt-0.5 break-words whitespace-pre-line">{body}</p>
        </li>
      ))}
    </ul>
  );
}

function CommentForm({ title, path, onClose, onAdded }) {
  const [body, setBody] = useState('');
  const { submit, busy, error } = useSubmit(async () => {
    await api.post(`${path}/comments`, { body });
    onClose();
    await onAdded();
  });
  return (
    <form className="mt-2 max-w-xl space-y-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <textarea aria-label={`Comment on ${title}`} placeholder="Write a comment" rows={3} required maxLength={2000} autoFocus
        value={body} onChange={(e) => setBody(e.target.value)} className={inputClass} />
      <ErrorMessage>{error}</ErrorMessage>
      <div className="flex gap-2">
        <Button type="submit" busy={busy}>Save comment</Button>
        <Button variant="quiet" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}

const action = 'inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-brand-ink transition-colors hover:bg-tint disabled:opacity-60';

/** One entry of the Chores page, with its comments. item: the entry as the server sent it; name: the title as plain text. */
export function ChoreRow({ item, source, title, name = title, detail, note, badge, tone, onChanged }) {
  const [writing, setWriting] = useState(false);
  const isDone = tone === 'done';
  const path = `/chores/items/${item.ref}`;
  const toggle = useSubmit(async () => {
    // Only CRM entries have a kind. Their due date says which follow-up is meant.
    await api.put(`${path}/completed`, { completed: !isDone, ...(item.kind && { due: item.due }) });
    await onChanged();
  });
  const keep = useSubmit(async () => {
    await api.post('/chores/keep-pending', { key: item.key });
    await onChanged();
  });
  const ToggleIcon = isDone ? RotateCcw : CircleCheck;
  return (
    <li className="flex flex-col items-start gap-1.5 px-4 py-3 sm:flex-row sm:gap-4">
      <div className="w-full min-w-0 flex-1 text-sm">
        <p className={`font-semibold break-words ${isDone ? 'text-muted line-through' : ''}`}>{title}</p>
        <p className="mt-0.5 text-xs font-semibold text-muted">{source}</p>
        {detail && <p className="mt-0.5 break-words text-muted">{detail}</p>}
        {note && <p className="mt-0.5 line-clamp-2 break-words text-muted">{note}</p>}
        {item.settled && (
          <figure className="mt-2 rounded-md bg-done-tint px-3 py-2">
            <blockquote className="break-words whitespace-pre-line">“{item.settled.quote}”</blockquote>
            <figcaption className="mt-1 text-xs text-muted">WhatsApp, {item.settled.chat}, {formatDateTime(item.settled.at)}</figcaption>
          </figure>
        )}
        <Comments items={item.comments ?? []} />
        {writing && <CommentForm title={name} path={path} onClose={() => setWriting(false)} onAdded={onChanged} />}
        <div className="mt-1.5 -ml-2 flex flex-wrap gap-1">
          {item.canComplete && (
            <button type="button" className={action} disabled={toggle.busy} onClick={() => toggle.submit()}>
              <ToggleIcon className="size-4" aria-hidden />{isDone ? 'Reopen' : 'Mark as completed'}
              <span className="sr-only">: {name}</span>
            </button>
          )}
          {item.settled && (
            <button type="button" className={action} disabled={keep.busy} onClick={() => keep.submit()}>
              <RotateCcw className="size-4" aria-hidden />Keep pending<span className="sr-only">: {name}</span>
            </button>
          )}
          {!writing && item.ref && (
            <button type="button" className={action} onClick={() => setWriting(true)}>
              <MessageSquarePlus className="size-4" aria-hidden />Add comment<span className="sr-only">: {name}</span>
            </button>
          )}
        </div>
        <ErrorMessage>{toggle.error || keep.error}</ErrorMessage>
      </div>
      <Badge tone={tone}>{badge}</Badge>
    </li>
  );
}
