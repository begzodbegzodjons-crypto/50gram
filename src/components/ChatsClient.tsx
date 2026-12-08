"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Search, Phone, Video, Mic, Smile, Send, Paperclip, Image as ImageIcon, CircleDot,
  X, ChevronLeft, ChevronRight, Plus,
} from "lucide-react";
import { api, clockTime, dayLabel, hueFrom, initials } from "@/lib/client";
import { perfMark, perfMarkOnce } from "@/lib/perfmarks";
import { useApp } from "@/components/providers";
import { useRealtime } from "@/components/RealtimeProvider";
import { useCall } from "@/components/CallEngine";
import type { ChatDTO, MessageDTO, PostDTO, UserLite } from "@/lib/types";

/* ---------------------------------------------------------------- */
/*  YANGI DIZAYN — Chatlar tab (maket "50 Gram Messenger")           */
/*  Real backend: /api/chats, /api/chats/:id/messages,               */
/*  /api/media?presign, /api/messages/:id (reaksiya), /api/feed?kind=story */
/* ---------------------------------------------------------------- */

const QUICK = ["❤️", "👍", "🔥"];
const EMOJIS = ["😍", "😂", "🔥", "❤️", "👍", "🎉", "😮", "👏", "✨", "💜", "🥰", "😅", "🤝", "🙏", "💯", "🌸"];

type StoryAuthor = PostDTO & { storyCount: number };

