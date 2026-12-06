"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Modal, useApp } from "@/components/providers";
import { Icon, type IconName } from "@/components/icons";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { ListItem } from "@/components/ui/ListItem";
import { Skeleton } from "@/components/ui/Skeleton";
import { IconButton } from "@/components/ui/IconButton";
import { Menu } from "@/components/ui/Menu";
import { Textarea } from "@/components/ui/Textarea";
import { ChatRow } from "@/components/ui/ChatRow";
import { ContextMenu } from "@/components/ui/ContextMenu";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { api, clockTime, dayLabel, formatCount, timeAgo } from "@/lib/client";
import { useCall } from "@/components/CallEngine";
import type { ChatDTO, MessageDTO, UserLite } from "@/lib/types";
import { outboxAdd, outboxAll, outboxRemove, type OutboxItem } from "@/lib/outbox";
import { makeT, intlLocale } from "@/i18n";
import dynamic from "next/dynamic";
// TASK 12: modallar va LivePanel faqat ochilganda yuklanadi (asosiy chat bundle'dan tashqarida)
const ChannelManager = dynamic(() => import("@/components/ChannelExtras").then((m) => ({ default: m.ChannelManager })));
const CreateChatModal = dynamic(() => import("@/components/ChannelExtras").then((m) => ({ default: m.CreateChatModal })));
const DiscoverChannels = dynamic(() => import("@/components/ChannelExtras").then((m) => ({ default: m.DiscoverChannels })));
const LivePanel = dynamic(() => import("@/components/ChannelExtras").then((m) => ({ default: m.LivePanel })));

function inCall() {
  return typeof window !== "undefined" && !["idle", "ended", undefined].includes((window as unknown as { __g50call?: string }).__g50call);
}

/* TASK 4 — oxirgi xabar oldindan ko'rinishi: bir qator, ilova turlari belgisi bilan */
function previewOf(c: ChatDTO, myId?: string): { text: string; icon: IconName | null } {
  const m = c.lastMessage;
  if (!m) return { text: "Xabar yo'q", icon: null };
  const prefix = m.senderId === myId ? "Siz: " : "";
  if (m.kind === "image") return { text: `${prefix}Rasm`, icon: "image" };
  if (m.kind === "video") return { text: `${prefix}Video`, icon: "video" };
  if (m.kind === "audio" || m.kind === "voice") return { text: `${prefix}Ovozli xabar`, icon: "mic" };
  if (m.kind === "file") return { text: `${prefix}Fayl`, icon: "clip" };
  return { text: prefix + (m.body ?? "").replace(/\s+/g, " ").trim(), icon: null };
}

const QUICK_EMOJI = ["❤", "🔥", "👍", "😂", "😮", "😢", "🙏", "🎉"];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(",")[1] ?? "");
    fr.onerror = () => reject(new Error("Fayl o'qilmadi"));
    fr.readAsDataURL(file);
  });
}

type Suggestion = UserLite & { hasChat?: boolean; isFollowing?: boolean };

async function uploadMedia(f: File): Promise<string> {
  // 1) presign (to'g'ridan-to'g'ri R2) — imkon qadar; xatolik bo'lsa zaxira yo'l
  try {
    const pres = await api<{ key: string; url: string; publicUrl: string }>(
      `/api/media?presign=1&ct=${encodeURIComponent(f.type || "application/octet-stream")}&name=${encodeURIComponent(f.name || "file.bin")}`,
    );
    const up = await fetch(pres.url, { method: "PUT", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f });
    if (up.ok) return pres.publicUrl;
  } catch {
    // presign mavjud emas — zaxira yo'lga o'tish
  }
  // 2) zaxira: Worker orqali yuklash
  const fd = new FormData();
  fd.append("file", f);
  const r2 = await (await fetch("/api/media", { method: "POST", body: fd })).json() as { url: string };
  return r2.url;
}

