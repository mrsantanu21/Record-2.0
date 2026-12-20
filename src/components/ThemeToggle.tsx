import { useTheme, type ThemeMode } from '../context/ThemeContext';

const MODES: Array<{ value: ThemeMode; label: string; icon: string }> = [
  { value: 'light', label: 'Light', icon: 'light_mode' },
  { value: 'dark', label: 'Dark', icon: 'dark_mode' },
  { value: 'system', label: 'System', icon: 'desktop_windows' },
];

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme } = useTheme();

  return (
    <div
      role="group"
      aria-label="Theme preference"
      className="inline-flex items-center rounded-full bg-surface-subtle border border-border p-0.5"
    >
      {MODES.map((m) => {
        const active = theme === m.value;
        return (
          <button
            key={m.value}
            type="button"
            onClick={() => setTheme(m.value)}
            aria-pressed={active}
            title={`${m.label} theme`}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-label-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              active
                ? 'bg-surface text-primary-text shadow-sm'
                : 'text-secondary-text hover:text-primary-text'
            }`}
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              {m.icon}
            </span>
            {!compact && <span className="hidden sm:inline">{m.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
