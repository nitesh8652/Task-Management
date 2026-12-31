import { Eye, EyeOff } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import type { ChorePerson } from '../lib/chores';
import { useColors } from '../lib/theme';
import { Button, Dialog, DialogActions, Txt } from './ui';

/** The team's names from the CRM, for admins. Hiding only changes this list. */
export function ChoresTeam({ people, selected, onSelect, hidden, onHide }: {
  people: ChorePerson[]; selected: string; onSelect: (key: string) => void; hidden: Set<string>; onHide: (names: Iterable<string>) => void;
}) {
  const c = useColors();
  const [editing, setEditing] = useState(false);
  const visible = people.filter((p) => !hidden.has(p.name));
  const count = people.length - visible.length;
  return (
    <View style={{ gap: 8 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {visible.map(({ key, name }) => {
          const on = key === selected;
          return (
            <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onSelect(key)}
              style={{ height: 44, justifyContent: 'center', borderWidth: 1, borderRadius: 6, paddingHorizontal: 12,
                borderColor: on ? c.brand : c.line, backgroundColor: on ? c.tint : c.surface }}>
              <Txt weight="semibold" color={on ? c.brandInk : c.muted}>{name}</Txt>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Button variant="quiet" icon={EyeOff} onPress={() => setEditing(true)}>Hide members</Button>
        {count > 0 && <Txt color={c.muted}>{count} hidden</Txt>}
      </View>
      {editing && (
        <Dialog title="Hide members" onClose={() => setEditing(false)}>
          <Txt color={c.muted}>Tap a name to hide or show it on this phone.</Txt>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button variant="quiet" onPress={() => onHide(people.map((p) => p.name))}>Hide all</Button>
            <Button variant="quiet" onPress={() => onHide([])}>Show all</Button>
          </View>
          <View>
            {people.map(({ key, name }) => {
              const isHidden = hidden.has(name);
              const Icon = isHidden ? EyeOff : Eye;
              return (
                <Pressable key={key} accessibilityRole="switch" accessibilityLabel={`Show ${name}`} accessibilityState={{ checked: !isHidden }}
                  onPress={() => onHide(isHidden ? [...hidden].filter((n) => n !== name) : [...hidden, name])}
                  style={{ minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Icon size={18} color={isHidden ? c.muted : c.brandInk} />
                  <Txt size={16} color={isHidden ? c.muted : c.ink} style={[{ flex: 1 }, isHidden && { textDecorationLine: 'line-through' }]}>{name}</Txt>
                </Pressable>
              );
            })}
          </View>
          <DialogActions><Button onPress={() => setEditing(false)}>Done</Button></DialogActions>
        </Dialog>
      )}
    </View>
  );
}
