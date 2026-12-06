"use client";

import type { HTMLAttributes, ReactNode } from "react";

/* Surface + border + rounded-md + padding */
export function Card({ className = "", children, ...rest }: HTMLAttributes<HTMLDivElement> & { children?: ReactNode }) {
  return (
    <div className={`rounded-md border border-border bg-surface p-4 ${className}`} {...rest}>
      {children}
    </div>
  );
}
