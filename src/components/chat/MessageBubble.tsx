"use client";

import { useState } from "react";
import {
  BadgeCheck,
  Check,
  CheckCheck,
  Download,
  FileText,
  Music2,
  Reply,
  SmilePlus,
  Trash2,
} from "lucide-react";
import type { MessageView } from "@/lib/data";
import { Avatar } from "@/components/Avatar";
import { REACTION_SET } from "@/lib/constants";
import { fmtBytes, fmtTime } from "@/lib/format";
import { reaksiyaAlmashtirishAction, xabarniOchirishAction } from "@/lib/actions";

function renderText(body: string) {
  const parts = body.split(/(https?:\/\/[^\s]+|@[a-zA-Z0-9_]+)/g);
  return parts.map((part, index) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a key={index} href={part} target="_blank" rel="noreferrer" className="underline decoration-1 underline-offset-2">
          {part}
        </a>
      );
    }
    if (/^@[a-zA-Z0-9_]+$/.test(part)) {
      return <span key={index} className="font-semibold opacity-95">{part}</span>;
    }
    return <span key={index}>{part}</span>;
  });
}

export function ReceiptCard({ meta }: { meta: Record<string, string | number | boolean> | null }) {
  const bank = String(meta?.bank ?? "Xazna");
  const rows: Array<[string, string]> = [
    ["Jo'natuvchi", String(meta?.sender ?? "—")],
    ["Karta", String(meta?.senderCard ?? "—")],
    ["Oluvchi", String(meta?.receiver ?? "—")],
    ["Karta", String(meta?.receiverCard ?? "—")],
    ["Summa", String(meta?.amount ?? "—")],
    ["Komissiya", String(meta?.commission ?? "—")],
    ["To'lov summasi", String(meta?.total ?? "—")],
    ["Hujjat ID", String(meta?.txId ?? "—")],
    ["Sana", String(meta?.date ?? "—")],
  ];
  return (
    <div className="w-full max-w-[340px] overflow-hidden rounded-xl bg-[#f6f7f2] text-[#1e2a35] shadow-sm">
      <div className="flex items-center gap-2 border-b border-black/10 px-3.5 py-2.5">
        <span className="grid h-6 w-6 place-items-center rounded-md bg-[#0f9d58] text-[13px] font-black text-white">X</span>
        <span className="text-[17px] font-extrabold lowercase tracking-tight" style={{ fontFamily: "var(--font-display)" }}>
          {bank}
        </span>
      </div>
      <div className="px-3.5 pb-3 pt-2">
        <div className="mb-2 text-center text-[9px] font-bold uppercase tracking-[0.14em] text-[#5b6b78]">
          {String(meta?.docTitle ?? "O'TKAZMA KVITANSIYASI")}
        </div>
        <div className="space-y-[3px]">
          {rows.map(([label, value], index) => (
            <div
              key={`${label}-${index}`}
              className="flex items-start justify-between gap-3 border-b border-dashed border-black/10 py-[2px] text-[9.5px] leading-tight last:border-0"
            >
              <span className="text-[#6a7b88]">{label}</span>
              <span className="text-right font-semibold">{value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function MessageBubble({
  message,
  isGroup,
  showAuthor,
  onReply,
  onOpenImage,
  searchTerm,
}: {
  message: MessageView;
  isGroup: boolean;
  showAuthor: boolean;
  onReply: (message: MessageView) => void;
  onOpenImage: (url: string) => void;
  searchTerm?: string;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);

  if (message.kind === "tizim") {
    return (
      <div className="my-2 flex justify-center">
        <span className="divider-label flex items-center gap-1.5">
          {message.body}
          <span style={{ opacity: 0.6 }}>{fmtTime(message.createdAt)}</span>
        </span>
      </div>
    );
  }

  const own = message.own;
  const media = message.mediaUrl;
  const highlighted =
    !!searchTerm && searchTerm.length > 0 && message.body.toLowerCase().includes(searchTerm.toLowerCase());

  return (
    <div
      id={`xabar-${message.id}`}
      className={`msg-row group ${own ? "flex-row-reverse" : ""}`}
      style={{ marginBottom: "var(--msg-gap)" }}
    >
      {isGroup && showAuthor ? (
        <Avatar emoji={message.senderEmoji} color={message.senderColor} size={30} label={message.senderName} />
      ) : (
        <span style={{ width: isGroup ? 30 : 0, flexShrink: 0 }} />
      )}

      <div className={`flex min-w-0 max-w-full flex-col ${own ? "items-end" : "items-start"}`}>
        {isGroup && showAuthor && (
          <div className="mb-1 flex items-center gap-1 px-1" style={{ fontSize: 11.5, color: message.senderColor }}>
            <span className="font-semibold">{message.senderName}</span>
            <BadgeCheck size={11} />
          </div>
        )}

        <div className={`flex items-end gap-1.5 ${own ? "flex-row-reverse" : ""}`}>
          <div
            className={`bubble ${own ? "bubble-out" : "bubble-in"} ${highlighted ? "ring-2" : ""}`}
            style={highlighted ? { outline: "2px solid var(--accent)", outlineOffset: 2 } : undefined}
          >
            {media && message.kind === "rasm" ? (
              <button
                type="button"
                onClick={() => onOpenImage(media)}
                className="block w-full overflow-hidden"
                style={{ borderRadius: "calc(var(--radius) - 5px) calc(var(--radius) - 5px) 4px 4px" }}
              >
                <img
                  src={media}
                  alt={message.body || "Rasm"}
                  loading="lazy"
                  className="max-h-[380px] w-full max-w-[330px] object-cover"
                />
              </button>
            ) : null}

            {message.kind === "kvitansiya" ? <div className="p-2">{<ReceiptCard meta={message.meta} />}</div> : null}

            {message.kind === "fayl" ? (
              <div className="flex min-w-[220px] items-center gap-2.5 px-3 py-2.5">
                <span
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg"
                  style={{ background: own ? "rgba(255,255,255,.2)" : "var(--accent-soft)", color: own ? "#fff" : "var(--accent)" }}
                >
                  <FileText size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium" style={{ fontSize: 12.5 }}>{message.fileName ?? message.body}</div>
                  <div style={{ fontSize: 10.5, opacity: 0.75 }}>{message.fileSize ?? "Fayl"}</div>
                </div>
                {media ? (
                  <a href={media} download={message.fileName ?? "fayl"} className="grid h-8 w-8 place-items-center rounded-lg" style={{ background: own ? "rgba(255,255,255,.18)" : "var(--hover)" }} aria-label="Yuklab olish">
                    <Download size={15} />
                  </a>
                ) : null}
              </div>
            ) : null}

            {message.kind === "ovoz" && media ? (
              <div className="flex min-w-[230px] items-center gap-2.5 px-3 py-2">
                <span
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full"
                  style={{ background: own ? "rgba(255,255,255,.22)" : "var(--accent-soft)", color: own ? "#fff" : "var(--accent)" }}
                >
                  <Music2 size={15} />
                </span>
                <audio controls src={media} className="h-8 w-[180px]" style={{ filter: own ? "brightness(0) invert(1)" : "none" }} />
              </div>
            ) : null}

            {message.replyTo ? (
              <div
                className="mx-2 mt-2 rounded-lg border-l-2 px-2 py-1"
                style={{
                  borderColor: own ? "rgba(255,255,255,.8)" : "var(--accent)",
                  background: own ? "rgba(255,255,255,.14)" : "var(--hover)",
                }}
              >
                <div className="font-semibold" style={{ fontSize: 11, color: own ? "#fff" : "var(--accent)" }}>
                  {message.replyTo.name}
                </div>
                <div className="truncate" style={{ fontSize: 11.5, opacity: 0.8 }}>{message.replyTo.body}</div>
              </div>
            ) : null}

            {message.forwardedFrom ? (
              <div className="px-3 pt-1.5" style={{ fontSize: 10.5, opacity: 0.7 }}>Yo&apos;naltirilgan: {message.forwardedFrom}</div>
            ) : null}

            {message.body && message.kind !== "kvitansiya" ? (
              <div className={`px-3 py-1.5 ${message.kind === "rasm" || message.kind === "ovoz" ? "pt-1" : ""}`} style={{ whiteSpace: "pre-wrap" }}>
                {renderText(message.body)}
                <span className="bubble-time">
                  {message.edited ? "tahrirlangan · " : ""}
                  {fmtTime(message.createdAt)}
                  {own ? (
                    message.read ? (
                      <CheckCheck size={13} style={{ color: own ? "#b8f0ff" : "var(--accent)" }} />
                    ) : (
                      <Check size={13} style={{ opacity: 0.75 }} />
                    )
                  ) : null}
                </span>
              </div>
            ) : (
              <div className="px-3 pb-1 pt-0">
                <span className="bubble-time" style={{ float: "right" }}>
                  {fmtTime(message.createdAt)}
                  {own ? <CheckCheck size={13} /> : null}
                </span>
              </div>
            )}
          </div>

          <div className="msg-tools mb-1 flex items-center gap-0.5">
            <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => onReply(message)} aria-label="Javob berish">
              <Reply size={14} />
            </button>
            <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => setPickerOpen((open) => !open)} aria-label="Reaksiya">
              <SmilePlus size={14} />
            </button>
            {own ? (
              <form action={xabarniOchirishAction}>
                <input type="hidden" name="messageId" value={message.id} />
                <button type="submit" className="icon-btn" style={{ width: 26, height: 26, color: "#ff8c8c" }} aria-label="O'chirish">
                  <Trash2 size={14} />
                </button>
              </form>
            ) : null}
          </div>
        </div>

        {pickerOpen ? (
          <form
            action={reaksiyaAlmashtirishAction}
            className="card mt-1 flex items-center gap-0.5 p-1"
            onSubmit={() => setPickerOpen(false)}
          >
            <input type="hidden" name="messageId" value={message.id} />
            {REACTION_SET.map((emoji) => (
              <button
                key={emoji}
                type="submit"
                name="emoji"
                value={emoji}
                className="grid h-7 w-7 place-items-center rounded-md text-[15px] transition-transform hover:scale-125"
              >
                {emoji}
              </button>
            ))}
          </form>
        ) : null}

        {message.reactions.length > 0 ? (
          <form action={reaksiyaAlmashtirishAction} className={`mt-1 flex flex-wrap gap-1 ${own ? "justify-end" : ""}`}>
            <input type="hidden" name="messageId" value={message.id} />
            {message.reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="submit"
                name="emoji"
                value={reaction.emoji}
                className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] transition-colors"
                style={{
                  background: reaction.mine ? "var(--accent-soft)" : "var(--panel)",
                  border: `1px solid ${reaction.mine ? "color-mix(in srgb, var(--accent) 50%, transparent)" : "var(--border)"}`,
                  color: reaction.mine ? "var(--accent)" : "var(--text)",
                }}
              >
                <span>{reaction.emoji}</span>
                <span className="font-semibold">{reaction.count}</span>
              </button>
            ))}
          </form>
        ) : null}
      </div>
    </div>
  );
}
