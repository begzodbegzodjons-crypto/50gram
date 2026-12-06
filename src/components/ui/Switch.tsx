"use client";

/* 44px tegish maydoni bilan switch */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full disabled:opacity-50"
    >
      <span
        className="relative block h-6 w-11 rounded-full transition-colors"
        style={{
          background: checked ? "var(--brand)" : "color-mix(in srgb, var(--text) 18%, transparent)",
          transitionDuration: "var(--fast)",
        }}
      >
        <span
          className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-[var(--shadow-sm)] transition-all"
          style={{ left: checked ? 22 : 2, transitionDuration: "var(--fast)", transitionTimingFunction: "var(--ease)" }}
        />
      </span>
    </button>
  );
}
