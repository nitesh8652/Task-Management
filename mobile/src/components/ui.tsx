import * as Linking from 'expo-linking';
import { CircleAlert, type LucideIcon, Trash2, X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, type StyleProp, Text, TextInput, type TextInputProps, type TextProps, type TextStyle, ToastAndroid, View, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';
import { colorOf, initialsOf } from '../lib/people';
import { FONT, useColors } from '../lib/theme';
import type { Person } from '../lib/types';

/** Text in the app's font. Android needs a font name per weight. */
export function Txt({ weight = 'regular', size = 14, color, style, ...props }:
  TextProps & { weight?: keyof typeof FONT; size?: number; color?: string }) {
  const c = useColors();
  return <Text {...props} style={[{ fontFamily: FONT[weight], fontSize: size, lineHeight: size * 1.45, color: color ?? c.ink }, style]} />;
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <Rect width="32" height="32" rx="9" fill="#1f6feb" />
      <Path d="m9 16.5 5 5 9.5-11" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

type ButtonProps = {
  variant?: 'primary' | 'quiet' | 'danger'; icon?: LucideIcon; busy?: boolean; disabled?: boolean;
  onPress: () => void; style?: StyleProp<ViewStyle>; children: string;
};
export function Button({ variant = 'primary', icon: Icon, busy, disabled, onPress, style, children }: ButtonProps) {
  const c = useColors();
  const color = variant === 'quiet' ? c.ink : '#ffffff';
  const background = { primary: c.brand, quiet: c.surface, danger: c.dangerFill }[variant];
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [{
        minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, borderRadius: 6,
        borderWidth: 1, borderColor: variant === 'quiet' ? c.line : background, backgroundColor: background,
        opacity: disabled || busy ? 0.6 : pressed ? 0.8 : 1,
      }, style]}>
      {busy ? <ActivityIndicator size="small" color={color} /> : Icon && <Icon size={16} color={color} />}
      <Txt weight="semibold" color={color}>{children}</Txt>
    </Pressable>
  );
}

export function IconButton({ icon: Icon, label, color, onPress }: { icon: LucideIcon; label: string; color?: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4}
      style={({ pressed }) => ({ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 6, backgroundColor: pressed ? c.tint : undefined })}>
      <Icon size={18} color={color ?? c.muted} />
    </Pressable>
  );
}
export function DeleteButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <IconButton icon={Trash2} label={label} color={useColors().danger} onPress={onPress} />;
}

/** Look of inputs and of buttons that act as one. */
export function useInputStyle(): TextStyle {
  const c = useColors();
  return {
    minHeight: 46, borderWidth: 1, borderColor: c.line, borderRadius: 6, backgroundColor: c.surface,
    paddingHorizontal: 12, paddingVertical: 10, fontFamily: FONT.regular, fontSize: 16, color: c.ink,
  };
}
export function Label({ children }: { children: string }) {
  return <Txt weight="semibold" style={{ marginBottom: 6 }}>{children}</Txt>;
}
export function Field({ label, hint, style, multiline, ...props }: TextInputProps & { label: string; hint?: string }) {
  const c = useColors();
  return (
    <View>
      <Label>{label}</Label>
      <TextInput accessibilityLabel={label} accessibilityHint={hint} placeholderTextColor={c.muted} multiline={multiline}
        style={[useInputStyle(), multiline && { minHeight: 110, maxHeight: 220, textAlignVertical: 'top' }, style]} {...props} />
      {hint && <Txt color={c.muted} style={{ marginTop: 6 }}>{hint}</Txt>}
    </View>
  );
}

export function ErrorMessage({ children, onRetry }: { children?: string | null; onRetry?: () => void }) {
  const c = useColors();
  if (!children) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', gap: 8, borderRadius: 6, backgroundColor: c.dangerTint, paddingHorizontal: 12, paddingVertical: 10 }}>
      <CircleAlert size={16} color={c.danger} style={{ marginTop: 2 }} />
      <Txt color={c.danger} style={{ flex: 1 }}>{children}</Txt>
      {onRetry && (
        <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={12}>
          <Txt weight="semibold" color={c.danger} style={{ textDecorationLine: 'underline' }}>Try again</Txt>
        </Pressable>
      )}
    </View>
  );
}

/** Text that opens a web address in the browser or in the app it belongs to. */
export function ExternalLink({ url, hint, children }: { url: string; hint: string; children: string }) {
  const c = useColors();
  return (
    <Txt accessibilityRole="link" accessibilityHint={hint} weight="semibold" size={15} color={c.brandInk} style={{ textDecorationLine: 'underline' }}
      onPress={() => { Linking.openURL(url).catch(() => ToastAndroid.show('This link could not be opened', ToastAndroid.SHORT)); }}>{children}</Txt>
  );
}

export function Loading() {
  return <ActivityIndicator accessibilityLabel="Loading" size="large" color={useColors().brandInk} style={{ paddingVertical: 80 }} />;
}

export function Empty({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: string }) {
  const c = useColors();
  return (
    <View style={{ alignItems: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: c.line, borderRadius: 8, paddingHorizontal: 24, paddingVertical: 56 }}>
      <Icon size={28} color={c.brandInk} strokeWidth={1.6} />
      <Txt weight="semibold" size={16} style={{ marginTop: 12, textAlign: 'center' }}>{title}</Txt>
      <Txt color={c.muted} style={{ marginTop: 4, textAlign: 'center' }}>{children}</Txt>
    </View>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <Txt accessibilityRole="header" weight="semibold" size={24} style={{ flexShrink: 1 }}>{title}</Txt>
      {children}
    </View>
  );
}

/** A person's initials on their own colour. Their name is always next to it. */
export function Avatar({ user, size = 24 }: { user: Person; size?: number }) {
  const { hex, text } = colorOf(user);
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: hex, alignItems: 'center', justifyContent: 'center' }}>
      <Txt weight="semibold" size={size * 0.4} color={text} allowFontScaling={false}>{initialsOf(user.name)}</Txt>
    </View>
  );
}

/** A person's name in their own colour. Pass children to show something else of theirs, like a task title. */
export function NameTag({ user, children = user.name, lines }: { user: Person; children?: string; lines?: number }) {
  const { hex, text } = colorOf(user);
  return (
    <View style={{ flexShrink: 1, borderRadius: 6, backgroundColor: hex, paddingHorizontal: 6, paddingVertical: 2 }}>
      <Txt weight="semibold" color={text} numberOfLines={lines}>{children}</Txt>
    </View>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const c = useColors();
  return (
    <Modal transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: 'rgba(6,14,27,0.5)' }}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'center', padding: 16 }}>
          <View accessibilityViewIsModal
            style={{ flexShrink: 1, width: '100%', maxWidth: 512, alignSelf: 'center', borderWidth: 1, borderColor: c.line, borderRadius: 12, backgroundColor: c.surface }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 20, paddingRight: 10, paddingTop: 12 }}>
              <Txt accessibilityRole="header" weight="bold" size={18} style={{ flex: 1 }}>{title}</Txt>
              <IconButton icon={X} label="Close" onPress={onClose} />
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 20, gap: 16 }}>
              {children}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

export function DialogActions({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>{children}</View>;
}
