"use client";

import { useRef, type ReactNode } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { useDialog } from "@/components/ui/dialog";

/*
 * Mobil (767px gacha) — pastdan chiqadigan sheet; desktopda — markazda modal.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDialog(open, onClose, ref);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 backdrop-blur-sm md:items-center md:p-6"
      style={{ transitionDuration: "var(--normal)" }}
      onClick={onClose}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="rise flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-lg border border-border bg-surface shadow-[var(--shadow-lg)] outline-none md:rounded-lg"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {title && (
          <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-3">
            <h3 className="text-lg font-semibold">{title}</h3>
            <IconButton icon="close" label="Yopish" onClick={onClose} />
          </div>
        )}
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex justify-end gap-2 border-t border-border px-5 py-3" style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
