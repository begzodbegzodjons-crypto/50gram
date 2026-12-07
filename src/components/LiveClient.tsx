"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Avatar, Modal, useApp } from "@/components/providers";
import { api, formatCount } from "@/lib/client";
import { LivePanel } from "@/components/ChannelExtras";
import { Radio, Eye, Play } from "lucide-react";
import type { ChatDTO, MessageDTO } from "@/lib/types";

/* ---------------------------------------------------------------- */
/*  YANGI DIZAYN — Jonli efir tab (maket)                            */
/*  Real: GET /api/rtc/live?list=all, LivePanel (WebRTC efir),       */
/*  kanal live chat = kanal xabarlari                                */
/* ---------------------------------------------------------------- */

type LiveRow = {
  callId: string;
  chatId: string;
  title: string;
  about: string | null;
  hostName: string;
  hostAvatar: string | null;
  viewers: number;
  startedAt: string | null;
};

const CARD_COLORS = [
  "var(--live-card-1)",
  "var(--live-card-2)",
  "var(--live-card-3)",
  "var(--live-card-4)",
  "var(--live-card-5)",
];

export function LiveClient() {
  const { toast } = useApp();
  const params = useSearchParams();
  const [lives, setLives] = useState<LiveRow[]>([]);
  const [myChats, setMyChats] = useState<ChatDTO[]>([]);
  const [watching, setWatching] = useState<LiveRow | null>(null);
  const [watchMsgs, setWatchMsgs] = useState<MessageDTO[]>([]);
  const [watchDraft, setWatchDraft] = useState("");
  const [startOpen, setStartOpen] = useState(params.get("start") === "1");
  const [startChat, setStartChat] = useState<string>("");

  const load = useCallback(async () => {
    try {
      const r = await api<{ lives: LiveRow[] }>("/api/rtc/live?list=all");
      setLives(r.lives ?? []);
    } catch { /* jim */ }
  }, []);

  const loadChats = useCallback(async () => {
    try {
      const r = await api<{ chats: ChatDTO[] }>("/api/chats?limit=200");
      setMyChats((r.chats ?? []).filter((c) => c.type === "channel" || c.type === "group"));
      if (!startChat && r.chats?.length) {
        const firstChannel = (r.chats ?? []).find((c) => c.type === "channel");
        if (firstChannel) setStartChat(firstChannel.id);
      }
    } catch { /* jim */ }
  }, [startChat]);

  useEffect(() => {
    void load();
    void loadChats();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 8000);
    return () => clearInterval(t);
  }, [load, loadChats]);

  /* tomosha qilish: kanal live chat xabarlari */
  const loadWatchMsgs = useCallback(async (chatId: string) => {
    try {
      const r = await api<{ messages: MessageDTO[] }>(`/api/chats/${chatId}/messages?limit=30`);
      setWatchMsgs(r.messages ?? []);
    } catch { setWatchMsgs([]); }
  }, []);

  useEffect(() => {
    if (!watching) return;
    void loadWatchMsgs(watching.chatId);
    const t = setInterval(() => void loadWatchMsgs(watching.chatId), 4000);
    return () => clearInterval(t);
  }, [watching, loadWatchMsgs]);

  async function sendWatch() {
    if (!watching || !watchDraft.trim()) return;
    try {
      await api(`/api/chats/${watching.chatId}/messages`, { method: "POST", body: { text: watchDraft, clientMessageId: `lv-${Date.now()}` } });
      setWatchDraft("");
      await loadWatchMsgs(watching.chatId);
    } catch (e) {
      toast((e as Error).message || "Yuborilmadi", "err");
    }
  }

  const hostable = useMemo(() => myChats, [myChats]);

  return (
    <section className="min-w-0 px-2 pb-4 pt-2 sm:px-4">
      {/* Sarlavha (maket) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold" style={{ color: "var(--text)" }}>Hozir jonli efirda</h2>
          <p className="text-sm" style={{ color: "var(--text-3)" }}>Sevimli mualliflaringizni jonli tomosha qiling</p>
        </div>
        <button onClick={() => setStartOpen(true)} className="grad flex items-center gap-2 rounded-full px-5 py-3 text-sm font-bold text-white shadow-lg">
          <Radio size={18} />Jonli efirga chiqish
        </button>
      </div>

      {/* Efirlar grid (maket) */}
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {lives.length === 0 && (
          <div className="col-span-full rounded-[28px] bg-surface p-10 text-center shadow-sm" style={{ border: "1px solid var(--border)" }}>
            <span className="grad mx-auto grid h-16 w-16 place-items-center rounded-3xl text-white"><Radio size={30} /></span>
            <p className="mt-3 text-lg font-extrabold" style={{ color: "var(--text)" }}>Hozir efir yo&apos;q</p>
            <p className="mx-auto mt-1 max-w-sm text-sm" style={{ color: "var(--text-3)" }}>Kanal egasi yoki admin sifatida jonli efir boshlang — tomoshabinlar darhol ko&apos;radi.</p>
            <button onClick={() => setStartOpen(true)} className="grad mt-4 rounded-full px-5 py-2.5 text-sm font-bold text-white">Jonli efir boshlash</button>
          </div>
        )}
        {lives.map((l, i) => (
          <article key={l.callId} className="overflow-hidden rounded-[28px] bg-surface shadow-sm" style={{ border: "1px solid var(--border)" }}>
            <button onClick={() => { setWatching(l); void api("/api/rtc/live", { method: "POST", body: { act: "join", callId: l.callId } }).catch(() => undefined); }} className="relative block h-52 w-full text-left" style={{ background: CARD_COLORS[i % CARD_COLORS.length] }}>
              <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1 text-xs font-bold text-white">
                <span className="live-dot h-2 w-2 rounded-full bg-white" />JONLI
              </span>
              <span className="absolute bottom-3 left-3 flex items-center gap-1 rounded-full bg-black/40 px-3 py-1 text-xs font-bold text-white">
                <Eye size={14} />{formatCount(l.viewers)}
              </span>
              <span className="absolute inset-0 grid place-items-center text-6xl">🎙️</span>
              <span className="absolute bottom-3 right-3 grid h-12 w-12 place-items-center rounded-full bg-white/25"><Play size={22} className="ml-0.5" /></span>
            </button>
            <div className="p-4">
              <div className="truncate font-bold" style={{ color: "var(--text)" }}>{l.title}</div>
              <div className="mt-1 text-sm" style={{ color: "var(--text-3)" }}>{l.hostName}</div>
              <button onClick={() => { setWatching(l); void api("/api/rtc/live", { method: "POST", body: { act: "join", callId: l.callId } }).catch(() => undefined); }} className="mt-3 w-full rounded-xl py-2.5 text-sm font-bold" style={{ background: "var(--brand-soft)", color: "var(--brand)" }}>
                Tomosha qilish
              </button>
            </div>
          </article>
        ))}
      </div>

      {/* Tomosha qilish paneli (real LivePanel + live chat) */}
      <Modal open={Boolean(watching)} onClose={() => { setWatching(null); setWatchMsgs([]); }} title={watching?.title ?? "Jonli efir"}>
        {watching && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1 text-xs font-bold text-white">
                <span className="live-dot h-2 w-2 rounded-full bg-white" />JONLI
              </span>
              <span className="flex items-center gap-1 text-sm" style={{ color: "var(--text-2)" }}><Eye size={15} />{formatCount(watching.viewers)} tomoshabin</span>
              <span className="ml-auto text-sm font-bold" style={{ color: "var(--text)" }}>{watching.hostName}</span>
            </div>
            <div className="rounded-2xl p-3" style={{ background: "var(--surface-2)" }}>
              <LivePanel chatId={watching.chatId} onClosed={() => setWatching(null)} />
            </div>
            {/* Jonli chat (kanal xabarlari) */}
            <div className="scroll-thin max-h-56 space-y-2 overflow-y-auto">
              {watchMsgs.slice(-20).map((m) => (
                <div key={m.id} className="rounded-2xl px-3 py-2 text-sm" style={{ background: "var(--surface-2)", color: "var(--text)" }}>
                  <b>{m.sender?.name}:</b> <span className="[overflow-wrap:anywhere]">{m.body}</span>
                </div>
              ))}
              {watchMsgs.length === 0 && <p className="py-3 text-center text-xs" style={{ color: "var(--text-3)" }}>Chat hozircha bo&apos;sh</p>}
            </div>
            <div className="flex gap-2">
              <input
                value={watchDraft}
                onChange={(e) => setWatchDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void sendWatch(); }}
                placeholder="Komment yozing…"
                className="flex-1 rounded-full px-4 py-2.5 text-sm outline-none"
                style={{ background: "var(--surface-2)", color: "var(--text)" }}
              />
              <button onClick={() => void sendWatch()} className="grad rounded-full px-4 py-2.5 text-sm font-bold text-white">Yuborish</button>
            </div>
          </div>
        )}
      </Modal>

      {/* Efir boshlash modali (maket) — kanal tanlash */}
      <Modal open={startOpen} onClose={() => setStartOpen(false)} title="Jonli efir boshlash">
        <div className="space-y-3">
          <p className="text-sm" style={{ color: "var(--text-2)" }}>Efir kanalda boshlanadi. Efirni kanal egasi yoki admin boshlay oladi.</p>
          <div className="scroll-thin max-h-52 space-y-2 overflow-y-auto">
            {hostable.map((c) => (
              <button key={c.id} onClick={() => setStartChat(c.id)} className={`flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-colors ${startChat === c.id ? "ring-1" : "hover:bg-surface-2"}`} style={startChat === c.id ? { background: "var(--brand-soft)", boxShadow: "0 0 0 1px var(--brand)" } : { background: "var(--surface-2)" }}>
                <span className="grid h-10 w-10 place-items-center rounded-xl text-white" style={{ background: "var(--grad)" }}>📢</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold" style={{ color: "var(--text)" }}>{c.title}</span>
                  <span className="text-xs" style={{ color: "var(--text-3)" }}>{formatCount(c.membersCount)} a&apos;zo</span>
                </span>
              </button>
            ))}
            {hostable.length === 0 && <p className="py-3 text-center text-sm" style={{ color: "var(--text-3)" }}>Avval Kanallar bo&apos;limida kanal oching yoki obuna bo&apos;ling.</p>}
          </div>
          <div className="flex items-center justify-between rounded-2xl px-4 py-3 text-sm" style={{ background: "var(--surface-2)", color: "var(--text)" }}>
            <span>Sifat</span><b>1080p</b>
          </div>
          <button
            onClick={() => {
              if (!startChat) return toast("Kanal tanlang", "err");
              setStartOpen(false);
              toast("Efir paneli ochildi — kamerani yoqing va boshlang", "ok");
              const chat = hostable.find((c) => c.id === startChat);
              if (chat) {
                setWatching({
                  callId: "",
                  chatId: chat.id,
                  title: `${chat.title} — jonli efir`,
                  about: null,
                  hostName: "Siz",
                  hostAvatar: null,
                  viewers: 0,
                  startedAt: null,
                });
              }
            }}
            className="w-full rounded-2xl py-3.5 font-bold text-white"
            style={{ background: "var(--live-red)" }}
          >
            🔴 Efirni boshlash
          </button>
        </div>
      </Modal>
    </section>
  );
}
