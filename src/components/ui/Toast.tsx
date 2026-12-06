"use client";

import { useEffect } from "react";
import { Icon } from "@/components/icons";

export type ToastKind = "ok" | "err" | "info";
export type ToastItem = { id: number; text: string; kind?: ToastKind; actionLabel?: string; onAction?: () => void };

/*
 * Desktopda tepada, mobilda pastda; 4 soniyadan keyin o'chadi.
 * role="status" + aria-live="polite".
 */
export function Toast({ toast, onDismiss }: { toast: ToastItem; onDismiss?: (id: number) => void }) {
  useEffect(() => {
    const t = setTimeout(() => onDismiss?.(toast.id), 4000);
    return () => clearTimeout(t);
  }, [toast.id, onDismiss]);

  const err = toast.kind === "err";
  const ok = toast.kind === "ok";
  return (
    <div
      role="status"
      aria-live="polite"
      onClick={() => onDismiss?.(toast.id)}
      className="pop pointer-events-auto flex w-full max-w-sm cursor-pointer items-center gap-3 rounded-md border bg-surface px-4 py-3 text-sm shadow-md"
      style={{ borderColor: err ? "color-mix(in srgb, var(--danger) 45%, transparent)" : "var(--border)" }}
    >
      <span
        className="grid h-7 w-7 shrink-0 place-items-center rounded-full"
        style={{
          background: err ? "var(--danger-soft)" : ok ? "var(--brand-soft)" : "var(--surface-2)",
          color: err ? "var(--danger)" : ok ? "var(--brand)" : "var(--text-2)",
        }}
      >
        <Icon name={err ? "close" : ok ? "check" : "bell"} size={15} />
      </span>
      <span className="min-w-0 flex-1 font-medium">{toast.text}</span>
      {toast.actionLabel && toast.onAction && (
        <button
          onClick={() => { toast.onAction?.(); onDismiss?.(toast.id); }}
          className="min-h-11 shrink-0 t-label font-medium text-brand md:min-h-0"
        >
          {toast.actionLabel}
        </button>
      )}
    </div>
  );
}

/* Viewport: mobil — past, desktop — tepa */
export function ToastViewport({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss?: (id: number) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-4 z-90 flex flex-col items-center gap-2 px-4 md:bottom-auto md:top-4"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
