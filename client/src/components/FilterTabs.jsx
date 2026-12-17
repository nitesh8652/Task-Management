/** Row of filter buttons. Counts may follow later, when they are loaded. options: [{ value, label, count }] */
export function FilterTabs({ label, value, options, onChange }) {
  return (
    <div role="group" aria-label={label}
      className="flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-lg border border-line bg-surface p-1 [scrollbar-width:none]">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`h-8 shrink-0 rounded-md px-2 text-sm font-semibold -outline-offset-2 transition-colors sm:px-3 ${
            value === option.value ? 'bg-tint text-brand-ink' : 'text-muted hover:text-ink'}`}
        >
          {option.label}
          {option.count != null && <span className="ml-1 font-medium tabular-nums sm:ml-1.5">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}
