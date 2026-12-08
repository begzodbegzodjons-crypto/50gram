"use client";

/**
 * ChatsClient — chatlar tab orchestratori (TASK 4 split).
 *
 * Arkitektura (perf):
 *   • chat/useChatList  — ro'yxat + takliflar + storilar holati;
 *   • chat/useMessages  — faol suhbat xabarlari;
 *   • chat/useComposer  — javob holati + typing throttling;
 *   • chat/useRecorder  — ovoz/dumaloq video yozib olish + yuklash;
 *   • chat/ChatListPanel + ChatRow (memo) — ro'yxat UI;
 *   • chat/ConversationPanel + MessageList + MessageBubble (memo) — suhbat UI;
 *   • chat/Composer — draft holati ICHIDA (yozish daraxtni qayta render qilmaydi);
 *   • chat/CallButtons — useCall faqat header tugmalarida;
 *   • RealtimeProvider (TASK 3) — WS push; polling faqat fallback.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { useApp } from "@/components/providers";
import { useRealtime } from "@/components/RealtimeProvider";
import { perfMark, perfMarkOnce } from "@/lib/perfmarks";
import type { MessageDTO } from "@/lib/types";
import { ChatListPanel } from "./chat/ChatListPanel";
import { ConversationPanel } from "./chat/ConversationPanel";
import { AddStoryModal, StoryViewerModal } from "./chat/StoryViewer";
import { useChatList } from "./chat/useChatList";
import { useComposer } from "./chat/useComposer";
import { useMessages } from "./chat/useMessages";
import { useRecorder } from "./chat/useRecorder";

export function ChatsClient({ initialActiveId }: { initialActiveId?: string }) {
  const router = useRouter();
  const { user, toast, setChatOpen } = useApp();
  const { status: rtStatus, subscribe } = useRealtime();

  /* --- holat: ro'yxat / suhbat / UI --- */
  const list = useChatList();
  const msgs = useMessages();
  const [activeId, setActiveId] = useState<string | null>(initialActiveId ?? null);
  const [sending, setSending] = useState(false);
  const [q, setQ] = useState("");
  const [storyView, setStoryView] = useState<{ name: string; avatarUrl: string | null; id: string; idx: number } | null>(null);
  const [storyModal, setStoryModal] = useState(false);

  const { replyTo, setReplyTo, onTyping } = useComposer(useCallback((chatId: string) => {
    void api(`/api/chats/${chatId}/messages`, { method: "POST", body: { typing: true } }).catch(() => undefined);
  }, []));
  const recorder = useRecorder(
    useCallback(async (_text: string, extra: Partial<{ kind: string; mediaUrl: string }>) => { await sendRef.current?.("", extra); }, []),
    toast,
  );

  const activeIdRef = useRef<string | null>(activeId);
  const rtStatusRef = useRef(rtStatus);
  const pendingRef = useRef<{ clientMessageId: string; tmpId: string } | null>(null);
  const sendRef = useRef<((text: string, extra: Partial<{ kind: string; mediaUrl: string }>) => Promise<void>) | null>(null);
  useEffect(() => { activeIdRef.current = activeId; }, [activeId]);
  useEffect(() => { rtStatusRef.current = rtStatus; }, [rtStatus]);

  const chat = useMemo(() => list.chats.find((c) => c.id === activeId) ?? null, [list.chats, activeId]);
  const isThreadRoute = Boolean(initialActiveId);

  /* --- yuklash + fallback polling (TASK 3 qoidalari) --- */
  useEffect(() => {
    Promise.all([list.loadChats(), list.loadStories()]).finally(() => list.setLoading(false));
  }, []);

  useEffect(() => {
    // TASK 3 (perf): chat ro'yxati polling FAQAT WS uzulgan paytda (15s).
    if (rtStatus === "connected") return;
    const t = setInterval(() => { if (document.visibilityState === "visible") list.loadChats(); }, 15_000);
    return () => clearInterval(t);
  }, [rtStatus]);

  useEffect(() => {
    if (!activeId) return;
    msgs.setMessages([]);
    setReplyTo(null);
    void msgs.loadMessages(activeId);
    // TASK 3 (perf): faol suhbat polling ham FAQAT fallback (5s).
    if (rtStatus === "connected") return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void msgs.loadMessages(activeId, msgs.lastMsgId.current);
    }, 5000);
    return () => clearInterval(t);
  }, [activeId, rtStatus]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      void list.loadChats();
      const aid = activeIdRef.current;
      if (aid && rtStatusRef.current !== "connected") void msgs.loadMessages(aid);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  /* TASK 0 (perf): chat ro'yxati birinchi chizilishi */
  useEffect(() => {
    if (!list.loading && list.chats.length) perfMarkOnce("chat-list-paint");
  }, [list.loading, list.chats.length]);

  /* TASK 0 (perf): xabarlar birinchi chizilishi */
  useEffect(() => {
    if (msgs.messages.length) perfMarkOnce("messages-paint");
  }, [msgs.messages.length > 0]);

  /* --- yuborish (optimistic + WS dedupe) --- */
  const send = useCallback(async (text: string, extra: Partial<{ kind: string; mediaUrl: string }> = {}) => {
    const chatId = activeIdRef.current;
    if (!chatId || sending) return;
    const body = text.trim();
    if (!body && !extra.mediaUrl) return;
    setSending(true);
    const kind = extra.kind ?? "text";
    const optimistic: MessageDTO = {
      id: `tmp-${Date.now()}`,
      chatId,
      senderId: user?.id ?? "me",
      sender: { id: user?.id ?? "me", username: user?.username ?? "siz", name: user?.name ?? "Siz", avatarUrl: user?.avatarUrl ?? null, verified: false, premium: false, status: "online" },
      kind,
      body: body || null,
      mediaUrl: extra.mediaUrl ?? null,
      replyToId: replyTo?.id ?? null,
      replyPreview: replyTo ? { id: replyTo.id, name: replyTo.sender?.name ?? "", body: previewOfLocal(replyTo) } : null,
      forwardedFrom: null,
      views: 0,
      edited: false,
      deleted: false,
      blockHeight: null,
      blockHash: null,
      reactions: [],
      createdAt: new Date().toISOString(),
    };
    msgs.setMessages((prev) => [...prev, optimistic]);
    perfMark("optimistic-shown");
    setReplyTo(null);
    const clientMessageId = `c-${Date.now()}`;
    pendingRef.current = { clientMessageId, tmpId: optimistic.id };
    try {
      const r = await api<{ message: MessageDTO }>(`/api/chats/${chatId}/messages`, {
        method: "POST",
        body: { text: body, kind, mediaUrl: extra.mediaUrl ?? undefined, replyToId: optimistic.replyToId ?? undefined, clientMessageId },
      });
      if (r.message) msgs.setMessages((prev) => prev.map((m) => (m.id === optimistic.id ? r.message : m)));
      msgs.lastMsgId.current = r.message?.id ?? msgs.lastMsgId.current;
      pendingRef.current = null;
      void list.loadChats();
    } catch (e) {
      pendingRef.current = null;
      msgs.setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      toast((e as Error).message || "Yuborilmadi", "err");
    } finally {
      setSending(false);
    }
  }, [sending, user, toast, replyTo]);

  useEffect(() => { sendRef.current = send; }, [send]);

  /* --- reaksiya / o'chirish --- */
  const handlers = useMemo(() => ({
    onReact: (m: MessageDTO, emoji: string) => {
      msgs.setMessages((prev) => prev.map((x) => {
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
      void api(`/api/messages/${m.id}`, { method: "PATCH", body: { emoji } }).catch(() => undefined);
    },
    onReply: (m: MessageDTO) => setReplyTo(m),
    onDelete: (m: MessageDTO) => {
      if (m.senderId !== user?.id) { toast("Faqat o'z xabaringizni o'chira olasiz", "err"); return; }
      msgs.setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, deleted: true, body: null, mediaUrl: null } : x)));
      void api(`/api/messages/${m.id}`, { method: "DELETE" }).then(() => list.loadChats()).catch(() => undefined);
    },
  }), [user?.id, toast]);

  /* --- WS real-time (TASK 3): xabar/typing/read/chat-updated --- */
  useEffect(() => {
    return subscribe((ev) => {
      if (ev.kind === "message") {
        const m = ev.message as unknown as MessageDTO;
        const aid = activeIdRef.current;
        if (aid && ev.chatId === aid) {
          msgs.setMessages((prev) => {
            if (prev.some((p) => p.id === m.id)) return prev;
            const pend = pendingRef.current;
            if (pend && ev.clientMessageId === pend.clientMessageId) {
              pendingRef.current = null;
              return prev.map((p) => (p.id === pend.tmpId ? m : p));
            }
            if (m.senderId === user?.id) {
              const dupIdx = prev.findIndex((p) => p.id.startsWith("tmp-") && p.body === m.body && p.senderId === m.senderId);
              if (dupIdx >= 0) return prev.map((p) => (p.id.startsWith("tmp-") && p.body === m.body && p.senderId === m.senderId ? m : p));
            }
            msgs.lastMsgId.current = m.id;
            return [...prev, m];
          });
          return;
        }
        list.setChats((prev) => prev.map((c) => (c.id === ev.chatId ? { ...c, unread: (c.unread ?? 0) + 1, lastMessage: m, lastMessageAt: m.createdAt } : c)));
      } else if (ev.kind === "typing") {
        if (ev.userId === user?.id) return;
        if (ev.chatId === activeIdRef.current) {
          msgs.setTyping(true);
          const ms = Math.max(1000, ev.until - Date.now());
          setTimeout(() => msgs.setTyping(false), ms);
        }
      } else if (ev.kind === "read") {
        list.setChats((prev) => prev.map((c) => (c.id === ev.chatId && ev.userId === user?.id ? { ...c, unread: 0 } : c)));
      } else if (ev.kind === "chat-updated") {
        void list.loadChats();
      }
    });
  }, [subscribe]);

  /* --- navigatsiya / takliflar / storilar --- */
  function openChat(id: string) {
    setActiveId(id);
    perfMark("chat-opened");
    if (window.innerWidth < 1024) router.push(`/app/chats/${id}`);
  }

  async function startDirect(peerId: string) {
    try {
      const r = await api<{ id: string }>("/api/chats", { method: "POST", body: { type: "direct", peerId } });
      await list.loadChats();
      openChat(r.id);
    } catch (e) {
      toast((e as Error).message || "Chat ochilmadi", "err");
    }
  }

  function openStory(s: { author: { name: string; avatarUrl: string | null; id: string } }) {
    const author = s.author;
    setStoryView({ name: author.name, avatarUrl: author.avatarUrl, id: author.id, idx: 0 });
    const p = list.storyAll.filter((x) => x.author.id === author.id)[0];
    if (p) void api("/api/interactions", { method: "POST", body: { action: "story_view", targetId: p.id } }).catch(() => undefined);
  }

  async function addStory(text: string) {
    await api("/api/feed", { method: "POST", body: { kind: "story", caption: text } });
    await list.loadStories();
  }

  /* ============================= RENDER ============================= */

  const listCard = (
    <ChatListPanel
      chats={list.chats}
      activeId={activeId}
      stories={list.stories}
      suggestions={list.suggestions}
      loading={list.loading}
      q={q}
      onQ={setQ}
      onOpen={openChat}
      onStartDirect={(peerId) => void startDirect(peerId)}
      onOpenStory={openStory}
      onAddStory={() => setStoryModal(true)}
    />
  );

  const emptyPanel = (
    <div className="hidden min-h-[620px] min-w-0 flex-col items-center justify-center gap-3 rounded-[28px] bg-surface shadow-sm lg:flex" style={{ border: "1px solid var(--border)" }}>
      <span className="grad grid h-16 w-16 place-items-center rounded-3xl text-3xl text-white shadow-lg">💬</span>
      <p className="font-bold" style={{ color: "var(--text)" }}>Suhlatni tanlang</p>
      <p className="max-w-xs text-center text-sm" style={{ color: "var(--text-3)" }}>Chat ro&apos;yxatidan suhbat tanlang yoki yangi odam bilan boshlang. Ovozli va video qo&apos;ng&apos;iroqlar ham mavjud.</p>
    </div>
  );

  const threadPanel = activeId && chat ? (
    <ConversationPanel
      chat={chat}
      messages={msgs.messages}
      myId={user?.id ?? ""}
      typing={msgs.typing}
      isThreadRoute={isThreadRoute}
      sending={sending}
      uploading={recorder.uploading}
      voiceMode={recorder.voiceMode}
      recSec={recorder.recSec}
      replyTo={replyTo}
      onBack={() => router.push("/app/chats")}
      handlers={handlers}
      onLoadOlder={activeId ? () => msgs.loadOlder(activeId) : undefined}
      onSend={(text, extra) => void send(text, extra)}
      onTyping={() => activeId && onTyping(activeId)}
      onPickFile={(f, kind) => void recorder.pickFile(f, kind)}
      onStartRec={(kind) => void recorder.startRec(kind)}
      onStopRec={recorder.stopRec}
      onClearReply={() => setReplyTo(null)}
      onCallError={() => toast("Qo'ng'iroq boshlanmadi", "err")}
    />
  ) : (
    emptyPanel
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

      {storyView && (
        <StoryViewerModal
          author={{ name: storyView.name, avatarUrl: storyView.avatarUrl, id: storyView.id }}
          posts={list.storyAll.filter((p) => p.author.id === storyView.id)}
          idx={storyView.idx}
          onIdx={(i) => setStoryView((v) => (v ? { ...v, idx: i } : v))}
          onClose={() => setStoryView(null)}
          toast={toast}
        />
      )}

      {storyModal && (
        <AddStoryModal
          onClose={() => setStoryModal(false)}
          onAdd={addStory}
          toast={toast}
        />
      )}
    </section>
  );
}

/* previewOf lokal nusxasi (shared.tsx'dan klon — xabar preview) */
function previewOfLocal(m: MessageDTO): string {
  if (m.deleted) return "Xabar o'chirildi";
  if (m.kind === "image") return "📷 rasm";
  if (m.kind === "video") return "🎬 video";
  if (m.kind === "circle") return "⭕ dumaloq video";
  if (m.kind === "voice") return "🎤 ovozli xabar";
  if (m.kind === "file") return `📎 ${m.body ?? "fayl"}`;
  return m.body ?? "";
}
