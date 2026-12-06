"use client";

import type { ReactNode } from "react";

/* Guruhlarni ajratib ko'rsatuvchi kichik uppercase yorliq */
export function SectionHeader({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 pb-1 pt-4">
      <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-text-3">{children}</h2>
      {action}
    </div>
  );
}
