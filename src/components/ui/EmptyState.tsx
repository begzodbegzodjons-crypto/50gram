"use client";

import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";

/* Ikonka + bitta qator + bitta amal */
export function EmptyState({
  icon = "sparkle",
  title,
  hint,
  action,
}: {
  icon?: IconName;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-lg bg-surface-2 text-brand">
        <Icon name={icon} size={24} />
      </span>
      <div>
        <p className="text-lg font-semibold">{title}</p>
        {hint && <p className="mt-1 max-w-sm text-sm text-text-2">{hint}</p>}
      </div>
      {action}
    </div>
  );
}
