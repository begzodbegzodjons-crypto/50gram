"use client";

import { useRef, type ReactNode } from "react";
import { IconButton } from "@/components/ui/IconButton";
import { useDialog } from "@/components/ui/dialog";

/* Markazda turuvchi modal: max-w-lg, ichki scroll, backdrop va Escape yopadi */
export function Modal({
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
      className="fixed inset-0 z-80 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{ maxHeight: "86dvh" }}
        className="rise flex w-full max-w-lg flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-lg outline-none"
      >
        {title && (
          <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-3">
            <h3 className="text-lg font-semibold">{title}</h3>
            <IconButton icon="close" label="Yopish" onClick={onClose} />
          </div>
        )}
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>
        )}
      </div>
    </div>
  );
}
