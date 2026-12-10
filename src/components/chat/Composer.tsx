"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Mic, Paperclip, Send, Smile, Square, X, FileText } from "lucide-react";
import type { MessageView } from "@/lib/data";
import { fmtDuration } from "@/lib/format";

const EMOJIS = [
  "😀", "😄", "😍", "🥰", "😎", "🤔", "😅", "😂", "🙌", "👍", "👏", "🔥", "❤️", "💯", "🎉",
  "🙏", "🤝", "💪", "✨", "⚡️", "🚀", "🥋", "📚", "📌", "✅", "❌", "⚠️", "🌙", "☀️", "🏔",
  "☕️", "🍀", "🎯", "🧠", "💡", "📢", "📎", "🎥", "🎧", "🌍",
];

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Faylni o'qib bo'lmadi"));
    reader.readAsDataURL(file);
  });
}

async function compressImage(file: File): Promise<{ url: string; name: string; size: string }> {
  const dataUrl = await readAsDataUrl(file);
  const image = document.createElement("img");
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Rasm formati noto'g'ri"));
    image.src = dataUrl;
  });
  const maxSide = 1400;
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d");
  if (!context) return { url: dataUrl, name: file.name, size: `${Math.round(file.size / 1024)} KB` };
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const compressed = canvas.toDataURL("image/jpeg", 0.82);
  const approxBytes = Math.round((compressed.length * 3) / 4);
  return { url: compressed, name: file.name, size: `${Math.max(1, Math.round(approxBytes / 1024))} KB` };
}

