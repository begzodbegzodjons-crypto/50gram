"use client";

/**
 * TASK 4: StoryViewerModal — storis ko'rish modali + AddStoryModal.
 */
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Send, X } from "lucide-react";
import { hueFrom } from "@/lib/client";
import { api } from "@/lib/client";
import type { PostDTO } from "@/lib/types";
import { PAvatar } from "./shared";

export function StoryViewerModal({
  author, posts, idx, onIdx, onClose, toast,
}: {
  author: { name: string; avatarUrl: string | null; id: string };
  posts: PostDTO[];
  idx: number;
  onIdx: (i: number) => void;
  onClose: () => void;
  toast: (t: string, k?: "ok" | "err" | "info") => void;
}) {
  const [reply, setReply] = useState("");

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight" && idx < posts.length - 1) onIdx(idx + 1);
      if (e.key === "ArrowLeft" && idx > 0) onIdx(idx - 1);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [idx, posts.length, onClose, onIdx]);

  const p = posts[idx];
  if (!p) return null;

  async function sendReply() {
    const text = reply.trim();
    if (!text) return;
    setReply("");
    try {
      const c = await api<{ id: string }>("/api/chats", { method: "POST", body: { type: "direct", peerId: author.id } });
      await api(`/api/chats/${c.id}/messages`, { method: "POST", body: { text: `Storisga javob: ${text}` } });
      toast("Javob yuborildi", "ok");
    } catch (e) {
      toast((e as Error).message || "Yuborilmadi", "err");
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/95 pb-6 pt-4 text-white">
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col items-center justify-center px-4">
        <div className="w-full">
          <div className="flex gap-1">
            {posts.map((_, i) => (
              <div key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
                <div className={`h-full bg-white ${i < idx ? "w-full" : i === idx ? "story-progress" : "w-0"}`} />
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-center gap-3">
            <PAvatar name={author.name} src={author.avatarUrl} size={40} />
            <div className="flex-1">
              <b>{author.name}</b>
              <div className="text-xs text-white/70">{posts.length} storis</div>
            </div>
            <button aria-label="Yopish" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full bg-white/15"><X /></button>
          </div>
        </div>
        <div className="relative mt-4 flex aspect-[9/16] max-h-[58vh] w-full items-center justify-center overflow-hidden rounded-[28px]" style={{ background: `linear-gradient(160deg, hsl(${hueFrom(author.name)} 60% 40%), hsl(${(hueFrom(author.name) + 80) % 360} 60% 30%))` }}>
          {p.mediaType === "video" ? (
            <video src={p.mediaUrl} className="h-full w-full object-cover" autoPlay muted={false} controls />
          ) : (
            <img src={p.mediaUrl} alt="storis" className="h-full w-full object-cover" />
          )}
          {p.caption && <p className="absolute bottom-16 left-0 right-0 px-6 text-center text-lg font-bold leading-snug [overflow-wrap:anywhere]">{p.caption}</p>}
          <button aria-label="Oldingi" onClick={() => onIdx(Math.max(0, idx - 1))} className="absolute left-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/35"><ChevronLeft /></button>
          <button aria-label="Keyingi" onClick={() => onIdx(Math.min(posts.length - 1, idx + 1))} className="absolute right-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/35"><ChevronRight /></button>
        </div>
        <div className="mt-4 flex w-full items-center gap-2">
          <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Storisga javob yozing…" className="flex-1 rounded-full border border-white/25 bg-transparent px-4 py-3 text-sm outline-none placeholder:text-white/60" />
          <button onClick={() => void sendReply()} className="grad grid h-11 w-11 place-items-center rounded-full text-white"><Send size={18} /></button>
        </div>
        <div className="mt-3 flex gap-2">
          {["❤️", "🔥", "😍", "👏"].map((e) => (
            <button key={e} onClick={() => toast(`${e} reaksiya yuborildi`, "ok")} className="rounded-full bg-white/15 px-4 py-2 text-xl">{e}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AddStoryModal({ onClose, onAdd, toast }: { onClose: () => void; onAdd: (text: string) => Promise<void>; toast: (t: string, k?: "ok" | "err" | "info") => void }) {
  const [text, setText] = useState("");
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 pb-6 pt-4 backdrop-blur-sm">
      <div className="mx-auto flex min-h-full w-full max-w-md items-center justify-center px-4">
        <div className="w-full rounded-[28px] bg-surface p-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold" style={{ color: "var(--text)" }}>Yangi storis</h2>
            <button aria-label="Yopish" onClick={onClose} style={{ color: "var(--text-2)" }}><X /></button>
          </div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Storis matnini yozing…" rows={3} className="mt-4 w-full resize-none rounded-2xl px-4 py-3 outline-none" style={{ background: "var(--surface-2)", color: "var(--text)" }} />
          <button onClick={() => { if (!text.trim()) { onClose(); return; } void onAdd(text).then(() => { toast("Storis joylandi", "ok"); setText(""); onClose(); }).catch(() => toast("Storis qo'shilmadi", "err")); }} className="grad mt-4 w-full rounded-2xl py-3.5 font-bold text-white">Joylash</button>
        </div>
      </div>
    </div>
  );
}
