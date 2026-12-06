"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";

export type ContextMenuItem = {
  icon?: IconName;
  label: string;
  onClick: () => void;
  danger?: boolean;
};

/*
 * TASK 2 — ContextMenu: mobil long-press, desktop right-click.
 * max-width calc(100vw - 32px) (JS clamp bilan) · item min 44px
 * danger elementlar OXIRIDA, --danger rang, oldida ajratgich
 */
export function ContextMenu({
  position,
  items,
  title,
  onClose,
}: {
  position: { x: number; y: number } | null;
  items: ContextMenuItem[];
  title?: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!position || !ref.current) return;
    const el = ref.current;
    const W = el.offsetWidth || 220;
    const H = el.offsetHeight || items.length * 44 + 16;
    const left = Math.max(16, Math.min(position.x, window.innerWidth - W - 16));
    const top = Math.max(8, Math.min(position.y, window.innerHeight - H - 8));
    setPlaced({ top, left });
  }, [position, items.length]);

  useEffect(() => {
    if (!position) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [position, onClose]);

  if (!position || !placed) {
    // o'lchash uchun ko'rinmas render
    return position ? (
      <div ref={ref} className="fixed left-[-9999px] top-0 flex flex-col" style={{ minWidth: 220 }}>
        {renderItems(items)}
      </div>
    ) : null;
  }

  return (
    <>
      <div className="fixed inset-0 z-[80]" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div
        ref={ref}
        role="menu"
        className="pop fixed z-[85] flex flex-col overflow-hidden rounded-md border border-border bg-surface py-1 shadow-[var(--shadow-md)]"
        style={{ top: placed.top, left: placed.left, minWidth: 220, maxWidth: "calc(100vw - 32px)" }}
      >
        {title && <p className="max-w-full truncate border-b border-border px-4 py-2 t-label font-medium text-text-2">{title}</p>}
        {renderItems(items)}
      </div>
    </>
  );
}

function renderItems(items: ContextMenuItem[]): ReactNode[] {
  const safe = items.filter((i) => i.onClick);
  const normal = safe.filter((i) => !i.danger);
  const danger = safe.filter((i) => i.danger);
  const out: ReactNode[] = [];
  normal.forEach((m) => out.push(itemEl(m, `${m.label}`)));
  if (danger.length > 0 && normal.length > 0) {
    out.push(<div key="sep" className="my-1 border-t border-border" />);
  }
  danger.forEach((m) => out.push(itemEl(m, `${m.label}`)));
  return out;
}

function itemEl(m: ContextMenuItem, key: string) {
  return (
    <button
      key={key}
      role="menuitem"
      onClick={() => m.onClick()}
      className={`flex min-h-11 w-full items-center gap-2.5 px-4 text-left t-label font-medium transition-colors hover:bg-bg-subtle ${m.danger ? "text-danger" : "text-text"}`}
      style={{ transitionDuration: "var(--fast)" }}
    >
      {m.icon && <Icon name={m.icon} size={16} />}
      {m.label}
    </button>
  );
}
