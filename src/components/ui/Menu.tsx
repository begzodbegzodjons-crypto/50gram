"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";

export type MenuItemSpec = {
  icon?: IconName;
  label: string;
  danger?: boolean;
  onClick: () => void;
};

/*
 * Collision-aware dropdown: trigger atrofidagi joy yetmasa — panel yuqoriga suriladi
 * va ekran chetlaridan qaytariladi. Maksimal kenglik: calc(100vw - 32px).
 * Escape, tashqariga bosish yoki element tanlash — yopiladi, fokus trigger'ga qaytadi.
 *
 * Foydalanish:
 *   <Menu items={[...]} label="Amallar">
 *     {(open) => <IconButton icon="more" label="Amallar" onClick={open} />}
 *   </Menu>
 */
export function Menu({
  items,
  label,
  align = "end",
  children,
}: {
  items: MenuItemSpec[];
  label?: string;
  align?: "start" | "end";
  children?: ReactNode | ((open: () => void) => ReactNode);
}) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerEl = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);

  function openMenu() {
    const a = anchorRef.current?.querySelector("button, [role='button'], a") as HTMLElement | null;
    if (a) triggerEl.current = a;
    setOpen(true);
  }

  useLayoutEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const a = anchorRef.current;
    if (!panel || !a) return;
    const r = a.getBoundingClientRect();
    const width = panel.offsetWidth || 240;
    let left = align === "end" ? r.right - width : r.left;
    left = Math.max(16, Math.min(left, window.innerWidth - width - 16));
    const below = r.bottom + 8;
    const flip = below + panel.offsetHeight > window.innerHeight - 8;
    const top = flip ? Math.max(8, r.top - panel.offsetHeight - 8) : below;
    panel.style.top = `${top}px`;
    panel.style.left = `${left}px`;
    panel.querySelector<HTMLElement>("button")?.focus();
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (!anchorRef.current?.contains(t) && !panelRef.current?.contains(t)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        triggerEl.current?.focus();
      }
    }
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={anchorRef} className="relative inline-flex">
      {typeof children === "function" ? children(openMenu) : children}
      {open && (
        <div
          ref={panelRef}
          role="menu"
          aria-label={label}
          tabIndex={-1}
          className="pop fixed z-[85] flex flex-col overflow-hidden rounded-md border border-border bg-surface py-1 shadow-[var(--shadow-md)] outline-none"
          style={{ minWidth: 200, maxWidth: "calc(100vw - 32px)" }}
        >
          {items.map((m) => (
            <button
              key={m.label}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                m.onClick();
              }}
              className={`flex min-h-11 w-full items-center gap-2.5 px-4 text-left text-sm font-medium transition-colors hover:bg-surface-2 ${m.danger ? "text-danger" : "text-text"}`}
              style={{ transitionDuration: "var(--fast)" }}
            >
              {m.icon && <Icon name={m.icon} size={16} />}
              {m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
