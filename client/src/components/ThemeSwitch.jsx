import { Monitor, Moon, Sun } from 'lucide-react';
import { setTheme, useTheme } from '../lib/theme.js';

const THEMES = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

export function ThemeSwitch() {
  const theme = useTheme();
  return (
    <div role="group" aria-label="Theme" className="flex rounded-lg border border-line bg-canvas p-0.5">
      {THEMES.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={theme === value}
          onClick={() => setTheme(value)}
          className={`flex h-8 flex-auto items-center justify-center gap-1.5 rounded-md border px-1.5 text-xs font-semibold transition-colors ${
            theme === value ? 'border-line bg-surface text-ink' : 'border-transparent text-muted hover:text-ink'}`}
        >
          <Icon className="size-3.5" aria-hidden />{label}
        </button>
      ))}
    </div>
  );
}
