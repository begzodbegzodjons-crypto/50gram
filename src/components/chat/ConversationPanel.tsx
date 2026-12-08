"use client";

/**
 * TASK 4: ConversationPanel — header + xabarlar + javob paneli + yozib olish
 * + kompozitor. Bu komponent faol suhbatni chizadi; chat ro'yxati holati bilan
 * aloqasi yo'q (ro'yxat faqat alohida ChatListPanel qayta render bo'ladi).
 */
import { X, ChevronLeft } from "lucide-react";
import { clockTime } from "@/lib/client";
import type { ChatDTO, MessageDTO } from "@/lib/types";
import { CallButtons } from "./CallButtons";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { VoiceRecorder } from "./VoiceRecorder";
import { PAvatar, previewOf } from "./shared";

export function ConversationPanel({
  chat, messages, myId, typing, isThreadRoute, sending, uploading, voiceMode, recSec, replyTo,
  onBack, handlers, onLoadOlder, onSend, onTyping, onPickFile, onStartRec, onStopRec, onClearReply, onCallError,
}: {
  chat: ChatDTO;
  messages: MessageDTO[];
  myId: string;
  typing: boolean;
  isThreadRoute: boolean;
  sending: boolean;
  uploading: boolean;
  voiceMode: null | "voice" | "circle";
  recSec: number;
  replyTo: MessageDTO | null;
  onBack: () => void;
  handlers: { onReact: (m: MessageDTO, emoji: string) => void; onReply: (m: MessageDTO) => void; onDelete: (m: MessageDTO) => void };
  onLoadOlder?: () => Promise<void>;
  onSend: (text: string, extra: Partial<{ kind: string; mediaUrl: string }>) => void;
  onTyping: () => void;
  onPickFile: (f: File | undefined, kind: "image" | "file") => void;
  onStartRec: (kind: "voice" | "circle") => void;
  onStopRec: (sendIt: boolean) => void;
  onClearReply: () => void;
  onCallError: () => void;
}) {
  const name = chat.type === "direct" ? chat.peer?.name ?? chat.title : chat.title ?? "Chat";
  const peer = chat.type === "direct" ? chat.peer : null;

  return (
    <div className="flex min-h-[420px] min-w-0 flex-col overflow-hidden rounded-[28px] bg-surface shadow-sm lg:min-h-[620px]" style={{ border: "1px solid var(--border)" }}>
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3" style={{ borderBottom: "1px solid var(--border)" }}>
        {isThreadRoute && (
          <button onClick={onBack} className="grid h-10 w-10 place-items-center rounded-full lg:hidden" style={{ color: "var(--text-2)" }} aria-label="Orqaga">
            <ChevronLeft size={22} />
          </button>
        )}
        <PAvatar name={name} src={chat.avatarUrl ?? (chat.type === "direct" ? chat.peer?.avatarUrl : null)} size={44} online={chat.type === "direct" && chat.peer?.status === "online"} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-bold" style={{ color: "var(--text)" }}>{name}</div>
          <div className="text-xs" style={{ color: chat.type === "direct" && chat.peer?.status === "online" ? "var(--online)" : "var(--text-3)" }}>
            {typing ? <i>yozmoqda…</i> : chat.type === "direct" ? (chat.peer?.status === "online" ? "● onlayn" : `${chat.peer?.lastSeen ? "oxirgi faollik " + clockTime(chat.peer.lastSeen) : chat.about ?? "shaxsiy chat"}`) : `${chat.membersCount} a'zo`}
          </div>
        </div>
        {peer && <CallButtons peer={peer} onError={onCallError} />}
      </div>

      {/* Xabarlar */}
      <MessageList messages={messages} chatType={chat.type} myId={myId} typing={typing} handlers={handlers} onLoadOlder={onLoadOlder} />

      {/* Javob paneli */}
      {replyTo && (
        <div className="flex items-center justify-between px-4 py-2 text-sm" style={{ background: "var(--brand-soft)", color: "var(--text)" }}>
          <span className="truncate"><b>Javob:</b> {previewOf(replyTo)}</span>
          <button aria-label="Javobni yopish" onClick={onClearReply}><X size={16} /></button>
        </div>
      )}

      {/* Yozib olish paneli */}
      {voiceMode && <VoiceRecorder mode={voiceMode} seconds={recSec} onStop={onStopRec} />}

      {/* Kompozitor */}
      <Composer sending={sending} uploading={uploading} onSend={onSend} onTyping={onTyping} onPickFile={onPickFile} onStartRec={onStartRec} />
    </div>
  );
}
