import { usePathname, useRouter } from 'expo-router';
import { ClipboardCheck, Inbox, KeyRound, LayoutList, ListChecks, LogOut, type LucideIcon, Menu as MenuIcon, NotebookPen, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colorOf } from '../lib/people';
import { useSession, useUser } from '../lib/session';
import { useColors } from '../lib/theme';
import { useSubmit } from '../lib/useSubmit';
import { ChangePassword } from './ChangePassword';
import { ThemeSwitch } from './ThemeSwitch';
import { Avatar, IconButton, Logo, NameTag, Txt } from './ui';

const LINKS = [
  { to: '/', label: 'My tasks', icon: ListChecks },
  { to: '/all', label: 'All tasks', icon: LayoutList },
  { to: '/chores', label: 'Chores', icon: ClipboardCheck },
  { to: '/inbox', label: 'Inbox', icon: Inbox },
  { to: '/notes', label: 'My notes', icon: NotebookPen },
] as const;

function Brand() {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Logo /><Txt weight="bold" size={18}>Tasks</Txt></View>;
}

function UnreadBadge({ unread }: { unread: number }) {
  const c = useColors();
  if (!unread) return null;
  return (
    <View accessibilityLabel={`${unread} unread`} style={{ borderRadius: 99, backgroundColor: c.brand, paddingHorizontal: 7, paddingVertical: 1 }}>
      <Txt weight="semibold" size={12} color="#ffffff">{unread}</Txt>
    </View>
  );
}

function Item({ icon: Icon, label, active, disabled, onPress, children }:
  { icon: LucideIcon; label: string; active?: boolean; disabled?: boolean; onPress: () => void; children?: React.ReactNode }) {
  const c = useColors();
  const color = active ? c.brandInk : c.muted;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active, disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 6, paddingHorizontal: 12,
        opacity: disabled ? 0.6 : 1, backgroundColor: active || pressed ? c.tint : undefined })}>
      <Icon size={18} color={color} />
      <Txt weight="semibold" size={15} color={color} style={{ flex: 1 }}>{label}</Txt>
      {children}
    </Pressable>
  );
}

function Drawer({ unread, onClose, onChangePassword }: { unread: number; onClose: () => void; onChangePassword: () => void }) {
  const c = useColors();
  const user = useUser();
  const { logout } = useSession();
  const { submit, busy } = useSubmit(logout);
  const path = usePathname();
  const router = useRouter();
  const width = Math.min(288, useWindowDimensions().width * 0.85);
  const x = useRef(new Animated.Value(-width)).current;
  useEffect(() => { Animated.timing(x, { toValue: 0, duration: 180, useNativeDriver: true }).start(); }, [x]);

  return (
    <Modal transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(6,14,27,0.5)' }}>
        <Pressable accessibilityLabel="Close menu" onPress={onClose} style={{ position: 'absolute', inset: 0 }} />
        <Animated.View style={{ width, flex: 1, backgroundColor: c.surface, borderRightWidth: 1, borderColor: c.line, transform: [{ translateX: x }] }}>
          <SafeAreaView edges={['top', 'bottom', 'left']} style={{ flex: 1 }}>
            <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 8 }}>
              <Brand /><IconButton icon={X} label="Close menu" onPress={onClose} />
            </View>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: 4 }}>
              {LINKS.map(({ to, label, icon }) => (
                <Item key={to} icon={icon} label={label} active={path === to} onPress={() => { onClose(); router.navigate(to); }}>
                  {to === '/inbox' && <UnreadBadge unread={unread} />}
                </Item>
              ))}
            </ScrollView>
            <View style={{ padding: 12, gap: 8 }}>
              <Item icon={KeyRound} label="Change password" onPress={onChangePassword} />
              <Item icon={LogOut} label={busy ? 'Logging out…' : 'Log out'} disabled={busy} onPress={submit} />
              <ThemeSwitch />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8 }}>
                <Avatar user={user} size={36} />
                <View style={{ flex: 1, alignItems: 'flex-start' }}>
                  <NameTag user={user} lines={1} />
                  <Txt size={12} color={c.muted} numberOfLines={1}>{user.email ?? 'No email'}</Txt>
                  <Txt size={12} color={c.muted} numberOfLines={2}>{colorOf(user).label}</Txt>
                </View>
              </View>
            </View>
          </SafeAreaView>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** The bar at the top, and the menu that slides in from it. */
export function Menu({ unread }: { unread: number }) {
  const c = useColors();
  const [open, setOpen] = useState<'menu' | 'password' | null>(null);
  const close = () => setOpen(null);
  return (
    <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: c.line, backgroundColor: c.surface }}>
      <Pressable accessibilityRole="button" accessibilityLabel={unread ? `Open menu, ${unread} unread` : 'Open menu'} onPress={() => setOpen('menu')}
        style={{ height: 44, minWidth: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10 }}>
        <MenuIcon size={20} color={c.muted} /><UnreadBadge unread={unread} />
      </Pressable>
      <Brand />
      {open === 'menu' && <Drawer unread={unread} onClose={close} onChangePassword={() => setOpen('password')} />}
      {open === 'password' && <ChangePassword onClose={close} />}
    </View>
  );
}
