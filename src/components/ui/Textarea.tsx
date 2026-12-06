"use client";

import { useEffect, useId, useRef, type KeyboardEvent, type TextareaHTMLAttributes } from "react";

/* Avtomatik o'sadi, maksimal 6 qator */
const MAX_ROWS = 6;
const LINE = 20; // text-sm line-height
const PAD = 16;

export function Textarea({
  className = "",
  maxRows = MAX_ROWS,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { maxRows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const id = useId();

  function grow() {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, maxRows * LINE + PAD)}px`;
    el.style.overflowY = el.scrollHeight > maxRows * LINE + PAD ? "auto" : "hidden";
  }

  useEffect(grow, [rest.value]);

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    rest.onKeyDown?.(e);
  }

  return (
    <textarea
      id={id}
      ref={ref}
      rows={1}
      onInput={grow}
      onKeyDown={onKeyDown}
      className={`min-h-11 w-full resize-none rounded-md border border-border bg-bg-subtle px-3 py-2 text-sm leading-5 text-text outline-none transition-colors placeholder:text-text-3 focus:border-brand ${className}`}
      style={{ transitionDuration: "var(--fast)" }}
      {...rest}
    />
  );
}
