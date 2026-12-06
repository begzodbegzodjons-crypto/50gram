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
import { api, clockTime, dayLabel, formatCount, timeAgo } from "@/lib/client";
import { useCall } from "@/components/CallEngine";
import type { ChatDTO, MessageDTO, UserLite } from "@/lib/types";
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

export function ChatsClient({ suggestions }: { suggestions?: Suggestion[] }) {
  const params = useSearchParams();
  const router = useRouter();
  const { user, toast, settings, setChatOpen } = useApp();
  const callEngine = useCall();
  const [chats, setChats] = useState<ChatDTO[]>([]);
  const [sugg, setSugg] = useState<Suggestion[]>(suggestions ?? []);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(params.get("c"));
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState<MessageDTO | null>(null);
  const [filter, setFilter] = useState<"all" | "unread" | "groups" | "channels">("all");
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

  /* AppShell'ga chat ochiq/yopiq holatini xabar qilamiz — pastki nav yashiriladi */
  useEffect(() => {
    setChatOpen(Boolean(activeId));
    return () => setChatOpen(false);
  }, [activeId, setChatOpen]);

  /* TASK 4 — context menu: mobil long-press va desktop right-click bir xil menyu */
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
    return { top, left, minWidth: 208, maxWidth: "calc(100vw - 32px)" } as React.CSSProperties;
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

  function ctxItems(chat: ChatDTO) {
    return [
      { icon: "pin" as IconName, label: chat.pinned ? "Qadamdan chiqarish" : "Qadash", onClick: () => chatAction(chat, chat.pinned ? "unpin" : "pin") },
      { icon: "mute" as IconName, label: chat.muted ? "Ovozni yoqish" : "Ovozni o'chirish", onClick: () => chatAction(chat, chat.muted ? "unmute" : "mute") },
      { icon: "refresh" as IconName, label: "Tarixni tozalash", onClick: () => clearHistory(chat) },
      { icon: "trash" as IconName, label: chat.type === "direct" ? "Chatni o'chirish" : chat.type === "group" ? "Guruhni tark etish" : "Kanaldan chiqish", danger: true, onClick: () => removeChat(chat) },
    ];
  }

  const loadChats = useCallback(async () => {
    try {
      const res = await api<{ chats: ChatDTO[]; suggestions: Suggestion[] }>("/api/chats");
      setChats(res.chats);
      setSugg(res.suggestions);
    } catch (e) {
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
    try {
      const res = await api<{ messages: MessageDTO[] }>(`/api/chats/${chatId}/messages`);
      setMessages(res.messages);
    } catch {
      setMessages([]);
    }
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
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }

  useEffect(() => {
    if (prevChat.current !== activeId) {
      stickToBottom.current = true;
      prevChat.current = activeId;
    }
    if (!stickToBottom.current) return;
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: settings.motion ? "smooth" : "auto" });
  }, [messages.length, activeId, settings.motion]);

  const visibleChats = useMemo(() => {
    let list = chats;
    if (filter === "unread") list = list.filter((c) => c.unread > 0);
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
      {/* CHAT LIST — TASK 4: ListItem, 72px qatorlar, context menu */}
      <section className={`list-w flex shrink-0 flex-col border-r border-border ${activeId ? "hidden md:flex" : "flex"}`} style={{ background: "color-mix(in srgb, var(--bg-subtle) 45%, transparent)" }}>
        <div className="flex min-h-14 items-center gap-2 px-4 pb-2 pt-3">
          <h1 className="text-xl font-semibold">Chatlar</h1>
          <span className="chip">{visibleChats.length}</span>
          <Button variant="primary" size="md" className="ml-auto !rounded-full !px-3" onClick={() => setCreateOpen(true)} aria-label="Guruh yoki kanal yaratish" title="Guruh yoki kanal yaratish">
            <Icon name="plus" size={16} />
          </Button>
        </div>

        <div className="px-4 pb-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Chat qidirish"
            aria-label="Chat qidirish"
            leading={<Icon name="search" size={15} />}
          />
        </div>

        <div className="no-bar flex gap-1.5 overflow-x-auto px-4 pb-2">
          {([["all", "Barchasi"], ["unread", "O'qilmagan"], ["groups", "Guruhlar"], ["channels", "Kanallar"]] as const).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full px-3 text-xs font-semibold transition-colors`}
              style={{
                background: filter === k ? "var(--brand-soft)" : "var(--surface-2)",
                color: filter === k ? "var(--brand)" : "var(--text-2)",
                transitionDuration: "var(--fast)",
              }}
              aria-pressed={filter === k}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-1 pb-4">
          {loading && (
            <div aria-hidden="true">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-3 py-3">
                  <Skeleton shape="avatar" className="h-12 w-12" />
                  <span className="flex min-w-0 flex-1 flex-col gap-2">
                    <Skeleton className="w-1/3" />
                    <Skeleton className="w-2/3" />
                  </span>
                </div>
              ))}
            </div>
          )}

          {!loading && visibleChats.length === 0 && chats.length === 0 && (
            <EmptyState
              icon="chat"
              title="Hali chat yo'q"
              hint="Biror odam bilan suhbatni boshlang."
              action={<Button variant="primary" onClick={() => router.push("/app/people")}>Odam qidirish</Button>}
            />
          )}
          {!loading && visibleChats.length === 0 && chats.length > 0 && (
            <div className="px-4 py-10 text-center text-sm text-text-3">Bu filtrda chat yo'q</div>
          )}

          {visibleChats.map((c) => {
            const on = c.id === activeId;
            const pv = previewOf(c, user?.id);
            return (
              <ListItem
                key={c.id}
                className={`py-3 ${c.pinned && !on ? "bg-surface-2" : ""}`}
                active={on}
                onClick={() => setActiveId(c.id)}
                onContextMenu={(e) => openCtx(e, c)}
                onTouchStart={(t) => startLongPress(t, c)}
                onTouchEnd={cancelLongPress}
                onTouchMove={cancelLongPress}
                aria-label={`Chat: ${c.title}`}
                avatar={
                  <span className="relative shrink-0">
                    <Avatar name={c.title} src={c.avatarUrl} size={48} online={c.type === "direct" ? c.peer?.status === "online" : undefined} />
                    {c.type === "group" && (
                      <span className="absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full bg-surface-2 text-brand">
                        <Icon name="users" size={10} />
                      </span>
                    )}
                    {c.type === "channel" && (
                      <span className="absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full bg-surface-2 text-accent-2">
                        <Icon name="bolt" size={10} />
                      </span>
                    )}
                  </span>
                }
                title={
                  <span className="flex min-w-0 flex-1 items-center gap-1">
                    <span className="min-w-0 flex-1 truncate text-base font-medium">{c.title}</span>
                    {c.peer?.verified && <Icon name="verified" size={12} style={{ color: "var(--accent-2)" }} />}
                    {c.pinned && <Icon name="pin" size={11} className="shrink-0" style={{ color: "var(--text-3)" }} />}
                    <span className="ml-auto shrink-0 text-xs text-text-3">{timeAgo(c.lastMessageAt)}</span>
                  </span>
                }
                subtitle={
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span className={`min-w-0 flex-1 truncate text-sm ${c.unread ? "text-text" : "text-text-2"}`}>
                      {pv.icon && <Icon name={pv.icon} size={12} className="mr-1 inline-block align-[-1px]" style={{ color: "var(--text-3)" }} />}
                      {pv.text}
                    </span>
                    {c.muted && <Icon name="mute" size={14} className="shrink-0 text-text-3" />}
                    {!c.muted && c.unread > 0 && <Badge count={c.unread} tone={c.muted ? "muted" : "brand"} className="shrink-0" />}
                  </span>
                }
              />
            );
          })}

          {!loading && sugg.length > 0 && (
            <div className="mt-4 px-3">
              <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.08em] text-text-3">
                Yangi suhbat boshlash
              </p>
              <div className="no-bar flex gap-2 overflow-x-auto pb-2">
                {sugg.slice(0, 8).map((s) => (
                  <button key={s.id} onClick={() => openChatWith(s.id)} className="flex w-[74px] shrink-0 flex-col items-center gap-1.5 rounded-md p-2 transition-colors hover:bg-surface-2">
                    <Avatar name={s.name} src={s.avatarUrl} size={44} online={s.status === "online"} verified={s.verified} />
                    <span className="w-full truncate text-center text-xs text-text-2">{s.name.split(" ")[0]}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <DiscoverChannels onJoined={(id) => { loadChats(); setActiveId(id); }} />
        </div>

        {/* CONTEXT MENU — mobil long-press va desktop right-click uchun bir xil menyu */}
        {ctx && (
          <>
            <div className="fixed inset-0 z-[80]" onClick={() => setCtx(null)} onContextMenu={(e) => { e.preventDefault(); setCtx(null); }} />
            <div
              role="menu"
              ref={ctxRef}
              className="pop fixed z-[85] flex flex-col overflow-hidden rounded-md border border-border bg-surface py-1 shadow-[var(--shadow-md)]"
              style={ctxPos}
            >
              <p className="max-w-[220px] truncate border-b border-border px-4 py-2 text-xs font-semibold text-text-2">{ctx.chat.title}</p>
              {ctxItems(ctx.chat).map((m) => (
                <button
                  key={m.label}
                  role="menuitem"
                  onClick={() => { setCtx(null); void m.onClick(); }}
                  className={`flex min-h-11 w-full items-center gap-2.5 px-4 text-left text-sm font-medium transition-colors hover:bg-surface-2 ${m.danger ? "text-danger" : "text-text"}`}
                >
                  {m.icon && <Icon name={m.icon} size={16} />}
                  {m.label}
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      {/* THREAD */}
      <section className={`min-w-0 flex-1 flex-col ${activeId ? "flex" : "hidden md:flex"}`}>
        {!active ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
            <span className="spinslow grid h-24 w-24 place-items-center rounded-full" style={{ background: "color-mix(in srgb,var(--accent) 10%, transparent)", color: "var(--accent)" }}>
              <Icon name="mesh" size={40} />
            </span>
            <p className="font-display text-lg font-bold">Chatni tanlang</p>
            <p className="max-w-sm text-[13px]" style={{ color: "var(--text-dim)" }}>
              Chapdan suhbatni oching yoki yangi guruh yarating. Yozishmalaringiz shifrlangan holda saqlanadi.
            </p>
            <button onClick={() => setCreateOpen(true)} className="btn btn-primary mt-1">
              <Icon name="plus" size={15} /> Guruh / kanal yaratish
            </button>
          </div>
        ) : (
          <>
            <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-3 sm:px-4" style={{ height: "var(--header-h)" }}>
              <button onClick={() => setActiveId(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-text-2 transition-colors hover:bg-surface-2 md:hidden" aria-label="Orqaga">
                <Icon name="arrowLeft" size={20} />
              </button>
              <Avatar name={active.title} src={active.avatarUrl} size={36} online={active.type === "direct" ? active.peer?.status === "online" : undefined} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1 truncate text-base font-semibold">
                  {active.title}
                  {active.peer?.verified && <Icon name="verified" size={12} style={{ color: "var(--accent-2)" }} />}
                </p>
                <p className="truncate text-xs text-text-2">
                  {active.typing
                    ? "yozmoqda…"
                    : active.type === "direct"
                      ? active.peer?.status === "online"
                        ? "onlayn"
                        : `oxirgi faollik ${timeAgo(active.peer?.lastSeen ?? null)}`
                      : `${active.membersCount} a'zo · ${active.about ?? "guruh"}`}
                </p>
              </div>
              {active.type === "direct" && active.peer && (
                <>
                  <IconButton
                    icon="phone"
                    label="Ovozli qo'ng'iroq"
                    onClick={() => void callEngine.start({ id: active.peer!.id, name: active.peer!.name, avatarUrl: active.peer!.avatarUrl, username: active.peer!.username }, "audio")}
                  />
                  <IconButton
                    icon="video"
                    label="Video qo'ng'iroq"
                    onClick={() => void callEngine.start({ id: active.peer!.id, name: active.peer!.name, avatarUrl: active.peer!.avatarUrl, username: active.peer!.username }, "video")}
                  />
                </>
              )}
              <Menu
                label="Chat amallari"
                items={[
                  ...(active.type !== "direct"
                    ? [{ icon: "video" as IconName, label: "Jonli efir", onClick: () => setChatInfo(true) }]
                    : []),
                  { icon: "more" as IconName, label: "Ma'lumot", onClick: () => setChatInfo(true) },
                  { icon: "refresh" as IconName, label: "Tarixni tozalash", onClick: () => clearHistory(active) },
                  {
                    icon: "trash" as IconName,
                    label: active.type === "direct" ? "Chatni o'chirish" : "Tark etish",
                    danger: true,
                    onClick: () => removeChat(active),
                  },
                ]}
              >
                {(open) => <IconButton icon="more" label="Chat amallari" onClick={open} />}
              </Menu>
            </header>
            <div ref={listRef} onScroll={onListScroll} className="scroll-thin relative min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6" style={{ backgroundImage: "var(--wallpaper)" }}>
              {grouped.map((g) => (
                <div key={g.label}>
                  <div className="sticky top-2 z-10 my-3 flex justify-center">
                    <span className="rounded-full bg-surface-2 px-3 py-1 text-xs font-medium text-text-2">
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
                          <div className="relative max-w-[min(75%,560px)]">
                            {m.replyPreview && (
                              <div className="mb-1 flex items-center gap-2 rounded-md bg-surface-2 px-2 py-1 text-xs" style={{ borderLeft: "3px solid var(--brand)" }}>
                                <span className="shrink-0 font-semibold text-brand">{m.replyPreview.name}</span>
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
                                borderRadius: br,
                                borderBottomRightRadius: mine ? 6 : br,
                                borderBottomLeftRadius: mine ? br : 6,
                                opacity: m.id.startsWith("tmp-") ? 0.7 : 1,
                                boxShadow: "var(--shadow-sm)",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {!mine && !groupedPrev && active.type !== "direct" && (
                                <p className="mb-0.5 text-xs font-semibold text-brand">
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
                                      style={{ maxWidth: 320, aspectRatio: m.kind === "video" ? "16 / 9" : "4 / 3" }}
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
                              <p className="mt-1 flex items-center justify-end gap-1 text-xs opacity-70">
                                {m.edited && <span>tahrirlangan</span>}
                                {m.blockHash && <span title="Himoyalangan" className="inline-flex"><Icon name="lock" size={10} /></span>}
                                {clockTime(m.createdAt)}
                                {mine && <Icon name={settings.readReceipts ? "doubleCheck" : "check"} size={12} />}
                              </p>
                            </div>

                            {m.reactions.length > 0 && (
                              <div className={`mt-1 flex flex-wrap gap-1 ${mine ? "justify-end" : ""}`}>
                                {m.reactions.map((r) => (
                                  <button
                                    key={r.emoji}
                                    onClick={() => react(m, r.emoji)}
                                    className="rounded-full px-2 py-0.5 text-xs font-semibold transition-transform hover:scale-105"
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
                              <button onClick={() => setReply(m)} className="grid h-8 w-8 place-items-center rounded-full text-text-2 hover:bg-surface-2" title="Javob" aria-label="Javob berish">
                                <Icon name="reply" size={14} />
                              </button>
                              {mine && (
                                <button onClick={() => removeMessage(m)} className="grid h-8 w-8 place-items-center rounded-full text-text-2 hover:bg-surface-2" title="O'chirish" aria-label="Xabarni o'chirish">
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
                  <span className="shrink-0 font-semibold">{reply.sender?.name}</span>
                  <span className="min-w-0 flex-1 truncate text-text-2">{reply.body ?? "media"}</span>
                  <button onClick={() => setReply(null)} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-text-3 hover:bg-surface-3" aria-label="Javobni bekor qilish">
                    <Icon name="close" size={14} />
                  </button>
                </div>
              )}
              <div className="mx-auto flex w-full max-w-3xl items-end gap-2">
                <div className="relative shrink-0">
                  <IconButton icon="clip" label="Biriktirish" onClick={() => setAttachOpen((v) => !v)} />
                  {attachOpen && (
                    <div className="card pop absolute bottom-12 left-0 z-20 w-64 p-3 shadow-[var(--shadow-lg)]">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-text-3">Media havolasi</p>
                      <input className="input mb-2" placeholder="https://…/rasm.jpg" value={mediaUrl} onChange={(e) => setMediaUrl(e.target.value)} />
                      <label className="btn mt-1 w-full !py-1.5 text-xs">
                        <Icon name="clip" size={14} /> Faylni yuklash (R2 xotira)
                        <input
                          type="file"
                          accept="image/*,video/*"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (!f) return;
                            try {
                              const res = { url: await uploadMedia(f), size: f.size };
                              await send(f.type.startsWith("video") ? "video" : "image", res.url);
                              toast(`Yuklandi (${Math.round(res.size / 1024)} KB) va yuborildi`, "ok");
                            } catch (err) {
                              toast(err instanceof Error ? err.message : "Yuklanmadi", "err");
                            }
                          }}
                        />
                      </label>
                      <div className="flex gap-2">
                        <button onClick={() => send("image", mediaUrl)} className="btn flex-1 !py-1.5 text-xs" disabled={!mediaUrl}>
                          <Icon name="image" size={14} /> Rasm
                        </button>
                        <button onClick={() => send("video", mediaUrl)} className="btn flex-1 !py-1.5 text-xs" disabled={!mediaUrl}>
                          <Icon name="video" size={14} /> Video
                        </button>
                      </div>
                    </div>
                  )}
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
                  placeholder="Xabar yozing…"
                  aria-label="Xabar matni"
                />
                <div className="relative shrink-0">
                  <IconButton icon="smile" label="Emojilar" onClick={() => setEmojiBar((v) => !v)} />
                  {emojiBar && (
                    <div className="card pop absolute bottom-12 right-0 z-20 grid w-56 grid-cols-6 gap-1 p-2 shadow-[var(--shadow-lg)]">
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
        <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>
          Guruh nomi
        </label>
        <input className="input mb-4" value={groupTitle} onChange={(e) => setGroupTitle(e.target.value)} placeholder="Masalan: Oilaviy chat" />
        <p className="mb-2 text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>
          A'zolar ({picked.length} tanlandi)
        </p>
        <div className="scroll-thin max-h-64 space-y-1 overflow-y-auto pr-1">
          {sugg.map((s) => {
            const on = picked.includes(s.id);
            return (
              <button
                key={s.id}
                onClick={() => setPicked((p) => (on ? p.filter((x) => x !== s.id) : [...p, s.id]))}
                className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-[var(--surface-2)]"
                style={{ background: on ? "color-mix(in srgb,var(--accent) 12%, transparent)" : "transparent" }}
              >
                <Avatar name={s.name} src={s.avatarUrl} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">{s.name}</span>
                  <span className="block truncate text-[11px]" style={{ color: "var(--text-mute)" }}>@{s.username} · {s.city}</span>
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
                <p className="font-display text-lg font-bold">{active.title}</p>
                <p className="text-[12px]" style={{ color: "var(--text-dim)" }}>
                  {active.type === "direct" ? "Shaxsiy chat" : active.type === "group" ? "Guruh" : "Kanal"} · {active.membersCount} a'zo
                </p>
              </div>
            </div>
            {active.about && <p className="text-[13px]" style={{ color: "var(--text-dim)" }}>{active.about}</p>}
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
                className="btn !py-2 text-[12.5px]"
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
                className="btn !py-2 text-[12.5px]"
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
                  className="btn !py-2 text-[12.5px] sm:col-span-2"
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
                  <p className="font-display text-lg font-bold">{v}</p>
                  <p className="text-[10px] uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>{k}</p>
                </div>
              ))}
            </div>
            {active.type !== "direct" && (
              <div className="rounded-2xl p-3" style={{ background: "var(--surface-2)" }}>
                <LivePanel chatId={active.id} onClosed={() => setChatInfo(false)} />
              </div>
            )}
            {active.type !== "direct" && <ChannelManager chat={{ id: active.id, type: active.type, title: active.title, about: active.about, avatarUrl: active.avatarUrl, membersCount: active.membersCount, isPublic: active.isPublic }} onChanged={loadChats} onClosed={() => setChatInfo(false)} />}
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>A'zolar</p>
              <div className="space-y-1">
                {active.members.map((m) => (
                  <div key={m.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
                    <Avatar name={m.name} src={m.avatarUrl} size={28} online={m.status === "online"} />
                    <span className="text-[13px] font-semibold">{m.name}</span>
                    <span className="ml-auto text-[11px]" style={{ color: "var(--text-mute)" }}>@{m.username}</span>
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
