import { Monitor, Moon, Sun } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { setTheme, useColors, useTheme } from '../lib/theme';
import { Txt } from './ui';

const THEMES = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
] as const;

export function ThemeSwitch() {
  const c = useColors();
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', borderWidth: 1, borderColor: c.line, borderRadius: 8, backgroundColor: c.canvas, padding: 2 }}>
      {THEMES.map(({ value, label, icon: Icon }) => {
        const on = theme === value;
        return (
          <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setTheme(value)}
            style={{ flexGrow: 1, height: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6,
              borderRadius: 6, borderWidth: 1, borderColor: on ? c.line : 'transparent', backgroundColor: on ? c.surface : undefined }}>
            <Icon size={14} color={on ? c.ink : c.muted} />
            <Txt weight="semibold" size={12} color={on ? c.ink : c.muted}>{label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}
