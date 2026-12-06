"use client";

import { useId, type InputHTMLAttributes, type ReactNode } from "react";

/* Label + hint + xato holati; balandlik 44px */
export function Input({
  label,
  hint,
  error,
  className = "",
  containerClassName = "",
  trailing,
  leading,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  hint?: string;
  error?: string;
  containerClassName?: string;
  trailing?: ReactNode;
  leading?: ReactNode;
}) {
  const id = useId();
  const invalid = Boolean(error);
  return (
    <div className={`flex w-full flex-col gap-1 ${containerClassName}`}>
      {label && (
        <label htmlFor={id} className="text-sm font-medium text-text-2">
          {label}
        </label>
      )}
      <div className="relative">
        {leading && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-text-3">{leading}</span>}
        <input
          id={id}
          aria-invalid={invalid || undefined}
          className={`h-11 w-full rounded-md border bg-bg-subtle text-text outline-none transition-colors placeholder:text-text-3 ${invalid ? "border-danger" : "border-border focus:border-brand focus:ring-1 focus:ring-brand"} ${leading ? "pl-9" : "px-3"}`}
          style={{ transitionDuration: "var(--fast)" }}
          {...rest}
        />
        {trailing && <span className="absolute right-1 top-1/2 -translate-y-1/2">{trailing}</span>}
      </div>
      {(error || hint) && (
        <p className={`text-xs ${invalid ? "text-danger" : "text-text-3"}`}>{error ?? hint}</p>
      )}
    </div>
  );
}