export function ChatsClient({ suggestions, initialActiveId }: { suggestions?: Suggestion[]; initialActiveId?: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const { user, toast, settings, setChatOpen, openSearch } = useApp();
  const callEngine = useCall();
  const [chats, setChats] = useState<ChatDTO[]>([]);
  const [sugg, setSugg] = useState<Suggestion[]>(suggestions ?? []);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(initialActiveId ?? params.get("c"));
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState<MessageDTO | null>(null);
  const [filter, setFilter] = useState<"all" | "unread" | "direct" | "groups" | "channels">("all");
  const [search, setSearch] = useState("");
  const [composer, setComposer] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [groupTitle, setGroupTitle] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [chatInfo, setChatInfo] = useState(false);
  const [emojiFor, setEmojiFor] = useState<string | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [mediaUrl, setMediaUrl] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const active = useMemo(() => chats.find((c) => c.id === activeId) ?? null, [chats, activeId]);
  const T = useMemo(() => makeT(settings.language), [settings.language]);

  /* AppShell'ga chat ochiq/yopiq holatini xabar qilamiz — pastki nav yashiriladi */
  useEffect(() => {
    setChatOpen(Boolean(activeId));
    return () => setChatOpen(false);
  }, [activeId, setChatOpen]);

  /* TASK 4 — yangi chat sheet + swipe + context menu */
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [hintDismissed, setHintDismissed] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      setHintDismissed(localStorage.getItem("g50-hint-dismissed") === "1");
    } catch {
      setHintDismissed(false);
    }
  }, []);
  const [revealedId, setRevealedId] = useState<string | null>(null);
  const swipeStart = useRef<{ x: number; chatId: string } | null>(null);
  const [ctx, setCtx] = useState<{ chat: ChatDTO; x: number; y: number } | null>(null);
  const ctxRef = useRef<HTMLDivElement | null>(null);
  const lpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function openCtx(e: React.MouseEvent, chat: ChatDTO) {
    e.preventDefault();
    cancelLongPress();
    setCtx({ chat, x: e.clientX, y: e.clientY });
  }

  function startLongPress(e: React.TouchEvent, chat: ChatDTO) {
    const t = e.touches[0];
    if (!t) return;
    const x = t.clientX;
    const y = t.clientY;
    cancelLongPress();
    lpTimer.current = setTimeout(() => setCtx({ chat, x, y }), 500);
  }

  function cancelLongPress() {
    if (lpTimer.current) {
      clearTimeout(lpTimer.current);
      lpTimer.current = null;
    }
  }

  useEffect(() => {
    if (!ctx) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && setCtx(null);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [ctx]);

  const ctxPos = useMemo(() => {
    if (!ctx) return {} as React.CSSProperties;
    const W = 232;
    const H = 5 * 44 + 44;
    const left = Math.max(16, Math.min(ctx.x, window.innerWidth - W - 16));
    const top = Math.max(8, Math.min(ctx.y, window.innerHeight - H - 8));
    return { top, left, minWidth: 208, maxWidth: "100%" } as React.CSSProperties;
  }, [ctx]);

  async function chatAction(chat: ChatDTO, action: string) {
    try {
      await api(`/api/chats/${chat.id}`, { method: "POST", body: { action } });
      await loadChats();
      toast(action === "pin" ? "Chat qadaldi" : action === "unpin" ? "Qadamdan chiqarildi" : action === "mute" ? "Ovoz o'chirildi" : "Ovoz yoqildi", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Bajarilmadi", "err");
    }
  }

  async function clearHistory(chat: ChatDTO) {
    try {
      await api(`/api/chats/${chat.id}`, { method: "POST", body: { action: "clear" } });
      toast("Tarix tozalandi", "ok");
      if (activeId === chat.id) loadMessages(chat.id);
      await loadChats();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Tozalanmadi", "err");
    }
  }

  async function removeChat(chat: ChatDTO) {
    try {
      const mode = chat.type === "direct" ? "hide" : "leave";
      await api(`/api/chats/${chat.id}?mode=${mode}`, { method: "DELETE" });
      toast(mode === "hide" ? "Chat ro'yxatdan o'chirildi" : "Tark etildi", "ok");
      if (activeId === chat.id) setActiveId(null);
      await loadChats();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Bajarilmadi", "err");
    }
  }

  async function sendPicked(e: React.ChangeEvent<HTMLInputElement>, kind?: "image") {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    try {
      const url = await uploadMedia(f);
      await send(kind ?? (f.type.startsWith("video") ? "video" : "image"), url);
      toast(`Yuklandi (${Math.round(f.size / 1024)} KB) va yuborildi`, "ok");
      setAttachOpen(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Yuklanmadi", "err");
    }
  }

  function inviteFriend() {
    const link = user?.username ? `https://50gram.uz/u/${user.username}` : "https://50gram.uz";
    const text = `${T("share.inviteText")}: ${link}`;
    if (navigator.share) {
      navigator.share({ title: "50gram", text, url: link }).catch(() => undefined);
    } else {
      navigator.clipboard?.writeText(text).then(
        () => toast(T("share.copied"), "ok"),
        () => toast("Havolani nusxalab bo'lmadi", "err"),
      );
    }
  }

  /* Swipe: chapga — amallar ochiladi; o'ngga — qadash */
  function startSwipe(e: React.TouchEvent, chat: ChatDTO) {
    const t = e.touches[0];
    if (!t) return;
    swipeStart.current = { x: t.clientX, chatId: chat.id };
  }
  function moveSwipe(e: React.TouchEvent, chat: ChatDTO) {
    const st = swipeStart.current;
    if (!st || st.chatId !== chat.id) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - st.x;
    if (dx < -80) setRevealedId(chat.id);
    if (dx > 80) {
      setRevealedId(null);
      swipeStart.current = null;
      void chatAction(chat, chat.pinned ? "unpin" : "pin");
    }
  }
  function endSwipe() {
    swipeStart.current = null;
  }

  const loadChats = useCallback(async () => {
    /* Kesh: chat ro'yxati darhol ko'rinadi (Slow 3G < 1s) */
    try {
      const cached = localStorage.getItem("g50-chats-cache");
      if (cached) {
        const parsed = JSON.parse(cached) as ChatDTO[];
        setChats(parsed);
        setLoading(false);
      }
    } catch {
      /* ignore */
    }
    try {
      const res = await api<{ chats: ChatDTO[]; suggestions: Suggestion[] }>("/api/chats");
      setChats(res.chats);
      setSugg(res.suggestions);
      try {
        localStorage.setItem("g50-chats-cache", JSON.stringify(res.chats.slice(0, 50)));
      } catch {
        /* ignore */
      }
    } catch (e) {
      if (!navigator.onLine) {
        setLoading(false);
        return;
      }
      toast(e instanceof Error ? e.message : "Chatlarni yuklab bo'lmadi", "err");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadChats();
    const t = setInterval(() => { if (document.visibilityState === "visible" && !inCall()) loadChats(); }, 20000);
    return () => clearInterval(t);
  }, [loadChats]);

  const loadMessages = useCallback(async (chatId: string) => {
    /* Kesh: oxirgi 50 xabar darhol ko'rinadi, keyin fon rejimida yangilanadi */
    try {
      const cached = localStorage.getItem(`g50-msgs-${chatId}`);
      if (cached) setMessages(JSON.parse(cached) as MessageDTO[]);
    } catch {
      /* ignore */
    }
    try {
      const res = await api<{ messages: MessageDTO[] }>(`/api/chats/${chatId}/messages`);
      setMessages(res.messages.slice(-50));
      try {
        localStorage.setItem(`g50-msgs-${chatId}`, JSON.stringify(res.messages.slice(-50)));
      } catch {
        /* ignore */
      }
    } catch {
      if (!navigator.onLine) return; /* offline: keshdagi qoladi */
      setMessages([]);
    }
  }, []);

  /* TASK 10 — outbox: aloqa qaytganda navbatni yuborish */
  const [failedIds, setFailedIds] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    async function drain() {
      const items = await outboxAll();
      for (const it of items) {
        if (cancelled) return;
        try {
          await api(`/api/chats/${it.chatId}/messages`, {
            method: "POST",
            body: { text: it.body, kind: it.mediaKind ?? "text", mediaUrl: it.mediaUrl },
          });
          await outboxRemove(it.clientMessageId);
          setMessages((m) => m.filter((x) => x.id !== it.clientMessageId));
        } catch {
          const attempts = it.attempts + 1;
          if (attempts >= 3) {
            setFailedIds((f) => (f.includes(it.clientMessageId) ? f : [...f, it.clientMessageId]));
          } else {
            await outboxAdd({ ...it, attempts });
          }
        }
      }
      if (!cancelled) loadChats();
    }
    const onOnline = () => void drain();
    window.addEventListener("online", onOnline);
    if (navigator.onLine) void drain();
    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!activeId) return;
    loadMessages(activeId);
    const t = setInterval(() => { if (document.visibilityState === "visible" && !inCall()) loadMessages(activeId); }, 5000);
    return () => clearInterval(t);
  }, [activeId, loadMessages]);

  /* TASK 5 — foydalanuvchi tepada bo'lsa avtomatik scroll qilmaymiz */
  const listRef = useRef<HTMLDivElement | null>(null);
  const stickToBottom = useRef(true);
  const prevChat = useRef<string | null>(null);
  const [isTouch, setIsTouch] = useState(false);
  const [emojiBar, setEmojiBar] = useState(false);

  useEffect(() => {
    setIsTouch(window.matchMedia?.("(pointer: coarse)").matches ?? false);
  }, []);

  function onListScroll() {
    const el = listRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    /* Tepaga yaqinlashganda oynani kengaytirish (10 000 xabar ham 60 dona mount qiladi) */
    if (el.scrollTop < 200) setWindowSize((w) => Math.min(w + 60, 2000));
  }

  const [newBelow, setNewBelow] = useState(0);
  const [windowSize, setWindowSize] = useState(60); /* TASK 14 — faqat ko'rinadigan oyna + buffer */
  const [inChatSearch, setInChatSearch] = useState(false);
  const [chatQuery, setChatQuery] = useState("");

  useEffect(() => {
    if (prevChat.current !== activeId) {
      stickToBottom.current = true;
      prevChat.current = activeId;
      setNewBelow(0);
      setInChatSearch(false);
      setChatQuery("");
    }
    if (stickToBottom.current) {
      const el = listRef.current;
      if (el) el.scrollTo({ top: el.scrollHeight, behavior: settings.motion ? "smooth" : "auto" });
      setNewBelow(0);
    } else {
      setNewBelow((n) => n + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, activeId]);

  const visibleChats = useMemo(() => {
    let list = chats;
    if (filter === "unread") list = list.filter((c) => c.unread > 0);
    if (filter === "direct") list = list.filter((c) => c.type === "direct");
    if (filter === "groups") list = list.filter((c) => c.type === "group");
    if (filter === "channels") list = list.filter((c) => c.type === "channel");
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((c) => c.title.toLowerCase().includes(q) || (c.peer?.username ?? "").includes(q));
    }
    // Qadamga tushirilgan chatlar birinchi chiqadi
    return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [chats, filter, search]);

  async function openChatWith(peerId: string) {
    try {
      const res = await api<{ id: string }>("/api/chats", { method: "POST", body: { type: "direct", peerId } });
      await loadChats();
      setActiveId(res.id);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Chat ochilmadi", "err");
    }
  }

  async function send(kind: "text" | "image" | "video" = "text", media?: string) {
    if (!activeId) return;
    const text = draft.trim();
    if (!text && !media) return;
    setDraft("");
    const optimistic: MessageDTO = {
      id: `tmp-${Date.now()}`,
      chatId: activeId,
      senderId: user?.id ?? "",
      sender: user ? { id: user.id, username: user.username, name: user.name, avatarUrl: user.avatarUrl, verified: user.verified, premium: user.premium, status: "online" } : null,
      kind: media ? (kind === "video" ? "video" : "image") : "text",
      body: text || null,
      mediaUrl: media ?? null,
      replyToId: reply?.id ?? null,
      replyPreview: reply ? { id: reply.id, name: reply.sender?.name ?? "", body: reply.body ?? "" } : null,
      forwardedFrom: null,
      views: 0,
      edited: false,
      deleted: false,
      blockHeight: null,
      blockHash: null,
      reactions: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((m) => [...m, optimistic]);
    setReply(null);
    setAttachOpen(false);
    try {
      await api(`/api/chats/${activeId}/messages`, {
        method: "POST",
        body: { text, kind: optimistic.kind, mediaUrl: media ?? undefined, replyToId: reply?.id ?? undefined },
      });
      // Optimistic xabar ko'rsatilgan — reload fon rejimida (UI bloklanmaydi)
      setTimeout(() => { loadMessages(activeId); loadChats(); }, 400);
    } catch (e) {
      /* TASK 10 — offline: navbatga tushadi, aloqa qaytganda avtomatik yuboriladi */
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await outboxAdd({
          clientMessageId: optimistic.id,
          chatId: activeId,
          body: text,
          mediaUrl: media ?? undefined,
          mediaKind: optimistic.kind as OutboxItem["mediaKind"],
          createdAt: Date.now(),
          attempts: 0,
        });
        setDraft("");
        return;
      }
      setMessages((m) => m.filter((x) => x.id !== optimistic.id));
      setDraft(text);
      toast(e instanceof Error ? e.message : "Yuborilmadi", "err");
    }
  }

  async function react(msg: MessageDTO, emoji: string) {
    try {
      await api(`/api/messages/${msg.id}`, { method: "PATCH", body: { emoji } });
      setEmojiFor(null);
      await loadMessages(msg.chatId);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Reaksiya qo'yilmadi", "err");
    }
  }

  async function removeMessage(msg: MessageDTO) {
    try {
      const res = await api<{ height: number | null }>(`/api/messages/${msg.id}`, { method: "DELETE" });
      toast("Xabar o'chirildi", "ok");
      await loadMessages(msg.chatId);
    } catch (e) {
      toast(e instanceof Error ? e.message : "O'chirilmadi", "err");
    }
  }

  async function createGroup() {
    if (picked.length < 1) return toast("Kamida bitta a'zo tanlang", "err");
    try {
      const res = await api<{ id: string; block: { height: number } }>("/api/chats", {
        method: "POST",
        body: { type: "group", title: groupTitle, memberIds: picked },
      });
      setComposer(false);
      setGroupTitle("");
      setPicked([]);
      await loadChats();
      setActiveId(res.id);
      toast("Guruh yaratildi", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Guruh yaratilmadi", "err");
    }
  }

  const lastTypingSent = useRef(0);
  function onDraftChange(v: string) {
    setDraft(v);
    if (!activeId || !settings.typingIndicator) return;
    const now = Date.now();
    if (now - lastTypingSent.current < 2500) return; // har tugma bosishda so'rov yubormaymiz
    lastTypingSent.current = now;
    api(`/api/chats/${activeId}/messages`, { method: "POST", body: { typing: true } }).catch(() => undefined);
  }

  const grouped = useMemo(() => {
    const out: { label: string; items: MessageDTO[] }[] = [];
    for (const m of messages) {
      const label = dayLabel(m.createdAt);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(m);
      else out.push({ label, items: [m] });
    }
    return out;
  }, [messages]);

  return (
    <div className="flex h-full">
      {/* CHAT LIST — TASK 4: WhatsApp uslubi */}
      <section className={`list-w relative flex shrink-0 flex-col border-r border-border ${activeId ? "hidden md:flex" : "flex"}`} style={{ background: "var(--bg)" }}>
        {/* 1. Header: "50gram" + qidiruv + yangi xabar */}
        <div className="flex min-h-14 shrink-0 items-center gap-1 px-3" style={{ height: "var(--header-h)", background: "var(--bg-subtle)" }}>
          <h1 className="min-w-0 flex-1 truncate t-title">{T("chats.title")}</h1>
          <IconButton icon="search" label="Qidirish" onClick={openSearch} />
          <IconButton icon="plus" label="Yangi xabar" className="md:hidden" onClick={() => setNewChatOpen(true)} />
          <Button variant="secondary" size="md" className="hidden md:inline-flex" onClick={() => setNewChatOpen(true)}>
            <Icon name="plus" size={15} /> Yangi chat
          </Button>
        </div>

        {/* 2. Qo'ng'iroqlar qatori */}
        <button
          onClick={() => router.push("/app/chats/calls")}
          className="flex min-h-11 items-center gap-3 border-b border-border px-4 text-left transition-colors hover:bg-bg-subtle"
          style={{ transitionDuration: "var(--fast)" }}
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-text-2">
            <Icon name="phone" size={19} />
          </span>
          <span className="min-w-0 flex-1 t-label text-text-2">{T("chats.calls")}</span>
          <Icon name="chevron" size={14} className="shrink-0 text-text-3" />
        </button>

        {/* 3. Filtr chips (36px, r-full; tegish maydoni 44px) */}
        <div className="no-bar flex shrink-0 gap-1.5 overflow-x-auto px-3 py-2">
          {([["all", "chats.filter.all"], ["unread", "chats.filter.unread"], ["direct", "chats.filter.direct"], ["groups", "chats.filter.groups"], ["channels", "chats.filter.channels"]] as const).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`grid h-11 min-w-11 shrink-0 place-items-center rounded-full px-3 py-1 t-label font-medium transition-colors`}
              style={{
                background: filter === k ? "var(--brand-soft)" : "var(--surface-2)",
                color: filter === k ? "var(--brand-dark)" : "var(--text-2)",
                transitionDuration: "var(--fast)",
              }}
              aria-pressed={filter === k}
            >
              {T(label)}
            </button>
          ))}
        </div>

        {/* 5. Ro'yxat */}
        <div className="scroll-thin relative min-h-0 flex-1 overflow-y-auto">
          {loading && (
            <div aria-hidden="true">
              {Array.from({ length: 7 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-3 py-3">
                  <Skeleton shape="circle" className="h-12 w-12" />
                  <span className="flex min-w-0 flex-1 flex-col gap-2">
                    <Skeleton className="w-1/3" />
                    <Skeleton className="w-2/3" />
                  </span>
                </div>
              ))}
            </div>
          )}

          {!loading && visibleChats.length === 0 && chats.length === 0 && !hintDismissed && (
            <button
              onClick={() => { setHintDismissed(true); try { localStorage.setItem("g50-hint-dismissed", "1"); } catch { /* ignore */ } }}
              className="mx-3 mt-3 flex w-auto items-start gap-3 rounded-md border border-border bg-brand-soft px-4 py-3 text-left"
              style={{ borderRadius: "var(--r-md)" }}
            >
              <Icon name="bolt" size={16} className="mt-0.5 shrink-0 text-brand-dark" />
              <span className="min-w-0 flex-1 t-label text-text">{T("chats.hint")}</span>
              <Icon name="close" size={13} className="shrink-0 text-text-3" />
            </button>
          )}
          {!loading && visibleChats.length === 0 && chats.length === 0 && hintDismissed === false && (
            <EmptyState
              icon="chat"
              title={T("chats.empty.title")}
              hint={T("chats.empty.hint")}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="primary" onClick={() => router.push("/app/people")}>{T("chats.empty.find")}</Button>
                  <Button variant="secondary" onClick={inviteFriend}>{T("chats.empty.invite")}</Button>
                </div>
              }
            />
          )}
          {!loading && visibleChats.length === 0 && chats.length > 0 && (
            <div className="px-4 py-10 text-center t-label text-text-3">Bu filtrda chat yo&apos;q</div>
          )}

          {visibleChats.map((c) => {
            const on = c.id === activeId;
            const pv = previewOf(c, user?.id);
            const revealed = revealedId === c.id;
            return (
              <div key={c.id} className="relative overflow-hidden">
                {/* swipe-left ochiladigan amallar */}
                {revealed && (
                  <div className="absolute inset-y-0 right-0 z-0 flex">
                    <button
                      onClick={() => { setRevealedId(null); void chatAction(c, c.muted ? "unmute" : "mute"); }}
                      className="grid w-20 place-items-center t-label font-medium text-white"
                      style={{ background: "var(--warning)" }}
                      aria-label={c.muted ? T("ctx.unmute") : T("ctx.mute")}
                    >
                      <Icon name="mute" size={18} />
                    </button>
                    <button
                      onClick={() => { setRevealedId(null); void removeChat(c); }}
                      className="grid w-20 place-items-center t-label font-medium text-white"
                      style={{ background: "var(--danger)" }}
                      aria-label={T("ctx.delete")}
                    >
                      <Icon name="trash" size={18} />
                    </button>
                  </div>
                )}
                <ChatRow
                  className={revealed ? "-translate-x-40" : ""}
                  name={c.title}
                  src={c.avatarUrl}
                  online={c.type === "direct" ? c.peer?.status === "online" : undefined}
                  time={timeAgo(c.lastMessageAt)}
                  preview={pv.text}
                  previewIcon={pv.icon ?? undefined}
                  unread={c.unread}
                  muted={c.muted}
                  pinned={c.pinned}
                  selected={on}
                  onClick={() => { setRevealedId(null); setActiveId(c.id); }}
                  onContextMenu={(e) => openCtx(e, c)}
                  onTouchStart={(t) => { startLongPress(t, c); startSwipe(t, c); }}
                  onTouchEnd={() => { cancelLongPress(); endSwipe(); }}
                  onTouchMove={(t) => moveSwipe(t, c)}
                />
              </div>
            );
          })}

          {!loading && sugg.length > 0 && (
            <div className="mt-4 px-3 pb-4">
              <p className="mb-2 px-1 t-label font-medium uppercase tracking-[0.08em] text-text-3">
                Yangi suhbat boshlash
              </p>
              <div className="no-bar flex gap-2 overflow-x-auto pb-2">
                {sugg.slice(0, 8).map((sg) => (
                  <button key={sg.id} onClick={() => openChatWith(sg.id)} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5 rounded-md p-2 transition-colors hover:bg-bg-subtle">
                    <Avatar name={sg.name} src={sg.avatarUrl} size={42} online={sg.status === "online"} verified={sg.verified} />
                    <span className="w-full truncate text-center t-micro text-text-2">{sg.name.split(" ")[0]}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <DiscoverChannels onJoined={(id) => { loadChats(); setActiveId(id); }} />
        </div>

        {/* FAB — 56px, brand, mobil xolos (desktopda header'dagi inline tugma) */}
        <button
          onClick={() => setNewChatOpen(true)}
          className="absolute bottom-4 right-4 grid h-14 w-14 place-items-center rounded-full text-white shadow-[var(--shadow-md)] md:hidden"
          style={{ background: "var(--brand)" }}
          aria-label={T("chats.newMessage")}
        >
          <Icon name="edit" size={22} />
        </button>

        {/* Yangi chat sheet */}
        <BottomSheet open={newChatOpen} onClose={() => setNewChatOpen(false)} title={T("chats.newMessage")}>
          <ListItem
            leadingIcon="chat"
            title={T("chats.newChat")}
            subtitle="Odamlar ro'yxatidan tanlang"
            onClick={() => { setNewChatOpen(false); router.push("/app/people"); }}
          />
          <ListItem
            leadingIcon="users"
            title={T("chats.newGroup")}
            onClick={() => { setNewChatOpen(false); setCreateOpen(true); }}
          />
          <ListItem
            leadingIcon="bolt"
            title={T("chats.newChannel")}
            onClick={() => { setNewChatOpen(false); setCreateOpen(true); }}
          />
          <ListItem
            leadingIcon="share"
            title="Do'stni taklif qilish"
            subtitle="Havolani ulashing"
            onClick={() => { setNewChatOpen(false); inviteFriend(); }}
          />
        </BottomSheet>

        {/* Long-press / right-click menyu */}
        <ContextMenu
          position={ctx ? { x: ctx.x, y: ctx.y } : null}
          title={ctx?.chat.title}
          onClose={() => setCtx(null)}
          items={
            ctx
              ? [
                  { icon: "mute" as IconName, label: ctx.chat.muted ? T("ctx.unmute") : T("ctx.mute"), onClick: () => void chatAction(ctx.chat, ctx.chat.muted ? "unmute" : "mute") },
                  { icon: "pin" as IconName, label: ctx.chat.pinned ? T("ctx.unpin") : T("ctx.pin"), onClick: () => void chatAction(ctx.chat, ctx.chat.pinned ? "unpin" : "pin") },
                  { icon: "trash" as IconName, label: ctx.chat.type === "direct" ? T("ctx.deleteChat") : ctx.chat.type === "group" ? T("ctx.leaveGroup") : T("ctx.leaveChannel"), danger: true, onClick: () => void removeChat(ctx.chat) },
                ]
              : []
          }
        />
      </section>

      {/* THREAD */}
      <section className={`min-w-0 flex-1 flex-col ${activeId ? "flex" : "hidden md:flex"}`}>
        {!active ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-50gram.png" alt="50gram" width={96} height={96} className="h-24 w-24 rounded-lg object-cover" />
            <p className="t-title">50gram</p>
            <p className="max-w-sm t-label text-text-2">
              Chapdan suhbatni tanlang yoki yangi yozishma boshlang. Xabarlaringiz shifrlangan holda saqlanadi.
            </p>
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              <Icon name="plus" size={15} /> Yozishma boshlash
            </Button>
          </div>
        ) : (
          <>
            <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-3 sm:px-4" style={{ height: "var(--header-h)" }}>
              <button onClick={() => setActiveId(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-text-2 transition-colors hover:bg-surface-2 md:hidden" aria-label="Orqaga">
                <Icon name="arrowLeft" size={20} />
              </button>
              <Avatar name={active.title} src={active.avatarUrl} size={36} online={active.type === "direct" ? active.peer?.status === "online" : undefined} />
              <button onClick={() => setChatInfo(true)} className="min-w-0 flex-1 text-left" aria-label="Chat ma'lumotlari">
                <p className="flex items-center gap-1 truncate t-name">
                  {active.title}
                  {active.peer?.verified && <Icon name="verified" size={12} style={{ color: "var(--accent-2)" }} />}
                </p>
                <p className="truncate t-label text-text-2">
                  {active.typing
                    ? T("chat.typing")
                    : active.type === "direct"
                      ? active.peer?.status === "online"
                        ? T("chat.online")
                        : `${T("chat.lastSeen")}: ${timeAgo(active.peer?.lastSeen ?? null)}`
                      : `${active.membersCount} ${T("chat.members")}`}
                </p>
              </button>
              {active.type === "direct" && active.peer && (
                <>
                  <IconButton
                    icon="phone"
                    label={T("chat.call")}
                    onClick={() => void callEngine.start({ id: active.peer!.id, name: active.peer!.name, avatarUrl: active.peer!.avatarUrl, username: active.peer!.username }, "audio")}
                  />
                  <IconButton
                    icon="video"
                    label={T("chat.video")}
                    onClick={() => void callEngine.start({ id: active.peer!.id, name: active.peer!.name, avatarUrl: active.peer!.avatarUrl, username: active.peer!.username }, "video")}
                  />
                </>
              )}
              <Menu
                label="Chat amallari"
                items={[
                  { icon: "search" as IconName, label: "Chatda qidirish", onClick: () => { setInChatSearch(true); setChatInfo(false); } },
                  { icon: "image" as IconName, label: "Media va fayllar", onClick: () => setChatInfo(true) },
                  { icon: "mute" as IconName, label: active.muted ? T("ctx.unmute") : T("ctx.mute"), onClick: () => void chatAction(active, active.muted ? "unmute" : "mute") },
                  { icon: "pin" as IconName, label: active.pinned ? T("ctx.unpin") : T("ctx.pin"), onClick: () => void chatAction(active, active.pinned ? "unpin" : "pin") },
                  ...(active.type === "direct" && active.peer
                    ? [
                        {
                          icon: "lock" as IconName,
                          label: "Bloklash",
                          danger: true,
                          onClick: () => {
                            void api("/api/blocks", { method: "POST", body: { userId: active.peer!.id } })
                              .then(() => toast(`${active.peer!.name} bloklandi`, "ok"))
                              .catch((e: unknown) => toast(e instanceof Error ? e.message : "Bloklandi", "err"));
                          },
                        },
                      ]
                    : []),
                  { icon: "refresh" as IconName, label: "Tarixni tozalash", danger: true, onClick: () => clearHistory(active) },
                  { icon: "trash" as IconName, label: active.type === "direct" ? "Chatni o'chirish" : "Tark etish", danger: true, onClick: () => removeChat(active) },
                ]}
              >
                {(open) => <IconButton icon="more" label="Chat amallari" onClick={open} />}
              </Menu>
            </header>
            {inChatSearch && (
              <div className="flex shrink-0 items-center gap-2 border-b border-border bg-surface px-3 py-2">
                <Input
                  autoFocus
                  value={chatQuery}
                  onChange={(e) => setChatQuery(e.target.value)}
                  placeholder={T("chat.search")}
                  aria-label={T("chat.search")}
                  leading={<Icon name="search" size={15} />}
                  className="h-9"
                />
                <IconButton icon="close" label="Yopish" onClick={() => { setInChatSearch(false); setChatQuery(""); }} />
              </div>
            )}
            <div ref={listRef} onScroll={onListScroll} className="scroll-thin relative min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6" style={{ background: "var(--bg-chat)" }}>
              {(() => {
                const total = messages.length;
                return total > windowSize ? (
                  <p className="mb-2 text-center t-micro text-text-3">
                    Yuqoriga scroll qiling — eski xabarlar yuklanadi ({total - windowSize} yashirin)
                  </p>
                ) : null;
              })()}
              {newBelow > 0 && (
                <button
                  onClick={() => {
                    stickToBottom.current = true;
                    const el = listRef.current;
                    if (el) el.scrollTo({ top: el.scrollHeight, behavior: settings.motion ? "smooth" : "auto" });
                    setNewBelow(0);
                  }}
                  className="pop sticky bottom-3 z-20 mx-auto flex items-center gap-2 rounded-full px-3 py-1.5 t-label font-medium text-white shadow-[var(--shadow-md)]"
                  style={{ background: "var(--brand)" }}
                >
                  {newBelow} {T("chat.newBelow")}
                  <Icon name="chevron" size={13} className="rotate-90" />
                </button>
              )}
              {(chatQuery.trim()
                ? grouped
                    .map((g) => ({ ...g, items: g.items.filter((m) => (m.body ?? "").toLowerCase().includes(chatQuery.trim().toLowerCase())) }))
                    .filter((g) => g.items.length > 0)
                : (() => {
                    /* windowing: jami itemlar sonini hisoblab, faqat oxirgi windowSize tasvirlanadi */
                    const flat = grouped.flatMap((g) => g.items);
                    const total = flat.length;
                    const cut = Math.max(0, total - windowSize);
                    let used = 0;
                    return grouped
                      .map((g) => {
                        const from = used;
                        used += g.items.length;
                        if (used <= cut) return { ...g, items: [] as typeof g.items, hidden: true };
                        const take = used - cut;
                        const items = g.items.slice(Math.max(0, g.items.length - take));
                        return { ...g, items, hidden: from < cut };
                      })
                      .filter((g) => g.items.length > 0 || g.hidden === undefined);
                  })()
              ).map((g) => (
                <div key={g.label}>
                  <div className="sticky top-2 z-10 my-3 flex justify-center">
                    <span className="rounded-full bg-surface-2 px-3 py-1 t-micro text-text-3">
                      {g.label}
                    </span>
                  </div>
                  <div className="mx-auto flex max-w-3xl flex-col">
                    {g.items.map((m, i) => {
                      const mine = m.senderId === user?.id;
                      const prev = g.items[i - 1];
                      const next = g.items[i + 1];
                      const GAP = 120000;
                      const groupedPrev = Boolean(prev && prev.senderId === m.senderId && Date.parse(m.createdAt) - Date.parse(prev.createdAt) < GAP);
                      const lastOfRun = !next || next.senderId !== m.senderId || Date.parse(next.createdAt) - Date.parse(m.createdAt) >= GAP;
                      const br = settings.bubbleStyle === "sharp" ? 6 : settings.bubbleStyle === "soft" ? 22 : 18;
                      return (
                        <div key={m.id} className={`group flex items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${groupedPrev ? "mt-0.5" : "mt-2"} first:mt-0`}>
                          {!mine && (
                            <div className="w-7 shrink-0">
                              {lastOfRun && m.sender && !groupedPrev && <Avatar name={m.sender.name} src={m.sender.avatarUrl} size={28} />}
                            </div>
                          )}
                          <div className="relative" style={{ maxWidth: "min(75%, 560px)" }}>
                            {m.replyPreview && (
                              <div className="mb-1 flex items-center gap-2 rounded-md bg-surface-2 px-2 py-1 text-xs" style={{ borderLeft: "3px solid var(--brand)" }}>
                                <span className="shrink-0 font-medium text-brand">{m.replyPreview.name}</span>
                                <span className="line-clamp-2 min-w-0 flex-1 text-text-2">{m.replyPreview.body}</span>
                              </div>
                            )}
                            <div
                              onDoubleClick={() => react(m, "❤")}
                              className="px-3 py-2 text-base"
                              style={{
                                background: mine ? "var(--bubble-out)" : "var(--bubble-in)",
                                color: "var(--text)",
                                border: mine ? "none" : "1px solid var(--border)",
                                borderRadius: "var(--r-bubble)",
                                borderBottomRightRadius: mine ? 2 : undefined,
                                borderBottomLeftRadius: mine ? undefined : 2,
                                opacity: m.id.startsWith("tmp-") ? 0.7 : 1,
                                boxShadow: "var(--shadow-sm)",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {!mine && !groupedPrev && active.type !== "direct" && (
                                <p className="mb-0.5 text-xs font-medium text-brand">
                                  {m.sender?.name}
                                </p>
                              )}
                              {m.deleted ? (
                                <p className="italic opacity-70">Bu xabar o'chirildi</p>
                              ) : (
                                <>
                                  {m.mediaUrl && (
                                    <div
                                      className="mb-1.5 overflow-hidden rounded-md bg-surface-2"
                                      style={{ maxWidth: 300, aspectRatio: m.kind === "video" ? "16 / 9" : "4 / 3" }}
                                    >
                                      {m.kind === "video" ? (
                                        <video src={m.mediaUrl} controls className="h-full w-full object-cover" />
                                      ) : (
                                        <img src={m.mediaUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                                      )}
                                    </div>
                                  )}
                                  {m.body && <p className="whitespace-pre-wrap text-sm leading-5">{m.body}</p>}
                                </>
                              )}
                              <p className="mt-0.5 flex items-center justify-end gap-1 t-micro text-text-3">
                                {m.id.startsWith("tmp-") && <Icon name="clock" size={11} />}
                                {failedIds.includes(m.id) && (
                                <button
                                  onClick={() => {
                                    setFailedIds((f) => f.filter((x) => x !== m.id));
                                    void outboxAll().then(async (items) => {
                                      const it = items.find((o) => o.clientMessageId === m.id);
                                      if (it) {
                                        await outboxAdd({ ...it, attempts: 0 });
                                      }
                                      window.dispatchEvent(new Event("online"));
                                    });
                                  }}
                                  className="font-medium text-danger underline"
                                >
                                  Qayta yuborish
                                </button>
                              )}
                              {m.blockHash && <span title="Himoyalangan" className="inline-flex"><Icon name="lock" size={10} /></span>}
                                {clockTime(m.createdAt, intlLocale(settings.language))}
                                {mine && settings.readReceipts && (
                                  <Icon
                                    name={m.id.startsWith("tmp-") ? "check" : "doubleCheck"}
                                    size={12}
                                    style={{ color: "var(--brand)" }}
                                  />
                                )}
                              </p>
                            </div>

                            {m.reactions.length > 0 && (
                              <div className={`mt-1 flex flex-wrap gap-1 ${mine ? "justify-end" : ""}`}>
                                {m.reactions.map((r) => (
                                  <button
                                    key={r.emoji}
                                    onClick={() => react(m, r.emoji)}
                                    className="rounded-full px-2 py-0.5 text-xs font-medium transition-transform hover:scale-105"
                                    style={{ background: r.mine ? "var(--brand-soft)" : "var(--surface-2)", color: r.mine ? "var(--brand)" : "var(--text-2)" }}
                                  >
                                    {r.emoji} {r.count}
                                  </button>
                                ))}
                              </div>
                            )}

                            <div className={`absolute -top-3 ${mine ? "right-full mr-1" : "left-full ml-1"} hidden items-center gap-0.5 group-hover:flex`}>
                              <button onClick={() => setEmojiFor(m.id)} className="grid h-8 w-8 place-items-center rounded-full text-text-2 hover:bg-surface-2" title="Reaksiya" aria-label="Reaksiya qo'shish">
                                <Icon name="smile" size={14} />
                              </button>
                              <button onClick={() => setReply(m)} className="grid h-8 w-8 place-items-center rounded-full text-text-2 hover:bg-surface-2" title="Javob" aria-label={T("chat.reply")}>
                                <Icon name="reply" size={14} />
                              </button>
                              {mine && (
                                <button onClick={() => removeMessage(m)} className="grid h-8 w-8 place-items-center rounded-full text-text-2 hover:bg-surface-2" title={T("ctx.delete")} aria-label="Xabarni o'chirish">
                                  <Icon name="trash" size={14} />
                                </button>
                              )}
                            </div>

                            {emojiFor === m.id && (
                              <div className="card pop absolute z-20 mt-1 flex gap-1 p-1.5" style={{ [mine ? "right" : "left"]: 0 }}>
                                {QUICK_EMOJI.map((e) => (
                                  <button key={e} onClick={() => react(m, e)} className="rounded-md px-1.5 py-1 text-base transition-transform hover:scale-125">
                                    {e}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div ref={endRef} />
            </div>
            <footer className="sticky bottom-0 shrink-0 border-t border-border bg-surface px-3 py-3 sm:px-4" style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}>
              {reply && (
                <div className="mx-auto mb-2 flex max-w-3xl items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-xs" style={{ borderLeft: "3px solid var(--brand)" }}>
                  <Icon name="reply" size={14} style={{ color: "var(--brand)" }} />
                  <span className="shrink-0 font-medium">{reply.sender?.name}</span>
                  <span className="min-w-0 flex-1 truncate text-text-2">{reply.body ?? "media"}</span>
                  <button onClick={() => setReply(null)} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-text-3 hover:bg-surface-3" aria-label="Javobni bekor qilish">
                    <Icon name="close" size={14} />
                  </button>
                </div>
              )}
              <div className="mx-auto flex w-full max-w-3xl items-end gap-2">
                <div className="relative shrink-0">
                  <IconButton icon="clip" label="Biriktirish" onClick={() => setAttachOpen((v) => !v)} />
                  <BottomSheet open={attachOpen} onClose={() => setAttachOpen(false)} title={T("chat.attach")}>
                    <label className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left transition-colors hover:bg-bg-subtle">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-text-2"><Icon name="image" size={18} /></span>
                      <span className="min-w-0 flex-1 t-label">{T("chat.attach.gallery")}</span>
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => void sendPicked(e, "image")} />
                    </label>
                    <label className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left transition-colors hover:bg-bg-subtle">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-text-2"><Icon name="camera" size={18} /></span>
                      <span className="min-w-0 flex-1 t-label">{T("chat.attach.camera")}</span>
                      <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void sendPicked(e, "image")} />
                    </label>
                    <label className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left transition-colors hover:bg-bg-subtle">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-text-2"><Icon name="clip" size={18} /></span>
                      <span className="min-w-0 flex-1 t-label">{T("chat.attach.file")}</span>
                      <input type="file" accept="image/*,video/*,application/*" className="hidden" onChange={(e) => void sendPicked(e, undefined)} />
                    </label>
                    <div className="mt-2 border-t border-border px-3 pt-3">
                      <p className="mb-2 t-micro uppercase tracking-[0.08em] text-text-3">{T("chat.attach.link")}</p>
                      <div className="flex gap-2">
                        <input className="input flex-1" placeholder="https://…/rasm.jpg" value={mediaUrl} onChange={(e) => setMediaUrl(e.target.value)} />
                        <Button variant="secondary" size="sm" onClick={() => { void send("image", mediaUrl); setAttachOpen(false); }} disabled={!mediaUrl}>{T("chat.send")}</Button>
                      </div>
                    </div>
                  </BottomSheet>
                </div>
                <Textarea
                  value={draft}
                  onChange={(e) => onDraftChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !isTouch && settings.enterToSend) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  maxRows={6}
                  className="min-w-0 flex-1"
                  placeholder={T("chat.placeholder")}
                  aria-label="Xabar matni"
                />
                <div className="relative shrink-0">
                  <IconButton icon="smile" label="Emojilar" onClick={() => setEmojiBar((v) => !v)} />
                  {emojiBar && (
                    <div className="card pop absolute bottom-12 right-0 z-20 grid w-56 grid-cols-6 gap-1 p-2 shadow-lg">
                      {QUICK_EMOJI.concat(["😀", "😅", "🤝", "✨", "🇺🇿", "🤔"]).map((e) => (
                        <button key={e} onClick={() => { setDraft((d) => d + e); setEmojiBar(false); }} className="grid h-9 w-9 place-items-center rounded-md text-lg transition-transform hover:scale-110" aria-label={`Emoji ${e}`}>
                          {e}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  onClick={() => send()}
                  disabled={!draft.trim()}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-accent-ink transition-colors disabled:pointer-events-none disabled:opacity-50"
                  style={{ background: "var(--brand)" }}
                  title="Yuborish"
                  aria-label="Yuborish"
                >
                  <Icon name={draft.trim() ? "send" : "mic"} size={18} />
                </button>
              </div>
              {!isTouch && (
                <p className="mx-auto mt-2 max-w-3xl text-xs text-text-3">
                  Enter — yuborish · Shift+Enter — yangi qator · ikki marta bosish — ❤ reaksiya
                </p>
              )}
            </footer>

          </>
        )}
      </section>

      <CreateChatModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(id) => {
          loadChats();
          setActiveId(id);
        }}
        people={sugg.map((x) => ({ id: x.id, name: x.name, avatarUrl: x.avatarUrl }))}
      />

      {/* YANGI GURUH */}
      <Modal open={composer} onClose={() => setComposer(false)} title="Yangi guruh yaratish">
        <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>
          Guruh nomi
        </label>
        <input className="input mb-4" value={groupTitle} onChange={(e) => setGroupTitle(e.target.value)} placeholder="Masalan: Oilaviy chat" />
        <p className="mb-2 text-xs font-medium uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>
          A'zolar ({picked.length} tanlandi)
        </p>
        <div className="scroll-thin max-h-64 space-y-1 overflow-y-auto pr-1">
          {sugg.map((s) => {
            const on = picked.includes(s.id);
            return (
              <button
                key={s.id}
                onClick={() => setPicked((p) => (on ? p.filter((x) => x !== s.id) : [...p, s.id]))}
                className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-surface-2"
                style={{ background: on ? "color-mix(in srgb,var(--accent) 12%, transparent)" : "transparent" }}
              >
                <Avatar name={s.name} src={s.avatarUrl} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{s.name}</span>
                  <span className="block truncate text-xs" style={{ color: "var(--text-mute)" }}>@{s.username} · {s.city}</span>
                </span>
                <span className="grid h-5 w-5 place-items-center rounded-md border" style={{ borderColor: on ? "var(--accent)" : "var(--border-strong)", background: on ? "var(--accent)" : "transparent", color: "var(--accent-ink)" }}>
                  {on && <Icon name="check" size={12} />}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={() => setComposer(false)} className="btn">Bekor qilish</button>
          <button onClick={createGroup} className="btn btn-primary">
            <Icon name="plus" size={15} /> Yaratish
          </button>
        </div>
      </Modal>

      {/* CHAT MA'LUMOTI */}
      <Modal open={chatInfo} onClose={() => setChatInfo(false)} title={active?.title ?? ""}>
        {active && (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <Avatar name={active.title} src={active.avatarUrl} size={56} />
              <div>
                <p className="font-display text-lg font-medium">{active.title}</p>
                <p className="text-xs" style={{ color: "var(--text-dim)" }}>
                  {active.type === "direct" ? "Shaxsiy chat" : active.type === "group" ? "Guruh" : "Kanal"} · {active.membersCount} a'zo
                </p>
              </div>
            </div>
            {active.about && <p className="text-sm" style={{ color: "var(--text-dim)" }}>{active.about}</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                onClick={async () => {
                  if (!active) return;
                  try {
                    if (active.type === "direct" && active.peer) {
                      await api("/api/blocks", { method: "POST", body: { userId: active.peer.id } });
                      toast(`${active.peer.name} bloklandi — endi sizga yozа olmaydi`, "ok");
                    } else {
                      await api(`/api/chats/${active.id}`, { method: "POST", body: { action: "clear" } });
                      toast("Tarix tozalandi", "ok");
                    }
                    setChatInfo(false);
                    loadMessages(active.id);
                    loadChats();
                  } catch (e) {
                    toast(e instanceof Error ? e.message : "Bajarilmadi", "err");
                  }
                }}
                className="btn !py-2 text-xs"
              >
                <Icon name={active.type === "direct" ? "lock" : "trash"} size={15} />
                {active.type === "direct" ? "Bloklash" : "Tarixni tozalash"}
              </button>
              <button
                onClick={async () => {
                  if (!active) return;
                  try {
                    const mode = active.type === "direct" ? "hide" : "leave";
                    await api(`/api/chats/${active.id}?mode=${mode}`, { method: "DELETE" });
                    toast(mode === "hide" ? "Chat ro'yxatdan o'chirildi" : "Guruh tark etildi", "ok");
                    setChatInfo(false);
                    setActiveId(null);
                    loadChats();
                  } catch (e) {
                    toast(e instanceof Error ? e.message : "O'chirilmadi", "err");
                  }
                }}
                className="btn !py-2 text-xs"
                style={{ borderColor: "color-mix(in srgb,var(--danger) 40%, transparent)", color: "var(--danger)" }}
              >
                <Icon name="trash" size={15} />
                {active.type === "direct" ? "Chatni o'chirish" : "Guruhni tark etish"}
              </button>
              {active.type === "direct" && active.peer && (
                <button
                  onClick={async () => {
                    try {
                      await api(`/api/chats/${active.id}`, { method: "POST", body: { action: "clear" } });
                      toast("Yozishmalar tozalandi", "ok");
                      setChatInfo(false);
                      loadMessages(active.id);
                    } catch (e) {
                      toast(e instanceof Error ? e.message : "Tozalanmadi", "err");
                    }
                  }}
                  className="btn !py-2 text-xs sm:col-span-2"
                >
                  <Icon name="refresh" size={15} /> Yozishmalar tarixini tozalash
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                ["Xabar", String(messages.length)],
                ["Himoyalangan", String(messages.filter((m) => m.blockHash).length)],
                ["Media", String(messages.filter((m) => m.mediaUrl).length)],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl px-2 py-3" style={{ background: "var(--surface-2)" }}>
                  <p className="font-display text-lg font-medium">{v}</p>
                  <p className="text-xs uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>{k}</p>
                </div>
              ))}
            </div>
            {active.type !== "direct" && (
              <div className="rounded-2xl p-3" style={{ background: "var(--surface-2)" }}>
                <LivePanel chatId={active.id} onClosed={() => setChatInfo(false)} />
              </div>
            )}
            {active.type !== "direct" && (
              <button
                onClick={() => { setChatInfo(false); router.push(`/app/chats/${active.id}/manage`); }}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-md border border-border bg-surface px-4 text-left transition-colors hover:bg-bg-subtle"
              >
                <Icon name="shield" size={16} className="text-brand" />
                <span className="min-w-0 flex-1 t-label font-medium">Boshqaruv</span>
                <Icon name="chevron" size={14} className="text-text-3" />
              </button>
            )}
            {active.type !== "direct" && <ChannelManager chat={{ id: active.id, type: active.type, title: active.title, about: active.about, avatarUrl: active.avatarUrl, membersCount: active.membersCount, isPublic: active.isPublic }} onChanged={loadChats} onClosed={() => setChatInfo(false)} />}
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>A'zolar</p>
              <div className="space-y-1">
                {active.members.map((m) => (
                  <div key={m.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
                    <Avatar name={m.name} src={m.avatarUrl} size={28} online={m.status === "online"} />
                    <span className="text-sm font-medium">{m.name}</span>
                    <span className="ml-auto text-xs" style={{ color: "var(--text-mute)" }}>@{m.username}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export function countLabel(n: number) {
  return formatCount(n);
}
