"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import {
  Archive,
  ArrowLeft,
  BadgeCheck,
  BellOff,
  BellRing,
  CheckCheck,
  ChevronDown,
  Info,
  Megaphone,
  MoreVertical,
  Phone,
  Pin,
  Plus,
  Radio,
  Search,
  Users,
  Video,
  X,
  Zap,
} from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { LogoMark } from "@/components/Logo";
import { MessageBubble } from "./MessageBubble";
import { AdCard } from "./AdCard";
import { Composer } from "./Composer";
import { ChatInfoPanel } from "./ChatInfoPanel";
import type { ChatPageData, MessageView } from "@/lib/data";
import { fmtDayDivider } from "@/lib/format";
import { DENSITY_GAP, agoLabel } from "@/lib/ui";
import { qongiroqBoshlashAction, suhbatHolatiAction } from "@/lib/actions";
import { g50On } from "@/lib/sync-events";
import { useSync } from "@/components/SyncProvider";

type Candidate = { userId: number; name: string; emoji: string; avatarColor: string };

export function ChatView({
  data,
  me,
  candidates,
  wallpaper,
  density,
}: {
  data: ChatPageData;
  me: { id: number; name: string; emoji: string; avatarColor: string };
  candidates: Candidate[];
  wallpaper: string;
  density: string;
}) {
  const [messages, setMessages] = useState<MessageView[]>(data.messages);
  const [replyTo, setReplyTo] = useState<MessageView | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const lastIdRef = useRef(0);

  const chat = data.chat;
  const peer = chat.kind === "dm" || chat.kind === "xizmat" ? data.members.find((member) => member.userId !== me.id) : null;
  const isGroup = chat.kind === "guruh" || chat.kind === "kanal";
  const title = peer?.name ?? chat.title;
  const emoji = peer?.emoji ?? chat.emoji;
  const color = peer?.avatarColor ?? chat.avatarColor;
  const verified = peer?.verified ?? chat.verified;
  const online = peer?.online ?? false;
  const canManage = data.myRole === "egasi" || data.myRole === "admin";

  const subtitle = peer
    ? online
      ? "online"
      : agoLabel(peer.lastSeenAt)
    : chat.kind === "guruh"
      ? `${data.members.length} a'zo${chat.isLive ? " · jonli efir" : ""}`
      : chat.kind === "kanal"
        ? `${data.members.length} obunachi`
        : chat.kind === "saqlangan"
          ? "Faqat siz ko'rasiz"
          : `${data.members.length} a'zo`;

  const load = useCallback(async () => {
    try {
      // Inkremental: faqat oxirgi yuklangan xabardan keyingilari (tez polling)
      const after = lastIdRef.current;
      const url = after > 0 ? `/api/chat/${chat.id}/xabarlar?after=${after}` : `/api/chat/${chat.id}/xabarlar`;
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) return;
      const json = (await response.json()) as {
        messages: MessageView[];
        canPost?: boolean;
        isLive?: boolean;
        members?: number;
        incremental?: boolean;
      };
      if (json.incremental) {
        if (json.messages.length > 0) {
          setMessages((current) => {
            const known = new Set(current.map((message) => message.id));
            const fresh = json.messages.filter((message) => !known.has(message.id));
            if (fresh.length === 0) return current;
            return [...current, ...fresh];
          });
        }
      } else {
        setMessages(json.messages);
      }
    } catch {
      /* tarmoq xatosi */
    }
  }, [chat.id]);

  const { online: syncOnline } = useSync();
  const markReadRef = useRef(0);

  // REAL-VAQT: /api/sync uzun-poll oqimi — yangi xabarlar ~1s ichida yetadi
  // (Cloudflare bepul rejada WebSocket/DO yo'q — uzun-poll push effekti beradi)
  useEffect(() => {
    const off = g50On<MessageView[]>("g50:messages", (incoming) => {
      const fresh = incoming.filter((message) => message.chatId === chat.id);
      if (fresh.length === 0) return;
      setMessages((current) => {
        const known = new Set(current.map((message) => message.id));
        const newOnes = fresh.filter((message) => !known.has(message.id));
        if (newOnes.length === 0) return current;
        stickRef.current = true;
        return [...current, ...newOnes];
      });
      // O'qilgan deb belgilash (4s throttled — subrequest tejash)
      const now = Date.now();
      if (now - markReadRef.current > 4000) {
        markReadRef.current = now;
        void fetch(`/api/chat/${chat.id}/oqi`, { method: "POST" }).catch(() => undefined);
      }
    });
    return off;
  }, [chat.id]);

  // Fallback: sync uzilganida eski 3s polling; fokusda ham yangilanadi
  useEffect(() => {
    const kickoff = setTimeout(() => {
      void fetch(`/api/chat/${chat.id}/oqi`, { method: "POST" }).catch(() => undefined);
      void load();
    }, 0);
    const timer = syncOnline ? null : setInterval(() => void load(), 3000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(kickoff);
      if (timer) clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [chat.id, load, syncOnline]);

  useEffect(() => {
    const lastId = messages[messages.length - 1]?.id ?? 0;
    if (stickRef.current || lastIdRef.current === 0) {
      bottomRef.current?.scrollIntoView({ block: "end" });
    }
    lastIdRef.current = lastId;
  }, [messages]);

  const filtered = useMemo(() => {
    if (!searchTerm.trim()) return messages;
    const term = searchTerm.trim().toLowerCase();
    return messages.filter(
      (message) =>
        message.body.toLowerCase().includes(term) ||
        message.senderName.toLowerCase().includes(term) ||
        (message.fileName ?? "").toLowerCase().includes(term),
    );
  }, [messages, searchTerm]);

  const rendered = useMemo(() => {
    const nodes: ReactNode[] = [];
    let lastDay = "";
    let previous: MessageView | null = null;
    let bubbleCount = 0;
    for (const message of filtered) {
      const dayKey = new Date(message.createdAt).toDateString();
      if (dayKey !== lastDay) {
        nodes.push(
          <div key={`kun-${message.id}`} className="my-3 flex justify-center">
            <span className="divider-label">{fmtDayDivider(message.createdAt)}</span>
          </div>,
        );
        lastDay = dayKey;
        previous = null;
      }
      const showAuthor =
        isGroup && message.kind !== "tizim" && (!previous || previous.senderId !== message.senderId || message.createdAt - previous.createdAt > 5 * 60_000);
      nodes.push(
        <MessageBubble
          key={message.id}
          message={message}
          isGroup={isGroup}
          showAuthor={showAuthor}
          onReply={setReplyTo}
          onOpenImage={setLightbox}
          searchTerm={searchTerm}
        />,
      );
      previous = message;
      // ADMIN PANEL REKLAMASI: kanal/guruhda har 5-post orasiga (server avto-rejimni hal qiladi)
      if (chat.kind === "kanal" || chat.kind === "guruh") {
        bubbleCount += 1;
        if (bubbleCount % 5 === 0) {
          nodes.push(<AdCard key={`ad-${chat.id}-${message.id}`} chatId={chat.id} postCount={bubbleCount} />);
        }
      }
    }
    return nodes;
  }, [filtered, isGroup, searchTerm, chat.kind, chat.id]);

  function handleSent(message: MessageView) {
    setMessages((current) => [...current, message]);
    stickRef.current = true;
    window.setTimeout(() => void load(), 700);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b line px-2.5 py-2 md:px-4" style={{ background: "var(--panel)" }}>
        <Link href="/suhbatlar" className="icon-btn md:hidden" aria-label="Orqaga">
          <ArrowLeft size={20} />
        </Link>
        <button type="button" onClick={() => setInfoOpen(true)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
          <Avatar emoji={emoji} color={color} size={42} online={online} live={chat.isLive} label={title} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-semibold" style={{ fontSize: 14 }}>{title}</span>
              {verified ? <BadgeCheck size={14} style={{ color: "var(--accent)", flexShrink: 0 }} /> : null}
              {chat.kind === "kanal" ? <Megaphone size={12} className="muted" /> : null}
              {data.muted ? <BellOff size={11} className="muted" /> : null}
            </div>
            <div
              className="truncate"
              style={{ fontSize: 11.5, color: online ? "#2ecc71" : chat.isLive ? "#ff6b76" : "var(--muted)" }}
            >
              {subtitle}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-0.5">
          <button type="button" className={`icon-btn ${searchOpen ? "active" : ""}`} onClick={() => setSearchOpen((open) => !open)} aria-label="Suhbatda qidirish">
            <Search size={18} />
          </button>
          <form action={qongiroqBoshlashAction} className="hidden sm:block">
            <input type="hidden" name="chatId" value={chat.id} />
            <input type="hidden" name="kind" value="ovoz" />
            <button type="submit" className="icon-btn" aria-label="Ovozli qo'ng'iroq" title="Ovozli qo'ng'iroq">
              <Phone size={18} />
            </button>
          </form>
          <form action={qongiroqBoshlashAction}>
            <input type="hidden" name="chatId" value={chat.id} />
            <input type="hidden" name="kind" value="video" />
            <button type="submit" className="icon-btn" aria-label="Video qo'ng'iroq" title="Video qo'ng'iroq">
              <Video size={19} />
            </button>
          </form>
          {chat.isLive && data.liveSlug ? (
            <Link href={`/jonli/${data.liveSlug}`} className="pill pill-live hidden sm:inline-flex" title="Jonli efirga qo'shilish">
              <Radio size={11} /> Jonli
            </Link>
          ) : canManage && isGroup ? (
            <Link href={`/jonli?chat=${chat.id}`} className="icon-btn" title="Jonli efir boshlash" aria-label="Jonli efir boshlash">
              <Radio size={18} />
            </Link>
          ) : null}
          <button type="button" className={`icon-btn ${infoOpen ? "active" : ""}`} onClick={() => setInfoOpen((open) => !open)} aria-label="Ma'lumot">
            <Info size={18} />
          </button>
          <div className="relative">
            <button type="button" className="icon-btn" onClick={() => setMenuOpen((open) => !open)} aria-label="Boshqa amallar">
              <MoreVertical size={18} />
            </button>
            {menuOpen ? (
              <>
                <button type="button" className="fixed inset-0 z-30 cursor-default" onClick={() => setMenuOpen(false)} aria-label="Yopish" />
                <div className="card absolute right-0 top-10 z-40 w-60 p-1.5" style={{ boxShadow: "var(--shadow)" }}>
                  <form action={suhbatHolatiAction}>
                    <input type="hidden" name="chatId" value={chat.id} />
                    <input type="hidden" name="amal" value="qadash" />
                    <input type="hidden" name="value" value={String(!data.pinned)} />
                    <button type="submit" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-[var(--hover)]">
                      <Pin size={15} /> {data.pinned ? "Qadashni bekorga qilish" : "Suhbatni qadash"}
                    </button>
                  </form>
                  <form action={suhbatHolatiAction}>
                    <input type="hidden" name="chatId" value={chat.id} />
                    <input type="hidden" name="amal" value="ovozsiz" />
                    <input type="hidden" name="value" value={String(!data.muted)} />
                    <button type="submit" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-[var(--hover)]">
                      {data.muted ? <BellRing size={15} /> : <BellOff size={15} />} {data.muted ? "Ovozni yoqish" : "Ovozsiz qilish"}
                    </button>
                  </form>
                  <form action={suhbatHolatiAction}>
                    <input type="hidden" name="chatId" value={chat.id} />
                    <input type="hidden" name="amal" value="arxiv" />
                    <input type="hidden" name="value" value={String(!data.archived)} />
                    <button type="submit" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-[var(--hover)]">
                      <Archive size={15} /> {data.archived ? "Arxivdan chiqarish" : "Arxivga o'tkazish"}
                    </button>
                  </form>
                  <form action={suhbatHolatiAction}>
                    <input type="hidden" name="chatId" value={chat.id} />
                    <input type="hidden" name="amal" value="oqi" />
                    <button type="submit" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-[var(--hover)]">
                      <CheckCheck size={15} /> O&apos;qilgan deb belgilash
                    </button>
                  </form>
                  <Link href="/kontaktlar" onClick={() => setMenuOpen(false)} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-[var(--hover)]">
                    <Plus size={15} /> A&apos;zo qo&apos;shish
                  </Link>
                  <Link href="/jonli" onClick={() => setMenuOpen(false)} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-[var(--hover)]">
                    <Radio size={15} /> Jonli efirlar
                  </Link>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </header>

      {searchOpen ? (
        <div className="flex items-center gap-2 border-b line px-3 py-2" style={{ background: "var(--panel)" }}>
          <Search size={15} className="muted" />
          <input
            autoFocus
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Suhbatdagi xabarlarni qidirish…"
            className="flex-1 bg-transparent outline-none"
            style={{ fontSize: 13 }}
          />
          <span className="muted" style={{ fontSize: 11 }}>
            {searchTerm ? `${filtered.length} natija` : "Butun tarix"}
          </span>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            onClick={() => {
              setSearchOpen(false);
              setSearchTerm("");
            }}
            aria-label="Yopish"
          >
            <X size={15} />
          </button>
        </div>
      ) : null}

      {chat.isLive && data.liveSlug ? (
        <Link
          href={`/jonli/${data.liveSlug}`}
          className="flex items-center gap-2.5 px-4 py-2"
          style={{ background: "linear-gradient(90deg, rgba(255,77,90,.16), rgba(139,92,246,.14))" }}
        >
          <span className="pill pill-live"><Radio size={11} /> Jonli</span>
          <span className="truncate font-medium" style={{ fontSize: 12.5 }}>
            {chat.liveTitle ?? "Jonli efir davom etmoqda"} — tomosha qilish uchun bosing
          </span>
          <Zap size={14} className="ml-auto" style={{ color: "#ff6b76" }} />
        </Link>
      ) : null}

      <div
        ref={scrollRef}
        onScroll={() => {
          const node = scrollRef.current;
          if (!node) return;
          stickRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 180;
        }}
        className={`chat-bg wp-${wallpaper} scroll-area relative min-h-0 flex-1 overflow-y-auto px-2 py-3 md:px-6`}
        style={{ ["--msg-gap" as string]: `${DENSITY_GAP[density] ?? 10}px` } as CSSProperties}
      >
        <div className="relative z-10 mx-auto w-full max-w-[900px]">
          <div className="mb-4 flex justify-center">
            <span className="divider-label">
              {chat.kind === "kanal" ? "Kanal postlari" : "Suhbat boshlandi"} · {new Date(chat.createdAt).getFullYear()}
            </span>
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <LogoMark size={58} className="float-slow" />
              <h3 className="mt-4 font-display font-bold" style={{ fontSize: 18 }}>
                {searchTerm ? "Natija topilmadi" : "Hali xabar yo'q"}
              </h3>
              <p className="muted mt-1 max-w-sm" style={{ fontSize: 12.5, lineHeight: 1.6 }}>
                {searchTerm
                  ? `«${searchTerm}» bo'yicha hech narsa topilmadi. Boshqa so'z bilan urinib ko'ring.`
                  : "Birinchi xabarni yozib, muloqotni boshlang. Xabarlar shifrlangan kanal orqali yuboriladi."}
              </p>
            </div>
          ) : (
            rendered
          )}
          <div ref={bottomRef} style={{ height: 4 }} />
        </div>
      </div>

      <Composer
        chatId={chat.id}
        chatTitle={chat.title}
        canPost={data.canPost}
        replyTo={replyTo}
        onCancelReply={() => setReplyTo(null)}
        onSent={handleSent}
        canPostLabel={
          chat.kind === "kanal"
            ? "Kanalda faqat adminlar xabar joylaydi"
            : chat.kind === "xizmat"
              ? "50gram rasmiy xizmati bilan yozishma"
              : "Bu suhbatda yozish imkoni cheklangan"
        }
      />

      {infoOpen ? (
        <ChatInfoPanel data={data} candidates={candidates} onClose={() => setInfoOpen(false)} onOpenImage={setLightbox} />
      ) : null}

      {lightbox ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-4" onClick={() => setLightbox(null)} role="dialog">
          <button type="button" className="icon-btn absolute right-4 top-4 text-white" aria-label="Yopish">
            <X size={22} />
          </button>
          <img src={lightbox} alt="Rasm" className="max-h-[88vh] max-w-[92vw] rounded-2xl object-contain" />
        </div>
      ) : null}
    </div>
  );
}
