"use client";

/**
 * TASK 4: Composer — matn kiritish paneli.
 * MUHIM (perf): draft holati SHU KOMPONENT ICHIDA yashaydi — yozish paytidagi
 * har bir belgi ConversationPanel/MessageList/ChatListPanel'ni qayta render
 * QILMAYDI. Typing event'i 2.2s throttling bilan onTyping orqali chiqadi.
 */
import { useRef, useState } from "react";
import { Send, Smile, Paperclip, Image as ImageIcon, CircleDot, Mic } from "lucide-react";
import { EMOJIS } from "./shared";

export function Composer({
  sending, uploading, onSend, onTyping, onPickFile, onStartRec,
}: {
  sending: boolean;
  uploading: boolean;
  onSend: (text: string, extra: Partial<{ kind: string; mediaUrl: string }>) => void;
  onTyping: () => void;
  onPickFile: (f: File | undefined, kind: "image" | "file") => void;
  onStartRec: (kind: "voice" | "circle") => void;
}) {
  const [draft, setDraft] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const imgInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const typingSent = useRef(0);

  function submit() {
    const text = draft.trim();
    if (!text) return;
    onSend(text, {});
    setDraft("");
    setEmojiOpen(false);
  }

  function onDraft(v: string) {
    setDraft(v);
    const now = Date.now();
    if (now - typingSent.current > 2200) {
      typingSent.current = now;
      onTyping();
    }
  }

  return (
    <div className="p-3" style={{ borderTop: "1px solid var(--border)" }}>
      <div className="flex min-w-0 items-end gap-2">
        <textarea
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
          placeholder="Xabar yozing…"
          rows={1}
          disabled={sending}
          className="max-h-28 min-h-11 min-w-0 flex-1 resize-none rounded-2xl px-4 py-3 text-[15px] outline-none"
          style={{ background: "var(--surface-2)", color: "var(--text)" }}
        />
        <button aria-label="Yuborish" onClick={submit} disabled={sending} className="grad grid h-11 w-11 shrink-0 place-items-center rounded-full text-white shadow-lg disabled:opacity-60"><Send size={18} /></button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button aria-label="Emoji" onClick={() => setEmojiOpen((v) => !v)} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--text-2)" }}><Smile size={19} /></button>
        <button aria-label="Rasm" onClick={() => imgInput.current?.click()} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--text-2)" }}><ImageIcon size={19} /></button>
        <button aria-label="Fayl" onClick={() => fileInput.current?.click()} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--text-2)" }}><Paperclip size={19} /></button>
        <button aria-label="Dumaloq video" onClick={() => onStartRec("circle")} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--text-2)" }}><CircleDot size={19} /></button>
        <button aria-label="Ovozli xabar" onClick={() => onStartRec("voice")} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--text-2)" }}><Mic size={19} /></button>
      </div>
      {emojiOpen && (
        <div className="mt-2 flex flex-wrap gap-1 rounded-2xl p-2" style={{ background: "var(--surface-2)" }}>
          {EMOJIS.map((e) => <button key={e} onClick={() => setDraft((d) => d + e)} className="rounded-xl px-2 py-1 text-2xl transition-transform hover:scale-110">{e}</button>)}
        </div>
      )}
      <input ref={imgInput} type="file" accept="image/*" className="hidden" onChange={(e) => { onPickFile(e.target.files?.[0], "image"); e.currentTarget.value = ""; }} />
      <input ref={fileInput} type="file" className="hidden" onChange={(e) => { onPickFile(e.target.files?.[0], "file"); e.currentTarget.value = ""; }} />
      {uploading && <p className="mt-2 text-xs font-semibold" style={{ color: "var(--brand)" }}>Yuklanmoqda…</p>}
    </div>
  );
}
