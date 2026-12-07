"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

/* O'lchamlar: sm 36px | md 44px | lg 52px — har doim 44px minimal tegish uchun md standart */
const SIZES: Record<ButtonSize, string> = {
  sm: "h-9 gap-1.5 px-3 text-sm",
  md: "h-11 gap-2 px-4 text-sm",
  lg: "h-13 gap-2 px-6 text-base",
};

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-brand text-accent-ink border border-transparent hover:bg-brand-hover",
  secondary: "bg-surface-2 text-text border border-border hover:bg-surface-3",
  ghost: "bg-transparent text-text border border-transparent hover:bg-surface-2",
  danger: "bg-transparent text-danger border border-danger/40 bg-danger-soft hover:border-danger",
};

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; children?: ReactNode }) {
  return (
    <button
      className={`inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-md font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50 ${SIZES[size]} ${VARIANTS[variant]} ${className}`}
      style={{ transitionDuration: "var(--fast)", transitionTimingFunction: "var(--ease)" }}
      {...rest}
    >
      {children}
    </button>
  );
}
