"use client";

import { memo } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Icon, type IconName } from "@/components/icons";

/*
 * TASK 2 — ChatRow: 72px qator (WhatsApp ro'yxat qatori).
 * chap: Avatar 48 · o'rta (min-w-0): 1-qator = nom .t-name + vaqt .t-micro --text-3 o'ngda
 *                                  2-qator = oldindan ko'rinish .t-label --text-2 + Badge/mute
 * hover: --bg-subtle · desktopda tanlangan: --bg-subtle + 3px --brand chap chiziq
 */
export const ChatRow = memo(function ChatRow({
  name,
  src,
  online,
  time,
  preview,
  previewIcon,
  unread,
  muted,
  pinned,
  selected,
  onClick,
  onContextMenu,
  onTouchStart,
  onTouchEnd,
  onTouchMove,
  leading,
  className = "",
}: {
  name: string;
  src?: string | null;
  online?: boolean;
  time?: string;
  preview?: string;
  previewIcon?: IconName;
  unread?: number;
  muted?: boolean;
  pinned?: boolean;
  selected?: boolean;
  onClick?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  onTouchStart?: (e: React.TouchEvent) => void;
  onTouchEnd?: (e: React.TouchEvent) => void;
  onTouchMove?: (e: React.TouchEvent) => void;
  leading?: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onContextMenu={onContextMenu}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchMove={onTouchMove}
      className={`relative flex h-[72px] w-full items-center gap-3 px-3 text-left transition-colors hover:bg-bg-subtle ${className}`}
      style={{
        background: selected ? "var(--bg-subtle)" : undefined,
        transitionDuration: "var(--fast)",
        transitionTimingFunction: "var(--ease)",
      }}
      aria-label={name}
    >
      {selected && <span className="absolute inset-y-1 left-0 w-[3px] rounded-full bg-brand" aria-hidden="true" />}
      {leading ?? <Avatar name={name} src={src} size={48} online={online} />}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate t-name">{name}</span>
          {pinned && <Icon name="pin" size={12} className="shrink-0 text-text-3" />}
          {time && <span className="shrink-0 t-micro text-text-3">{time}</span>}
        </span>
        <span className="mt-0.5 flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate t-label text-text-2">
            {previewIcon && <Icon name={previewIcon} size={12} className="mr-1 inline-block align-middle text-text-3" />}
            {preview}
          </span>
          {muted && <Icon name="mute" size={14} className="shrink-0 text-text-3" />}
          {!muted && typeof unread === "number" && unread > 0 && <Badge count={unread} className="shrink-0" />}
        </span>
      </span>
    </button>
  );
});
