"use client";

import type { ReactNode } from "react";
import { Avatar, type AvatarSize } from "@/components/ui/Avatar";
import { Icon, type IconName } from "@/components/icons";

/*
 * Avatar + sarlavha + qator osti izohi + o'ng tomon elementi.
 * Uzun matnlar o'z-o'zidan qisqaradi (min-w-0 + truncate).
 */
export function ListItem({
  avatar,
  avatarName,
  avatarSrc,
  avatarSize = 42,
  online,
  title,
  subtitle,
  trailing,
  leadingIcon,
  active,
  danger,
  onClick,
  onContextMenu,
  onTouchStart,
  onTouchEnd,
  onTouchMove,
  className = "",
  as = "button",
}: {
  avatar?: ReactNode;
  avatarName?: string;
  avatarSrc?: string | null;
  avatarSize?: AvatarSize;
  online?: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  leadingIcon?: IconName;
  active?: boolean;
  danger?: boolean;
  onClick?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  onTouchStart?: (e: React.TouchEvent) => void;
  onTouchEnd?: (e: React.TouchEvent) => void;
  onTouchMove?: (e: React.TouchEvent) => void;
  className?: string;
  as?: "button" | "div";
}) {
  const inner = (
    <>
      {avatar ??
        (avatarName ? (
          <Avatar name={avatarName} src={avatarSrc} size={avatarSize} online={online} />
        ) : leadingIcon ? (
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-2 text-text-2">
            <Icon name={leadingIcon} size={20} />
          </span>
        ) : null)}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className={`min-w-0 flex-1 truncate text-base font-medium ${danger ? "text-danger" : ""}`}>{title}</span>
        </span>
        {subtitle != null && (
          <span className="mt-0.5 flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-sm text-text-2">{subtitle}</span>
          </span>
        )}
      </span>
      {trailing && <span className="flex shrink-0 items-center gap-1">{trailing}</span>}
    </>
  );
  const base = `flex w-full items-center gap-3 px-3 text-left transition-colors ${active ? "bg-brand-soft" : "hover:bg-surface-2"} ${className}`;
  if (as === "div") {
    return (
      <div className={base} onClick={onClick} onContextMenu={onContextMenu}>
        {inner}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={`${base} min-h-11 disabled:pointer-events-none disabled:opacity-50`}
      onClick={onClick}
      onContextMenu={onContextMenu}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchMove={onTouchMove}
      style={{ transitionDuration: "var(--fast)", transitionTimingFunction: "var(--ease)" }}
    >
      {inner}
    </button>
  );
}
