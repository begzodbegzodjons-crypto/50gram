"use client";

/**
 * TASK 4 (perf): ChatRow — memoized chat qatori. Ota komponent qayta render
 * bo'lganda ham props o'zgarmagan qatorlar DOM'da yangilanmaydi.
 */
import { memo } from "react";
import { clockTime } from "@/lib/client";
import type { ChatDTO } from "@/lib/types";
import { PAvatar, previewOf } from "./shared";

function ChatRowInner({ chat, active, onOpen }: { chat: ChatDTO; active: boolean; onOpen: (id: string) => void }) {
  const name = chat.type === "direct" ? chat.peer?.name ?? chat.title : chat.title ?? "Chat";
  const last = chat.lastMessage;
  return (
    <button
      onClick={() => onOpen(chat.id)}
      className={`flex min-w-0 w-full items-center gap-3 rounded-2xl px-2 py-3 text-left transition-colors ${active ? "bg-violet-50" : "hover:bg-surface-2"}`}
      style={active ? { background: "var(--brand-soft)" } : undefined}
    >
      <PAvatar name={name} src={chat.avatarUrl ?? (chat.type === "direct" ? chat.peer?.avatarUrl : null)} size={44} online={chat.type === "direct" && chat.peer?.status === "online"} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-[15px] font-bold" style={{ color: "var(--text)" }}>
            {name}{chat.type === "channel" ? " 📢" : chat.type === "group" ? " 👥" : ""}
          </span>
          <span className="shrink-0 text-[11px]" style={{ color: "var(--text-3)" }}>{chat.lastMessageAt ? clockTime(chat.lastMessageAt) : ""}</span>
        </span>
        <span className="mt-0.5 block truncate text-[13px]" style={{ color: "var(--text-2)" }}>
          {chat.typing ? <i style={{ color: "var(--brand)" }}>yozmoqda…</i> : previewOf(last)}
        </span>
      </span>
      {chat.unread > 0 && <span className="grad grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-[11px] font-bold text-white">{chat.unread}</span>}
    </button>
  );
}

export const ChatRow = memo(ChatRowInner);