export function Composer({
  chatId,
  chatTitle,
  canPost,
  replyTo,
  onCancelReply,
  onSent,
  canPostLabel = "Bu kanalda faqat adminlar xabar yubora oladi",
}: {
  chatId: number;
  chatTitle: string;
  canPost: boolean;
  replyTo: MessageView | null;
  onCancelReply: () => void;
  onSent: (message: MessageView) => void;
  canPostLabel?: string;
}) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (replyTo) textareaRef.current?.focus();
  }, [replyTo]);

  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 150)}px`;
  }, [text]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 4200);
    return () => clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  async function send(payload: {
    body?: string;
    kind?: string;
    mediaUrl?: string;
    fileName?: string;
    fileSize?: string;
  }) {
    if (sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch(`/api/chat/${chatId}/xabarlar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, replyToId: replyTo?.id ?? null }),
      });
      const data = (await response.json()) as { message?: MessageView; xato?: string };
      if (!response.ok || !data.message) {
        setError(data.xato ?? "Xabar yuborilmadi");
        return;
      }
      onSent(data.message);
      setText("");
      onCancelReply();
      setEmojiOpen(false);
    } catch {
      setError("Tarmoqda xatolik. Qayta urinib ko'ring.");
    } finally {
      setSending(false);
    }
  }

  async function handleFiles(files: FileList | null, mode: "image" | "file" | "audio") {
    if (!files || files.length === 0) return;
    setAttachOpen(false);
    for (const file of Array.from(files).slice(0, 4)) {
      try {
        if (mode === "image" && file.type.startsWith("image/")) {
          const compressed = await compressImage(file);
          await send({ kind: "rasm", mediaUrl: compressed.url, body: text || "Rasm", fileSize: compressed.size });
          setText("");
        } else if (mode === "audio" || file.type.startsWith("audio/")) {
          if (file.size > 3_500_000) {
            setError("Ovozli fayl hajmi 3.5 MB dan oshmasligi kerak");
            continue;
          }
          const url = await readAsDataUrl(file);
          await send({ kind: "ovoz", mediaUrl: url, body: "Ovozli xabar", fileName: file.name });
        } else {
          if (file.size > 3_500_000) {
            setError("Fayl hajmi 3.5 MB dan oshmasligi kerak");
            continue;
          }
          const url = await readAsDataUrl(file);
          await send({
            kind: "fayl",
            mediaUrl: url,
            body: file.name,
            fileName: file.name,
            fileSize: `${Math.max(1, Math.round(file.size / 1024))} KB`,
          });
        }
      } catch {
        setError("Faylni yuborib bo'lmadi");
      }
    }
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size > 0) {
          const url = await readAsDataUrl(blob);
          await send({ kind: "ovoz", mediaUrl: url, body: "Ovozli xabar", fileSize: `${Math.round(blob.size / 1024)} KB` });
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
      setSeconds(0);
      timerRef.current = setInterval(() => setSeconds((value) => value + 1), 1000);
    } catch {
      setError("Mikrofon ruxsati berilmadi. Brauzer sozlamalarini tekshiring.");
    }
  }

  function stopRecording(cancel = false) {
    const recorder = recorderRef.current;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    setRecording(false);
    setSeconds(0);
    if (!recorder) return;
    if (cancel) {
      recorder.onstop = null;
      recorder.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    } else {
      recorder.stop();
    }
    recorderRef.current = null;
  }

  if (!canPost) {
    return (
      <div className="border-t line px-4 py-3">
        <div className="soft-card flex items-center gap-3 px-3 py-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-full" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
            <Paperclip size={16} />
          </span>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>{canPostLabel}</div>
            <div className="muted" style={{ fontSize: 11.5 }}>{chatTitle} · obuna davom etmoqda</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="border-t line px-2.5 pb-2.5 pt-2 md:px-4">
      {error ? (
        <div className="mb-2 flex items-center justify-between rounded-lg px-3 py-1.5" style={{ background: "color-mix(in srgb, #ef4444 14%, transparent)", color: "#ff9b9b", fontSize: 12 }}>
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Yopish"><X size={13} /></button>
        </div>
      ) : null}

      {replyTo ? (
        <div className="mb-2 flex items-center gap-2 rounded-xl px-3 py-2" style={{ background: "var(--panel)", borderLeft: "3px solid var(--accent)" }}>
          <div className="min-w-0 flex-1">
            <div className="font-semibold" style={{ fontSize: 11.5, color: "var(--accent)" }}>{replyTo.senderName}</div>
            <div className="truncate muted" style={{ fontSize: 11.5 }}>{replyTo.body || "Xabar"}</div>
          </div>
          <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} onClick={onCancelReply} aria-label="Bekor qilish">
            <X size={14} />
          </button>
        </div>
      ) : null}

      {recording ? (
        <div className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ background: "var(--panel)", border: "1px solid var(--border)" }}>
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
          <span className="font-semibold" style={{ color: "#ff8080", fontSize: 12.5 }}>Yozilmoqda · {fmtDuration(seconds)}</span>
          <span className="muted ml-auto" style={{ fontSize: 11 }}>Bekor qilish uchun ✕ bosing</span>
          <button type="button" className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => stopRecording(true)} aria-label="Bekor qilish">
            <X size={15} />
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ height: 34, padding: "0 12px" }}
            onClick={() => stopRecording(false)}
          >
            <Send size={14} /> Yuborish
          </button>
        </div>
      ) : (
        <div className="flex items-end gap-1.5">
          <div className="relative">
            <button type="button" className={`icon-btn ${attachOpen ? "active" : ""}`} onClick={() => setAttachOpen((open) => !open)} aria-label="Ilova">
              <Paperclip size={19} />
            </button>
            {attachOpen ? (
              <div className="card absolute bottom-12 left-0 z-30 w-52 p-1.5" style={{ boxShadow: "var(--shadow)" }}>
                <button type="button" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-[var(--hover)]" onClick={() => imageInputRef.current?.click()}>
                  <ImagePlus size={16} /> Rasm yuborish
                </button>
                <button type="button" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-[var(--hover)]" onClick={() => fileInputRef.current?.click()}>
                  <FileText size={16} /> Hujjat yuborish
                </button>
                <button type="button" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-[var(--hover)]" onClick={() => { setAttachOpen(false); void startRecording(); }}>
                  <Mic size={16} /> Ovoz yozish
                </button>
              </div>
            ) : null}
            <input ref={imageInputRef} type="file" accept="image/*" multiple hidden onChange={(event) => { void handleFiles(event.target.files, "image"); event.target.value = ""; }} />
            <input ref={fileInputRef} type="file" hidden onChange={(event) => { void handleFiles(event.target.files, "file"); event.target.value = ""; }} />
          </div>

          <div className="relative flex-1">
            <textarea
              ref={textareaRef}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  if (text.trim()) void send({ kind: "matn", body: text.trim() });
                }
              }}
              rows={1}
              placeholder="Xabar yozing…"
              className="input"
              style={{ minHeight: 44, maxHeight: 150, resize: "none", paddingRight: 42, paddingTop: 12, borderRadius: 14 }}
            />
            <button
              type="button"
              className="icon-btn absolute bottom-1.5 right-1"
              style={{ width: 32, height: 32 }}
              onClick={() => setEmojiOpen((open) => !open)}
              aria-label="Emoji"
            >
              <Smile size={18} />
            </button>
            {emojiOpen ? (
              <div className="card absolute bottom-14 right-0 z-30 w-[286px] p-2" style={{ boxShadow: "var(--shadow)" }}>
                <div className="mb-1 px-1 muted" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em" }}>Emoji</div>
                <div className="grid grid-cols-8 gap-0.5">
                  {EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className="grid h-8 w-8 place-items-center rounded-md text-[17px] hover:bg-[var(--hover)]"
                      onClick={() => setText((value) => value + emoji)}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {text.trim() ? (
            <button
              type="button"
              className="btn btn-primary shrink-0"
              style={{ width: 44, height: 44, padding: 0, borderRadius: 14 }}
              disabled={sending}
              onClick={() => void send({ kind: "matn", body: text.trim() })}
              aria-label="Yuborish"
            >
              {sending ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Send size={18} />}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary shrink-0"
              style={{ width: 44, height: 44, padding: 0, borderRadius: 14 }}
              onClick={() => void startRecording()}
              aria-label="Ovoz yozish"
            >
              <Mic size={19} />
            </button>
          )}
        </div>
      )}

      <div className="mt-1.5 hidden items-center justify-between px-1 md:flex">
        <span className="muted" style={{ fontSize: 10.5 }}>
          Enter — yuborish · Shift + Enter — yangi qator
        </span>
        <span className="muted flex items-center gap-1" style={{ fontSize: 10.5 }}>
          <Square size={8} style={{ fill: "#2ecc71", color: "#2ecc71" }} /> 50gram shifrlangan ulanish
        </span>
      </div>
    </div>
  );
}
