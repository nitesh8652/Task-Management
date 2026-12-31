import { CircleCheck, Clock, type LucideIcon, MessageCircle, MessageSquarePlus, RotateCcw, X } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { api } from '../lib/api';
import type { AnyEntry } from '../lib/chores';
import { formatDateTime } from '../lib/format';
import { reloadAll } from '../lib/query';
import { useColors } from '../lib/theme';
import { useSubmit } from '../lib/useSubmit';
import { Button, Dialog, DialogActions, ErrorMessage, ExternalLink, Field, NameTag, Txt } from './ui';

export type ChoreRowProps = {
  item: AnyEntry; source: string; title: string; link?: string; detail?: string; note?: string;
  badge: string; tone: 'bad' | 'wait' | 'done' | 'whatsapp';
};

function Badge({ tone, children }: { tone: ChoreRowProps['tone']; children: string }) {
  const c = useColors();
  const { background, color, icon: Icon } = {
    bad: { background: c.dangerTint, color: c.danger, icon: X },
    wait: { background: c.tint, color: c.brandInk, icon: Clock },
    done: { background: c.doneTint, color: c.done, icon: CircleCheck },
    whatsapp: { background: c.doneTint, color: c.done, icon: MessageCircle },
  }[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 6, backgroundColor: background, paddingHorizontal: 8, paddingVertical: 2 }}>
      <Icon size={14} color={color} /><Txt weight="semibold" size={12} color={color}>{children}</Txt>
    </View>
  );
}

function CommentForm({ title, path, onClose }: { title: string; path: string; onClose: () => void }) {
  const [body, setBody] = useState('');
  const { submit, busy, error } = useSubmit(async () => {
    await api.post(`${path}/comments`, { body });
    onClose();
    await reloadAll();
  });
  return (
    <Dialog title="Add comment" onClose={onClose}>
      <Field label={`About “${title}”`} multiline autoFocus maxLength={2000} value={body} onChangeText={setBody} />
      <ErrorMessage>{error}</ErrorMessage>
      <DialogActions>
        <Button variant="quiet" onPress={onClose}>Cancel</Button>
        <Button busy={busy} disabled={!body.trim()} onPress={submit}>Save comment</Button>
      </DialogActions>
    </Dialog>
  );
}

function Action({ icon: Icon, label, about, busy, onPress }:
  { icon: LucideIcon; label: string; about: string; busy?: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${about}`} accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={onPress}
      style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 6, paddingHorizontal: 8, backgroundColor: pressed ? c.tint : undefined })}>
      {busy ? <ActivityIndicator size="small" color={c.brandInk} /> : <Icon size={16} color={c.brandInk} />}
      <Txt weight="semibold" color={c.brandInk}>{label}</Txt>
    </Pressable>
  );
}

/** One entry of the Chores page, with its comments. */
export function ChoreRow({ item, source, title, link, detail, note, badge, tone }: ChoreRowProps) {
  const c = useColors();
  const [writing, setWriting] = useState(false);
  const isDone = tone === 'done';
  const path = `/chores/items/${item.ref}`;
  const toggle = useSubmit(async () => {
    // Only CRM entries have a kind. Their due date says which follow-up is meant.
    await api.put(`${path}/completed`, { completed: !isDone, ...('kind' in item ? { due: item.due } : null) });
    await reloadAll();
  });
  const keep = useSubmit(async () => {
    await api.post('/chores/keep-pending', { key: item.key });
    await reloadAll();
  });
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6, gap: 4 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 2 }}>
        <Badge tone={tone}>{badge}</Badge><Txt weight="semibold" size={12} color={c.muted}>{source}</Txt>
      </View>
      {link ? <ExternalLink url={link} hint="Opens in Gmail">{title}</ExternalLink> : (
        <Txt weight="semibold" size={15} color={isDone ? c.muted : c.ink} style={isDone && { textDecorationLine: 'line-through' }}>{title}</Txt>
      )}
      {Boolean(detail) && <Txt color={c.muted}>{detail}</Txt>}
      {Boolean(note) && <Txt color={c.muted} numberOfLines={3}>{note}</Txt>}
      {item.settled && (
        <View style={{ marginTop: 4, borderRadius: 6, backgroundColor: c.doneTint, paddingHorizontal: 12, paddingVertical: 8, gap: 4 }}>
          <Txt>{`“${item.settled.quote}”`}</Txt>
          <Txt size={12} color={c.muted}>{`WhatsApp, ${item.settled.chat}, ${formatDateTime(item.settled.at)}`}</Txt>
        </View>
      )}
      {Boolean(item.comments?.length) && (
        <View accessibilityLabel="Comments" style={{ marginTop: 6, gap: 10, borderLeftWidth: 2, borderColor: c.line, paddingLeft: 12 }}>
          {item.comments!.map(({ id, author, body, createdAt }) => (
            <View key={id} style={{ gap: 2 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                <NameTag user={author} lines={1} /><Txt size={12} color={c.muted}>{formatDateTime(createdAt)}</Txt>
              </View>
              <Txt>{body}</Txt>
            </View>
          ))}
        </View>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginLeft: -8 }}>
        {item.canComplete && (
          <Action icon={isDone ? RotateCcw : CircleCheck} label={isDone ? 'Reopen' : 'Mark as completed'} about={title} busy={toggle.busy} onPress={toggle.submit} />
        )}
        {item.settled && <Action icon={RotateCcw} label="Keep pending" about={title} busy={keep.busy} onPress={keep.submit} />}
        {item.ref && <Action icon={MessageSquarePlus} label="Add comment" about={title} onPress={() => setWriting(true)} />}
      </View>
      <ErrorMessage>{toggle.error ?? keep.error}</ErrorMessage>
      {writing && <CommentForm title={title} path={path} onClose={() => setWriting(false)} />}
    </View>
  );
}
