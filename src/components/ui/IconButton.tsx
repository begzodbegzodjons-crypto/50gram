"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";

/* Har doim 44x44 tegish maydoni, ikonka 20px markazda */
export function IconButton({
  icon,
  label,
  className = "",
  children,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  icon?: IconName;
  label: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-text-2 transition-colors hover:bg-surface-2 hover:text-text disabled:pointer-events-none disabled:opacity-50 ${className}`}
      style={{ transitionDuration: "var(--fast)", transitionTimingFunction: "var(--ease)" }}
      {...rest}
    >
      {icon ? <Icon name={icon} size={20} /> : children}
    </button>
  );
}
