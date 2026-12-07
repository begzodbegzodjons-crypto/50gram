"use client";

/* Underline uslubi; to'lib ketsa gorizontal scroll */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className = "",
}: {
  tabs: { value: T; label: string; badge?: number }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={`no-bar flex max-w-full gap-1 overflow-x-auto border-b border-border ${className}`}
    >
      {tabs.map((t) => {
        const on = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.value)}
            className={`relative flex min-h-11 shrink-0 items-center gap-1.5 px-3 text-sm font-semibold transition-colors ${on ? "text-text" : "text-text-3 hover:text-text-2"}`}
            style={{ transitionDuration: "var(--fast)" }}
          >
            {t.label}
            {typeof t.badge === "number" && t.badge > 0 && (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-brand-soft px-1 text-xs text-brand">{t.badge}</span>
            )}
            {on && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand" />}
          </button>
        );
      })}
    </div>
  );
}