function PAvatar({ name, src, size = 44, online }: { name: string; src?: string | null; size?: number; online?: boolean }) {
  const hue = hueFrom(name || "?");
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={name} className="h-full w-full rounded-full object-cover" />
      ) : (
        <span
          className="grid h-full w-full place-items-center rounded-full font-bold text-white"
          style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 55%), hsl(${(hue + 60) % 360} 70% 45%))`, fontSize: size * 0.38 }}
        >
          {initials(name || "?")}
        </span>
      )}
      {online && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" style={{ borderColor: "var(--surface)" }} />}
    </span>
  );
}

function previewOf(m: MessageDTO | null): string {
  if (!m) return "";
  if (m.deleted) return "Xabar o'chirildi";
  if (m.kind === "image") return "📷 rasm";
  if (m.kind === "video") return "🎬 video";
  if (m.kind === "circle") return "⭕ dumaloq video";
  if (m.kind === "voice") return "🎤 ovozli xabar";
  if (m.kind === "file") return `📎 ${m.body ?? "fayl"}`;
  return m.body ?? "";
}

export function ChatsClient({ initialActiveId }: { initialActiveId?: string }) {
  const router = useRouter();
  const { user, toast, setChatOpen } = useApp();
  const call = useCall();
  const { status: rtStatus, subscribe } = useRealtime();

  const [chats, setChats] = useState<ChatDTO[]>([]);
  const [suggestions, setSuggestions] = useState<UserLite[]>([]);
  const [stories, setStories] = useState<StoryAuthor[]>([]);
  const [storyAll, setStoryAll] = useState<PostDTO[]>([]);
  const [activeId, setActiveId] = useState<string | null>(initialActiveId ?? null);
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [typing, setTyping] = useState(false);
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<MessageDTO | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  /* ovozli / dumaloq video yozib olish (real MediaRecorder) */
  const [voiceMode, setVoiceMode] = useState<null | "voice" | "circle">(null);
  const [recSec, setRecSec] = useState(0);
  const recRef = useRef<MediaRecorder | null>(null);
  const recChunks = useRef<Blob[]>([]);
  const recTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  /* storilar ko'rish */
  const [storyView, setStoryView] = useState<{ author: StoryAuthor; idx: number } | null>(null);
  const [storyReply, setStoryReply] = useState("");
  const [storyModal, setStoryModal] = useState(false);
  const [storyText, setStoryText] = useState("");

  const [uploading, setUploading] = useState(false);
  const imgInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastMsgId = useRef<string | null>(null);
  const typingSent = useRef(0);
  const activeIdRef = useRef<string | null>(activeId);
  const rtStatusRef = useRef(rtStatus);
  const pendingRef = useRef<{ clientMessageId: string; tmpId: string } | null>(null);

  const isThreadRoute = Boolean(initialActiveId);
  const chat = useMemo(() => chats.find((c) => c.id === activeId) ?? null, [chats, activeId]);

  useEffect(() => { activeIdRef.current = activeId; }, [activeId]);
  useEffect(() => { rtStatusRef.current = rtStatus; }, [rtStatus]);

  /* --- ma'lumot yuklash --- */
  const loadChats = useCallback(async () => {
    try {
      const r = await api<{ chats: ChatDTO[]; suggestions: UserLite[] }>("/api/chats?limit=100");
      setChats(r.chats ?? []);
      setSuggestions(r.suggestions ?? []);
    } catch { /* jim */ }
  }, []);

  const loadStories = useCallback(async () => {
    try {
      const r = await api<{ stories: StoryAuthor[]; all: PostDTO[] }>("/api/feed?kind=story");
      setStories(r.stories ?? []);
      setStoryAll(r.all ?? []);
    } catch { /* jim */ }
  }, []);

  useEffect(() => {
    Promise.all([loadChats(), loadStories()]).finally(() => setLoading(false));
    // TASK 3 (perf): polling FAQAT WS uzulgan paytda fallback (15s) — WS
    // ulangan paytda interval YO'Q (push real-time keladi).
    if (rtStatus === "connected") return;
    const t = setInterval(() => { if (document.visibilityState === "visible") loadChats(); }, 15_000);
    return () => clearInterval(t);
  }, [loadChats, loadStories, rtStatus]);

  /* TASK 0 (perf): chat ro'yxati birinchi chizilishi */
  useEffect(() => {
    if (!loading && chats.length) perfMarkOnce("chat-list-paint");
  }, [loading, chats.length]);

  /* ochiq chat xabarlari + 3s polling (since=) */
  const loadMessages = useCallback(async (chatId: string, since?: string | null) => {
    const url = since ? `/api/chats/${chatId}/messages?since=${encodeURIComponent(since)}&limit=50` : `/api/chats/${chatId}/messages?limit=50`;
    try {
      const r = await api<{ messages: MessageDTO[]; typing: boolean }>(url);
      setTyping(Boolean(r.typing));
      if (since) {
        const fresh = (r.messages ?? []).filter((m) => !m.deleted);
        if (fresh.length) setMessages((prev) => [...prev, ...fresh.filter((f) => !prev.some((p) => p.id === f.id))]);
      } else {
        setMessages(r.messages ?? []);
        lastMsgId.current = (r.messages ?? []).at(-1)?.id ?? null;
        perfMarkOnce("messages-paint");
      }
    } catch { /* jim */ }
  }, []);

  useEffect(() => {
    if (!activeId) return;
    setMessages([]);
    setReplyTo(null);
    void loadMessages(activeId);
    // TASK 3 (perf): faol chat polling ham FAQAT fallback (5s) — WS ulanganida yo'q.
    if (rtStatus === "connected") return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && lastMsgId.current) void loadMessages(activeId, lastMsgId.current);
    }, 5000);
    return () => clearInterval(t);
  }, [activeId, rtStatus, loadMessages]);

  /* TASK 3: visibility regain — bir marta darhol fetch, keyin yuqoridagi qoidalar */
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      void loadChats();
      const aid = activeIdRef.current;
      if (aid && rtStatusRef.current !== "connected") void loadMessages(aid);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [loadChats, loadMessages]);

  /* --- TASK 3: WS real-time eventlar (xabar/typing/read/chat-updated) --- */
  useEffect(() => {
    return subscribe((ev) => {
      if (ev.kind === "message") {
        const m = ev.message as unknown as MessageDTO;
        const aid = activeIdRef.current;
        // faol chatga keldi — dedupe (id yoki clientMessageId) va qo'shish
        if (aid && ev.chatId === aid) {
          setMessages((prev) => {
            if (prev.some((p) => p.id === m.id)) return prev;
            const pend = pendingRef.current;
            if (pend && ev.clientMessageId === pend.clientMessageId) {
              pendingRef.current = null;
              return prev.map((p) => (p.id === pend.tmpId ? m : p));
            }
            // o'z yuborgan xabarim POST javobi bilan allaqachon bor bo'lishi mumkin
            if (m.senderId === user?.id) {
              const dup = prev.some((p) => p.body === m.body && p.kind === m.kind && p.senderId === m.senderId && p.id.startsWith("tmp-"));
              if (dup) return prev.map((p) => (p.id.startsWith("tmp-") && p.body === m.body && p.senderId === m.senderId ? m : p));
            }
            lastMsgId.current = m.id;
            return [...prev, m];
          });
          return;
        }
        // faol bo'lmagan chat — unread + lastMessage preview yangilash (polling YO'Q)
        setChats((prev) => prev.map((c) => (c.id === ev.chatId ? { ...c, unread: (c.unread ?? 0) + 1, lastMessage: m, lastMessageAt: m.createdAt } : c)));
      } else if (ev.kind === "typing") {
        if (ev.userId === user?.id) return;
        if (ev.chatId === activeIdRef.current) {
          setTyping(true);
          const ms = Math.max(1000, ev.until - Date.now());
          setTimeout(() => setTyping(false), ms);
        }
      } else if (ev.kind === "read") {
        setChats((prev) => prev.map((c) => (c.id === ev.chatId && ev.userId === user?.id ? { ...c, unread: 0 } : c)));
      } else if (ev.kind === "chat-updated") {
        void loadChats();
      }
    });
    // subscribe stable; event ichida ref'lar ishlatiladi (qayta obuna kamayishi uchun)
  }, [subscribe]);

  /* mobil: thread ochilganda chrome'ni yashirish */
  useEffect(() => {
    const mobileThread = isThreadRoute && window.innerWidth < 1024;
    setChatOpen(mobileThread);
    return () => setChatOpen(false);
  }, [isThreadRoute, setChatOpen]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, activeId]);

  /* --- yuborish --- */
  const send = useCallback(async (extra: Partial<{ kind: string; mediaUrl: string }> = {}) => {
    const chatId = activeId;
    if (!chatId || sending) return;
    const text = draft.trim();
    const kind = extra.kind ?? "text";
    if (!text && !extra.mediaUrl) return;
    setSending(true);
    const optimistic: MessageDTO = {
      id: `tmp-${Date.now()}`,
      chatId,
      senderId: user?.id ?? "me",
      sender: { id: user?.id ?? "me", username: user?.username ?? "siz", name: user?.name ?? "Siz", avatarUrl: user?.avatarUrl ?? null, verified: false, premium: false, status: "online" },
      kind,
      body: text || null,
      mediaUrl: extra.mediaUrl ?? null,
      replyToId: replyTo?.id ?? null,
      replyPreview: replyTo ? { id: replyTo.id, name: replyTo.sender?.name ?? "", body: previewOf(replyTo) } : null,
      forwardedFrom: null,
      views: 0,
      edited: false,
      deleted: false,
      blockHeight: null,
      blockHash: null,
      reactions: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    perfMark("optimistic-shown");
    setDraft("");
    setReplyTo(null);
    setEmojiOpen(false);
    const clientMessageId = `c-${Date.now()}`;
    pendingRef.current = { clientMessageId, tmpId: optimistic.id };
    try {
      const r = await api<{ message: MessageDTO }>(`/api/chats/${chatId}/messages`, {
        method: "POST",
        body: { text, kind, mediaUrl: extra.mediaUrl ?? undefined, replyToId: optimistic.replyToId ?? undefined, clientMessageId },
      });
      if (r.message) setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? r.message : m)));
      lastMsgId.current = r.message?.id ?? lastMsgId.current;
      pendingRef.current = null;
      void loadChats();
    } catch (e) {
      pendingRef.current = null;
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      toast((e as Error).message || "Yuborilmadi", "err");
    } finally {
      setSending(false);
    }
  }, [activeId, draft, replyTo, sending, user, toast, loadChats]);

  /* --- media yuklash (R2 presigned PUT) --- */
  const upload = useCallback(async (file: File): Promise<string> => {
    const ct = file.type || "application/octet-stream";
    const p = await api<{ url: string; publicUrl: string }>(`/api/media?presign=1&ct=${encodeURIComponent(ct)}&name=${encodeURIComponent(file.name)}`);
    const res = await fetch(p.url, { method: "PUT", body: file, headers: { "Content-Type": ct } });
    if (!res.ok) throw new Error("Fayl yuklanmadi");
    return p.publicUrl;
  }, []);

  async function pickFile(f: File | undefined, kind: "image" | "file") {
    if (!f) return;
    setUploading(true);
    try {
      const url = await upload(f);
      await send(kind === "image" ? { kind: "image", mediaUrl: url } : { kind: "file", mediaUrl: url });
    } catch (e) {
      toast((e as Error).message || "Yuklashda xatolik", "err");
    } finally {
      setUploading(false);
    }
  }

  /* --- ovozli / dumaloq video yozish --- */
  const stopRec = useCallback((sendIt: boolean) => {
    const mr = recRef.current;
    if (!mr) return;
    (mr as unknown as { _sendIt?: boolean })._sendIt = sendIt;
    if (mr.state !== "inactive") mr.stop();
    if (recTimer.current) clearInterval(recTimer.current);
    recTimer.current = null;
  }, []);

  async function startRec(kind: "voice" | "circle") {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: kind === "circle" ? { width: 480, height: 480, facingMode: "user" } : false });
      const mr = new MediaRecorder(stream);
      recChunks.current = [];
      mr.ondataavailable = (e) => { if (e.data.size) recChunks.current.push(e.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const wasSend = (mr as unknown as { _sendIt?: boolean })._sendIt;
        setVoiceMode(null);
        setRecSec(0);
        if (!wasSend || !recChunks.current.length) return;
        const type = kind === "voice" ? "audio/webm" : "video/webm";
        const blob = new Blob(recChunks.current, { type });
        const ext = kind === "voice" ? "webm" : "webm";
        setUploading(true);
        try {
          const url = await upload(new File([blob], `${kind}-${Date.now()}.${ext}`, { type }));
          await send({ kind, mediaUrl: url });
        } catch (e) {
          toast((e as Error).message || "Yuklashda xatolik", "err");
        } finally {
          setUploading(false);
        }
      };
      recRef.current = mr;
      mr.start();
      setVoiceMode(kind);
      setRecSec(0);
      recTimer.current = setInterval(() => setRecSec((s) => s + 1), 1000);
    } catch {
      toast("Mikrofon/kameraga ruxsat berilmadi", "err");
    }
  }

  /* --- reaksiya (toggle) --- */
  async function react(m: MessageDTO, emoji: string) {
    setMessages((prev) => prev.map((x) => {
      if (x.id !== m.id) return x;
      const had = x.reactions.find((r) => r.mine && r.emoji === emoji);
      let reactions = x.reactions.map((r) => ({ ...r }));
      if (had) {
        reactions = reactions.map((r) => (r.emoji === emoji ? { ...r, count: r.count - 1, mine: false } : r)).filter((r) => r.count > 0);
      } else {
        const ex = reactions.find((r) => r.emoji === emoji);
        if (ex) { ex.count += 1; ex.mine = true; } else reactions.push({ emoji, count: 1, mine: true });
      }
      return { ...x, reactions };
    }));
    try { await api(`/api/messages/${m.id}`, { method: "PATCH", body: { emoji } }); } catch { /* jim */ }
  }

  async function delMsg(m: MessageDTO) {
    if (m.senderId !== user?.id) { toast("Faqat o'z xabaringizni o'chira olasiz", "err"); return; }
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, deleted: true, body: null, mediaUrl: null } : x)));
    try { await api(`/api/messages/${m.id}`, { method: "DELETE" }); void loadChats(); } catch { /* jim */ }
  }

  function onDraft(v: string) {
    setDraft(v);
    const now = Date.now();
    if (activeId && now - typingSent.current > 2200) {
      typingSent.current = now;
      void api(`/api/chats/${activeId}/messages`, { method: "POST", body: { typing: true } }).catch(() => undefined);
    }
  }

  /* --- yangi chat boshlash (takliflar) --- */
  async function startDirect(peerId: string) {
    try {
      const r = await api<{ id: string }>("/api/chats", { method: "POST", body: { type: "direct", peerId } });
      await loadChats();
      openChat(r.id);
    } catch (e) {
      toast((e as Error).message || "Chat ochilmadi", "err");
    }
  }

  function openChat(id: string) {
    setActiveId(id);
    perfMark("chat-opened");
    if (window.innerWidth < 1024) router.push(`/app/chats/${id}`);
  }

  /* --- storilar --- */
  const storyPosts = useMemo(() => {
    if (!storyView) return [];
    return storyAll.filter((p) => p.author.id === storyView.author.author.id);
  }, [storyView, storyAll]);

  async function openStory(author: StoryAuthor, idx: number) {
    setStoryView({ author, idx });
    const p = storyAll.filter((x) => x.author.id === author.author.id)[idx];
    if (p) void api("/api/interactions", { method: "POST", body: { action: "story_view", targetId: p.id } }).catch(() => undefined);
  }

  async function sendStoryReply() {
    const text = storyReply.trim();
    if (!text || !storyView) return;
    setStoryReply("");
    try {
      const c = await api<{ id: string }>("/api/chats", { method: "POST", body: { type: "direct", peerId: storyView.author.author.id } });
      await api(`/api/chats/${c.id}/messages`, { method: "POST", body: { text: `Storisga javob: ${text}` } });
      toast("Javob yuborildi", "ok");
      await loadChats();
    } catch (e) {
      toast((e as Error).message || "Yuborilmadi", "err");
    }
  }

  async function addStory() {
    const text = storyText.trim();
    if (!text) { setStoryModal(false); return; }
    try {
      await api("/api/feed", { method: "POST", body: { kind: "story", caption: text } });
      toast("Storis joylandi", "ok");
      await loadStories();
    } catch (e) {
      toast((e as Error).message || "Storis qo'shilmadi", "err");
    }
    setStoryText("");
    setStoryModal(false);
  }

  /* --- ro'yxat filtr --- */
  const filteredChats = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (!qq) return chats;
    return chats.filter((c) => (c.title || c.peer?.name || "").toLowerCase().includes(qq));
  }, [chats, q]);

  const callPeer = chat?.type === "direct" ? chat.peer : null;

  /* ============================= RENDER ============================= */

  const listCard = (
    <div className="min-w-0 rounded-[28px] bg-surface p-3 shadow-sm" style={{ border: "1px solid var(--border)" }}>
      <div className="flex items-center gap-2 rounded-2xl px-3 py-2.5" style={{ background: "var(--surface-2)" }}>
        <Search size={18} style={{ color: "var(--text-3)" }} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Qidiruv…" className="w-full bg-transparent text-sm outline-none" style={{ color: "var(--text)" }} />
      </div>

      {/* Storilar qatori */}
      <div className="no-scrollbar mt-4 flex w-full max-w-full gap-3 overflow-x-auto pb-2">
        <button onClick={() => setStoryModal(true)} className="flex shrink-0 flex-col items-center gap-1">
          <span className="grid h-14 w-14 place-items-center rounded-full border-2 border-dashed text-2xl" style={{ borderColor: "var(--brand)", background: "var(--brand-soft)", color: "var(--brand)" }}>+</span>
          <span className="text-[11px] font-semibold" style={{ color: "var(--text)" }}>Qo&apos;shish</span>
        </button>
        {stories.map((s, i) => (
          <button key={s.id} onClick={() => void openStory(s, 0)} className="flex shrink-0 flex-col items-center gap-1">
            <span className="rounded-full bg-gradient-to-tr from-violet-600 via-pink-500 to-amber-400 p-[2.5px]">
              <PAvatar name={s.author.name} src={s.author.avatarUrl} size={52} />
            </span>
            <span className="max-w-[56px] truncate text-[11px] font-semibold" style={{ color: "var(--text)" }}>{s.author.name.split(" ")[0]}</span>
            <span className="hidden">{i}</span>
          </button>
        ))}
      </div>

      {/* Suhlat boshlash takliflari */}
      {suggestions.length > 0 && (
        <div className="no-scrollbar mt-2 flex gap-3 overflow-x-auto pb-2">
          {suggestions.slice(0, 8).map((s) => (
            <button key={s.id} onClick={() => void startDirect(s.id)} className="flex shrink-0 flex-col items-center gap-1 rounded-2xl px-2 py-1.5 transition-colors hover:bg-surface-2">
              <PAvatar name={s.name} src={s.avatarUrl} size={40} />
              <span className="max-w-[56px] truncate text-[11px] font-medium" style={{ color: "var(--text-2)" }}>{s.name.split(" ")[0]}</span>
              <span className="flex items-center gap-0.5 text-[10px] font-bold" style={{ color: "var(--brand)" }}><Plus size={10} />chat</span>
            </button>
          ))}
        </div>
      )}

      {/* Chat ro'yxati */}
      <div className="mt-2 divide-y" style={{ borderColor: "var(--border)" }}>
        {loading && <p className="px-2 py-6 text-center text-sm" style={{ color: "var(--text-3)" }}>Yuklanmoqda…</p>}
        {!loading && filteredChats.length === 0 && (
          <p className="px-2 py-6 text-center text-sm" style={{ color: "var(--text-3)" }}>Chat topilmadi — yuqorida odam tanlab suhbat boshlang</p>
        )}
        {filteredChats.map((c) => {
          const name = c.type === "direct" ? c.peer?.name ?? c.title : c.title ?? "Chat";
          const on = activeId === c.id;
          const last = c.lastMessage;
          return (
            <button
              key={c.id}
              onClick={() => openChat(c.id)}
              className={`flex min-w-0 w-full items-center gap-3 rounded-2xl px-2 py-3 text-left transition-colors ${on ? "bg-violet-50" : "hover:bg-surface-2"}`}
              style={on ? { background: "var(--brand-soft)" } : undefined}
            >
              <PAvatar name={name} src={c.avatarUrl ?? (c.type === "direct" ? c.peer?.avatarUrl : null)} size={44} online={c.type === "direct" && c.peer?.status === "online"} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-[15px] font-bold" style={{ color: "var(--text)" }}>
                    {name}{c.type === "channel" ? " 📢" : c.type === "group" ? " 👥" : ""}
                  </span>
                  <span className="shrink-0 text-[11px]" style={{ color: "var(--text-3)" }}>{c.lastMessageAt ? clockTime(c.lastMessageAt) : ""}</span>
                </span>
                <span className="mt-0.5 block truncate text-[13px]" style={{ color: "var(--text-2)" }}>
                  {c.typing ? <i style={{ color: "var(--brand)" }}>yozmoqda…</i> : previewOf(last)}
                </span>
              </span>
              {c.unread > 0 && <span className="grad grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-[11px] font-bold text-white">{c.unread}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );

  /* Suhlat paneli (o'ng ustun yoki mobil to'liq ekran) */
  const threadPanel = activeId && chat ? (
    <div className="flex min-h-[420px] min-w-0 flex-col overflow-hidden rounded-[28px] bg-surface shadow-sm lg:min-h-[620px]" style={{ border: "1px solid var(--border)" }}>
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3" style={{ borderBottom: "1px solid var(--border)" }}>
        {isThreadRoute && (
          <button onClick={() => router.push("/app/chats")} className="grid h-10 w-10 place-items-center rounded-full lg:hidden" style={{ color: "var(--text-2)" }} aria-label="Orqaga">
            <ChevronLeft size={22} />
          </button>
        )}
        <PAvatar name={chat.type === "direct" ? chat.peer?.name ?? chat.title : chat.title ?? "Chat"} src={chat.avatarUrl ?? (chat.type === "direct" ? chat.peer?.avatarUrl : null)} size={44} online={chat.type === "direct" && chat.peer?.status === "online"} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-bold" style={{ color: "var(--text)" }}>{chat.type === "direct" ? chat.peer?.name ?? chat.title : chat.title}</div>
          <div className="text-xs" style={{ color: chat.type === "direct" && chat.peer?.status === "online" ? "var(--online)" : "var(--text-3)" }}>
            {typing ? <i>yozmoqda…</i> : chat.type === "direct" ? (chat.peer?.status === "online" ? "● onlayn" : `${chat.peer?.lastSeen ? "oxirgi faollik " + clockTime(chat.peer.lastSeen) : chat.about ?? "shaxsiy chat"}`) : `${chat.membersCount} a'zo`}
          </div>
        </div>
        {callPeer && (
          <>
            <button aria-label="Audio qo'ng'iroq" onClick={() => void call.start({ id: callPeer.id, name: callPeer.name, avatarUrl: callPeer.avatarUrl, username: callPeer.username }, "audio").catch(() => toast("Qo'ng'iroq boshlanmadi", "err"))} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--brand-soft)", color: "var(--brand)" }}>
              <Phone size={18} />
            </button>
            <button aria-label="Video qo'ng'iroq" onClick={() => void call.start({ id: callPeer.id, name: callPeer.name, avatarUrl: callPeer.avatarUrl, username: callPeer.username }, "video").catch(() => toast("Qo'ng'iroq boshlanmadi", "err"))} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--brand-soft)", color: "var(--brand)" }}>
              <Video size={18} />
            </button>
          </>
        )}
      </div>

      {/* Xabarlar */}
      <div ref={scrollRef} className="flex-1 space-y-1 overflow-y-auto p-4" style={{ background: "var(--bg-chat)" }}>
        {messages.length === 0 && (
          <p className="py-10 text-center text-sm" style={{ color: "var(--text-3)" }}>Hali xabar yo&apos;q — birinchi bo&apos;lib yozing!</p>
        )}
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const newDay = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
          const mine = m.senderId === user?.id;
          return (
            <div key={m.id}>
              {newDay && (
                <div className="my-3 text-center"><span className="rounded-full px-3 py-1 text-[11px] font-semibold" style={{ background: "var(--surface-2)", color: "var(--text-3)" }}>{dayLabel(m.createdAt)}</span></div>
              )}
              <div className={`flex px-1 py-0.5 ${mine ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[82%] rounded-3xl px-3.5 py-2.5 shadow-sm ${mine ? "grad rounded-br-md text-white" : "rounded-bl-md"}`} style={mine ? undefined : { background: "var(--bubble-in)", border: "1px solid var(--border)" }}>
                  {!mine && chat.type !== "direct" && <div className="text-[11px] font-bold" style={{ color: "var(--brand)" }}>{m.sender?.name ?? ""}</div>}
                  {m.replyPreview && (
                    <div className="mb-1 rounded-xl px-2.5 py-1.5 text-xs" style={{ background: mine ? "rgba(255,255,255,.18)" : "var(--surface-2)" }}>
                      <b>{m.replyPreview.name}</b><br />{m.replyPreview.body}
                    </div>
                  )}
                  {m.deleted ? (
                    <p className="text-[14px] italic opacity-70">Xabar o&apos;chirildi</p>
                  ) : m.kind === "image" ? (
                    <a href={m.mediaUrl ?? "#"} target="_blank" rel="noreferrer"><img src={m.mediaUrl ?? ""} alt="rasm" className="max-h-72 rounded-2xl object-cover" /></a>
                  ) : m.kind === "video" ? (
                    <video src={m.mediaUrl ?? ""} controls className="max-h-72 rounded-2xl" />
                  ) : m.kind === "circle" ? (
                    <video src={m.mediaUrl ?? ""} controls className="h-40 w-40 rounded-full object-cover" />
                  ) : m.kind === "voice" ? (
                    <span className="flex items-center gap-2"><Mic size={16} /><audio src={m.mediaUrl ?? ""} controls className="h-9 max-w-[220px]" /></span>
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
                          <button key={r.emoji} onClick={() => void react(m, r.emoji)} className={`rounded-full px-1.5 ${r.mine ? "ring-1 ring-white/60" : ""}`}>{r.emoji}{r.count > 1 ? r.count : ""}</button>
                        ))}
                      </span>
                    )}
                    <span>{clockTime(m.createdAt)}</span>
                  </div>
                  <div className="mt-1.5 flex gap-1">
                    {QUICK.map((e) => (
                      <button key={e} onClick={() => void react(m, e)} className="rounded-full px-1.5 py-0.5 text-sm transition-transform hover:scale-110" style={{ background: mine ? "rgba(0,0,0,.14)" : "var(--surface-2)" }}>{e}</button>
                    ))}
                    <button onClick={() => setReplyTo(m)} className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: mine ? "var(--bubble-act)" : "var(--surface-2)", color: mine ? "var(--on-grad)" : "var(--text-2)" }}>Javob</button>
                    {mine && !m.deleted && (
                      <button onClick={() => void delMsg(m)} className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: mine ? "var(--bubble-act)" : "var(--surface-2)", color: mine ? "var(--on-grad)" : "var(--text-2)" }}>O&apos;chirish</button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        {typing && <p className="pl-2 text-xs italic" style={{ color: "var(--brand)" }}>yozmoqda…</p>}
      </div>

      {/* Javob paneli */}
      {replyTo && (
        <div className="flex items-center justify-between px-4 py-2 text-sm" style={{ background: "var(--brand-soft)", color: "var(--text)" }}>
          <span className="truncate"><b>Javob:</b> {previewOf(replyTo)}</span>
          <button aria-label="Javobni yopish" onClick={() => setReplyTo(null)}><X size={16} /></button>
        </div>
      )}

      {/* Yozib olish panellari */}
      {voiceMode && (
        <div className="mx-4 mb-2 flex items-center justify-between rounded-2xl px-4 py-3" style={{ background: voiceMode === "voice" ? "var(--voice-rec-bg)" : "var(--rec-dark-bg)", color: voiceMode === "voice" ? "var(--voice-rec-ink)" : "var(--on-grad)", border: voiceMode === "circle" ? "1px solid var(--border)" : undefined }}>
          <span className="flex items-center gap-2 text-sm font-bold">
            <span className="live-dot h-2.5 w-2.5 rounded-full bg-red-500" />
            {voiceMode === "voice" ? "Ovozli xabar yozilmoqda…" : "Dumaloq video yozilmoqda…"} {String(Math.floor(recSec / 60)).padStart(2, "0")}:{String(recSec % 60).padStart(2, "0")}
          </span>
          <span className="flex gap-2">
            <button onClick={() => stopRec(false)} className="rounded-full px-3 py-1.5 text-sm font-bold" style={{ background: "var(--surface)" }}>Bekor</button>
            <button onClick={() => stopRec(true)} className="grad rounded-full px-4 py-1.5 text-sm font-bold text-white">Yuborish</button>
          </span>
        </div>
      )}
      {uploading && <p className="mx-4 mb-2 rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: "var(--brand-soft)", color: "var(--brand)" }}>Yuklanmoqda…</p>}

      {/* Kompozitor */}
      <div className="p-3" style={{ borderTop: "1px solid var(--border)" }}>
        <div className="flex min-w-0 items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => onDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
            placeholder="Xabar yozing…"
            rows={1}
            className="max-h-28 min-h-11 min-w-0 flex-1 resize-none rounded-2xl px-4 py-3 text-[15px] outline-none"
            style={{ background: "var(--surface-2)", color: "var(--text)" }}
          />
          <button aria-label="Yuborish" onClick={() => void send()} className="grad grid h-11 w-11 shrink-0 place-items-center rounded-full text-white shadow-lg"><Send size={18} /></button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button aria-label="Emoji" onClick={() => setEmojiOpen((v) => !v)} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--text-2)" }}><Smile size={19} /></button>
          <button aria-label="Rasm" onClick={() => imgInput.current?.click()} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--text-2)" }}><ImageIcon size={19} /></button>
          <button aria-label="Fayl" onClick={() => fileInput.current?.click()} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--text-2)" }}><Paperclip size={19} /></button>
          <button aria-label="Dumaloq video" onClick={() => void startRec("circle")} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--text-2)" }}><CircleDot size={19} /></button>
          <button aria-label="Ovozli xabar" onClick={() => void startRec("voice")} className="grid h-10 w-10 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--text-2)" }}><Mic size={19} /></button>
        </div>
        {emojiOpen && (
          <div className="mt-2 flex flex-wrap gap-1 rounded-2xl p-2" style={{ background: "var(--surface-2)" }}>
            {EMOJIS.map((e) => <button key={e} onClick={() => setDraft((d) => d + e)} className="rounded-xl px-2 py-1 text-2xl transition-transform hover:scale-110">{e}</button>)}
          </div>
        )}
        <input ref={imgInput} type="file" accept="image/*" className="hidden" onChange={(e) => { void pickFile(e.target.files?.[0], "image"); e.currentTarget.value = ""; }} />
        <input ref={fileInput} type="file" className="hidden" onChange={(e) => { void pickFile(e.target.files?.[0], "file"); e.currentTarget.value = ""; }} />
      </div>
    </div>
  ) : (
    <div className="hidden min-h-[620px] min-w-0 flex-col items-center justify-center gap-3 rounded-[28px] bg-surface shadow-sm lg:flex" style={{ border: "1px solid var(--border)" }}>
      <span className="grad grid h-16 w-16 place-items-center rounded-3xl text-3xl text-white shadow-lg">💬</span>
      <p className="font-bold" style={{ color: "var(--text)" }}>Suhlatni tanlang</p>
      <p className="max-w-xs text-center text-sm" style={{ color: "var(--text-3)" }}>Chat ro&apos;yxatidan suhbat tanlang yoki yangi odam bilan boshlang. Ovozli va video qo&apos;ng&apos;iroqlar ham mavjud.</p>
    </div>
  );

  /* Mobil thread rejimi: faqat panel */
  if (isThreadRoute && typeof window !== "undefined" && window.innerWidth < 1024) {
    return <section className="px-2 pb-4 pt-2">{threadPanel}</section>;
  }

  return (
    <section className="min-w-0 px-2 pb-4 pt-2 sm:px-4">
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <div className={activeId ? "hidden lg:block" : ""}>{listCard}</div>
        <div className={activeId ? "" : "hidden lg:block"}>{threadPanel}</div>
      </div>

      {/* --- STORIS KO'RUVCHI (modal) --- */}
      {storyView && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/95 pb-6 pt-4 text-white">
          <div className="mx-auto flex min-h-full w-full max-w-md flex-col items-center justify-center px-4">
            <div className="w-full">
              <div className="flex gap-1">
                {storyPosts.map((_, i) => (
                  <div key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
                    <div className={`h-full bg-white ${i < storyView.idx ? "w-full" : i === storyView.idx ? "story-progress" : "w-0"}`} />
                  </div>
                ))}
              </div>
              <div className="mt-4 flex items-center gap-3">
                <PAvatar name={storyView.author.author.name} src={storyView.author.author.avatarUrl} size={40} />
                <div className="flex-1">
                  <b>{storyView.author.author.name}</b>
                  <div className="text-xs text-white/70">{storyPosts.length} storis</div>
                </div>
                <button aria-label="Yopish" onClick={() => setStoryView(null)} className="grid h-10 w-10 place-items-center rounded-full bg-white/15"><X /></button>
              </div>
            </div>
            {(() => {
              const p = storyPosts[storyView.idx];
              if (!p) return null;
              return (
                <div className="relative mt-4 flex aspect-[9/16] max-h-[58vh] w-full items-center justify-center overflow-hidden rounded-[28px]" style={{ background: `linear-gradient(160deg, hsl(${hueFrom(p.author.name)} 60% 40%), hsl(${(hueFrom(p.author.name) + 80) % 360} 60% 30%))` }}>
                  {p.mediaType === "video" ? (
                    <video src={p.mediaUrl} className="h-full w-full object-cover" autoPlay muted={false} controls />
                  ) : (
                    <img src={p.mediaUrl} alt="storis" className="h-full w-full object-cover" />
                  )}
                  {p.caption && <p className="absolute bottom-16 left-0 right-0 px-6 text-center text-lg font-bold leading-snug [overflow-wrap:anywhere]">{p.caption}</p>}
                  <button aria-label="Oldingi" onClick={() => setStoryView((v) => v && { ...v, idx: Math.max(0, v.idx - 1) })} className="absolute left-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/35"><ChevronLeft /></button>
                  <button aria-label="Keyingi" onClick={() => setStoryView((v) => v && { ...v, idx: Math.min(storyPosts.length - 1, v.idx + 1) })} className="absolute right-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/35"><ChevronRight /></button>
                </div>
              );
            })()}
            <div className="mt-4 flex w-full items-center gap-2">
              <input value={storyReply} onChange={(e) => setStoryReply(e.target.value)} placeholder="Storisga javob yozing…" className="flex-1 rounded-full border border-white/25 bg-transparent px-4 py-3 text-sm outline-none placeholder:text-white/60" />
              <button onClick={() => void sendStoryReply()} className="grad grid h-11 w-11 place-items-center rounded-full text-white"><Send size={18} /></button>
            </div>
            <div className="mt-3 flex gap-2">
              {["❤️", "🔥", "😍", "👏"].map((e) => (
                <button key={e} onClick={() => toast(`${e} reaksiya yuborildi`, "ok")} className="rounded-full bg-white/15 px-4 py-2 text-xl">{e}</button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* --- STORIS QO'SHISH (modal) --- */}
      {storyModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 pb-6 pt-4 backdrop-blur-sm">
          <div className="mx-auto flex min-h-full w-full max-w-md items-center justify-center px-4">
            <div className="w-full rounded-[28px] bg-surface p-5 shadow-2xl">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-extrabold" style={{ color: "var(--text)" }}>Yangi storis</h2>
                <button aria-label="Yopish" onClick={() => setStoryModal(false)} style={{ color: "var(--text-2)" }}><X /></button>
              </div>
              <textarea value={storyText} onChange={(e) => setStoryText(e.target.value)} placeholder="Storis matnini yozing…" rows={3} className="mt-4 w-full resize-none rounded-2xl px-4 py-3 outline-none" style={{ background: "var(--surface-2)", color: "var(--text)" }} />
              <button onClick={() => void addStory()} className="grad mt-4 w-full rounded-2xl py-3.5 font-bold text-white">Joylash</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
