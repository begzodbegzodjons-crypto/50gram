"use client";

/**
 * TASK 4: MessageBubble — memoized xabar bubble'i. Reaksiya/javob handler'lari
 * ota tomonda useCallback bilan barqaror — composer'da yozish barcha bubble'larni
 * qayta render QILMAYDI (draft holati Composer ichida yashaydi).
 */
import { memo } from "react";
import { Mic, Paperclip } from "lucide-react";
import { clockTime, dayLabel } from "@/lib/client";
import type { MessageDTO } from "@/lib/types";
import { QUICK } from "./shared";

type Handlers = {
  onReact: (m: MessageDTO, emoji: string) => void;
  onReply: (m: MessageDTO) => void;
  onDelete: (m: MessageDTO) => void;
};

function MessageBubbleInner({
  m, prev, mine, showSender, handlers,
}: {
  m: MessageDTO;
  prev?: MessageDTO;
  mine: boolean;
  showSender: boolean;
  handlers: Handlers;
}) {
  const newDay = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
  return (
    <div key={m.id}>
      {newDay && (
        <div className="my-3 text-center"><span className="rounded-full px-3 py-1 text-[11px] font-semibold" style={{ background: "var(--surface-2)", color: "var(--text-3)" }}>{dayLabel(m.createdAt)}</span></div>
      )}
      <div className={`flex px-1 py-0.5 ${mine ? "justify-end" : "justify-start"}`}>
        <div className={`max-w-[82%] rounded-3xl px-3.5 py-2.5 shadow-sm ${mine ? "grad rounded-br-md text-white" : "rounded-bl-md"}`} style={mine ? undefined : { background: "var(--bubble-in)", border: "1px solid var(--border)" }}>
          {!mine && showSender && <div className="text-[11px] font-bold" style={{ color: "var(--brand)" }}>{m.sender?.name ?? ""}</div>}
          {m.replyPreview && (
            <div className="mb-1 rounded-xl px-2.5 py-1.5 text-xs" style={{ background: mine ? "rgba(255,255,255,.18)" : "var(--surface-2)" }}>
              <b>{m.replyPreview.name}</b><br />{m.replyPreview.body}
            </div>
          )}
          {m.deleted ? (
            <p className="text-[14px] italic opacity-70">Xabar o&apos;chirildi</p>
          ) : m.kind === "image" ? (
            <a href={m.mediaUrl ?? "#"} target="_blank" rel="noreferrer"><img src={m.mediaUrl ?? ""} alt="rasm" loading="lazy" decoding="async" className="max-h-72 rounded-2xl object-cover" /></a>
          ) : m.kind === "video" ? (
            <video src={m.mediaUrl ?? ""} controls preload="metadata" className="max-h-72 rounded-2xl" />
          ) : m.kind === "circle" ? (
            <video src={m.mediaUrl ?? ""} controls preload="metadata" className="h-40 w-40 rounded-full object-cover" />
          ) : m.kind === "voice" ? (
            <span className="flex items-center gap-2"><Mic size={16} /><audio src={m.mediaUrl ?? ""} controls preload="metadata" className="h-9 max-w-[220px]" /></span>
          ) : m.kind === "file" ? (
            <a href={m.mediaUrl ?? "#"} target="_blank" rel="noreferrer" className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl" style={{ background: mine ? "rgba(255,255,255,.2)" : "var(--brand-soft)" }}><Paperclip size={18} /></span>
              <span>
                <span className="block text-sm font-bold">{m.body ?? "fayl"}</span>
                <span className="text-xs opacity-80">Yuklab olish</span>
              </span>
            </a>
          ) : (
            <p className="whitespace-pre-wrap text-[15px] leading-relaxed [overflow-wrap:anywhere]">{m.body}</p>
          )}
          <div className={`mt-1 flex items-center justify-end gap-1.5 text-[11px] ${mine ? "text-white/80" : ""}`} style={mine ? undefined : { color: "var(--text-3)" }}>
            {m.reactions.length > 0 && (
              <span className="flex gap-1">
                {m.reactions.map((r) => (
                  <button key={r.emoji} onClick={() => handlers.onReact(m, r.emoji)} className={`rounded-full px-1.5 ${r.mine ? "ring-1 ring-white/60" : ""}`}>{r.emoji}{r.count > 1 ? r.count : ""}</button>
                ))}
              </span>
            )}
            <span>{clockTime(m.createdAt)}</span>
          </div>
          <div className="mt-1.5 flex gap-1">
            {QUICK.map((e) => (
              <button key={e} onClick={() => handlers.onReact(m, e)} className="rounded-full px-1.5 py-0.5 text-sm transition-transform hover:scale-110" style={{ background: mine ? "rgba(0,0,0,.14)" : "var(--surface-2)" }}>{e}</button>
            ))}
            <button onClick={() => handlers.onReply(m)} className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: mine ? "var(--bubble-act)" : "var(--surface-2)", color: mine ? "var(--on-grad)" : "var(--text-2)" }}>Javob</button>
            {mine && !m.deleted && (
              <button onClick={() => handlers.onDelete(m)} className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: mine ? "var(--bubble-act)" : "var(--surface-2)", color: mine ? "var(--on-grad)" : "var(--text-2)" }}>O&apos;chirish</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export const MessageBubble = memo(MessageBubbleInner);
