"use client";

import type { ReactNode } from "react";

/* count va dot variantlari */
export function Badge({
  count,
  dot,
  tone = "brand",
  max = 99,
  className = "",
}: {
  count?: number;
  dot?: boolean;
  tone?: "brand" | "danger" | "muted";
  max?: number;
  className?: string;
}) {
  const bg = tone === "danger" ? "var(--danger)" : tone === "muted" ? "var(--text-3)" : "var(--brand)";
  if (dot) {
    return <span className={`h-2 w-2 rounded-full ${className}`} style={{ background: bg }} aria-hidden="true" />;
  }
  if (typeof count !== "number" || count <= 0) return null;
  return (
    <span
      className={`grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs font-semibold text-white ${className}`}
      style={{ background: bg }}
      aria-label={String(count)}
    >
      {count > max ? `${max}+` : count}
    </span>
  );
}

export function BadgeText({ children, tone = "brand", className = "" }: { children: ReactNode; tone?: "brand" | "muted"; className?: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${tone === "brand" ? "bg-brand-soft text-brand" : "bg-surface-2 text-text-2"} ${className}`}
    >
      {children}
    </span>
  );
}
