"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Archive,
  BadgeCheck,
  BellOff,
  CheckCheck,
  ChevronDown,
  LogOut,
  Megaphone,
  Menu,
  Pin,
  Plus,
  Radio,
  Search,
  Settings,
  UserPlus,
  UserRound,
  Users,
  Video,
  X,
} from "lucide-react";
import { Avatar } from "./Avatar";
import { FOLDERS, getAccent } from "@/lib/constants";
import { fmtChatTime, fmtTime, messagePreview } from "@/lib/format";
import { chatgaQoshilishAction, chiqishAction, kontaktQoshishAction, qongiroqBoshlashAction, yangiSuhbatAction } from "@/lib/actions";
import type { ChatSummary } from "@/lib/data";

type SearchResults = {
  chats: Array<{ id: number; title: string; emoji: string; kind: string; color: string }>;
  messages: Array<{
    id: number;
    chatId: number;
    chatTitle: string;
    chatEmoji: string;
    chatColor: string;
    body: string;
    kind: string;
    at: number;
  }>;
  users: Array<{
    id: number;
    name: string;
    username: string;
    emoji: string;
    color: string;
    bio: string;
    verified: boolean;
    online: boolean;
  }>;
  public: Array<{
    id: number;
    title: string;
    username: string | null;
    emoji: string;
    kind: string;
    color: string;
    description: string;
    verified: boolean;
    isLive: boolean;
    members: number;
  }>;
};

export function ChatList({
  user,
  chats,
  activeChatId,
  unreadTotal,
}: {
  user: { id: number; name: string; username: string; emoji: string; avatarColor: string };
  chats: ChatSummary[];
  activeChatId: number | null;
  unreadTotal: number;
}) {
  const [tab, setTab] = useState("hammasi");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ q: string; data: SearchResults } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const trimmed = query.trim();
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      if (trimmed.length < 1) {
        setResults(null);
        setFailed(false);
        setLoading(false);
        return;
      }
      setLoading(true);
      setFailed(false);
      try {
        // MANTIQ: server vaqtincha band bo'lsa (503) bu "topilmadi" DEGISI —
        // eksponensial kutish bilan 5 marta qayta so'raladi (0.4s → 0.8s → 1.6s → 3s).
        // 5 urinish ham muvaffaqiyatsiz bo'lsa foydalanuvchi "Xatolik + Qayta urinish"
        // ko'radi — natijalar hech qachon noto'g'ri "topilmadi" bilan almashtirilmaydi.
        let response: Response | null = null;
        let ok = false;
        for (let attempt = 0; attempt < 5; attempt += 1) {
          if (controller.signal.aborted) return;
          if (attempt > 0) {
            await new Promise((resolve) => setTimeout(resolve, Math.min(400 * 2 ** (attempt - 1), 3_000)));
            if (controller.signal.aborted) return;
          }
          try {
            response = await fetch(`/api/qidiruv?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal });
            ok = response.ok;
          } catch {
            if (controller.signal.aborted) return;
            ok = false;
          }
          if (ok) break;
        }
        if (controller.signal.aborted) return;
        if (ok && response) {
          const data = (await response.json()) as SearchResults;
          setResults({ q: trimmed, data });
          setFailed(false);
        } else {
          // Xato holati: eski natija qoladi, "topilmadi" ko'rsatilmaydi
          setFailed(true);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 280);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, retryTick]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const archivedChats = chats.filter((chat) => chat.archived);
  const visibleChats = useMemo(() => {
    return chats.filter((chat) => {
      if (tab === "arxiv") return chat.archived;
      if (chat.archived) return false;
      if (tab === "shaxsiy") return chat.kind === "dm" || chat.kind === "saqlangan" || chat.kind === "xizmat";
      if (tab === "guruh") return chat.kind === "guruh";
      if (tab === "kanal") return chat.kind === "kanal";
      return true;
    });
  }, [chats, tab]);

  const localMatches = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    return chats.filter(
      (chat) => chat.title.toLowerCase().includes(term) || chat.preview.toLowerCase().includes(term),
    );
  }, [chats, query]);

  const activeResults = results && results.q === query.trim() ? results.data : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="px-3 pb-2 pt-3">
        <div className="flex items-center gap-2">
          <Link href="/profil" className="shrink-0">
            <Avatar emoji={user.emoji} color={user.avatarColor} size={42} online label={user.name} />
          </Link>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate font-semibold" style={{ fontSize: 14 }}>
              {user.name}
            </div>
            <div className="muted truncate" style={{ fontSize: 11 }}>
              @{user.username} · 50gram
            </div>
          </div>
          <div className="relative">
            <button type="button" className={`icon-btn ${menuOpen ? "active" : ""}`} onClick={() => setMenuOpen((open) => !open)} aria-label="Menyu">
              <Menu size={19} />
            </button>
            {menuOpen ? (
              <>
                <button type="button" className="fixed inset-0 z-30 cursor-default" onClick={() => setMenuOpen(false)} aria-label="Yopish" />
                <div className="card absolute right-0 top-11 z-40 w-56 overflow-hidden p-1.5" style={{ boxShadow: "var(--shadow)" }}>
                  <Link href="/profil" onClick={() => setMenuOpen(false)} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-[var(--hover)]">
                    <UserRound size={16} /> Mening profilim
                  </Link>
                  <Link href="/yangi/guruh" onClick={() => setMenuOpen(false)} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-[var(--hover)]">
                    <Users size={16} /> Yangi guruh
                  </Link>
                  <Link href="/yangi/kanal" onClick={() => setMenuOpen(false)} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-[var(--hover)]">
                    <Megaphone size={16} /> Yangi kanal
                  </Link>
                  <Link href="/jonli" onClick={() => setMenuOpen(false)} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-[var(--hover)]">
                    <Radio size={16} /> Jonli efirlar
                  </Link>
                  <Link href="/sozlamalar" onClick={() => setMenuOpen(false)} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-[var(--hover)]">
                    <Settings size={16} /> Sozlamalar
                  </Link>
                  <div className="my-1 h-px" style={{ background: "var(--border)" }} />
                  <form action={chiqishAction}>
                    <button type="submit" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-red-400 hover:bg-[var(--hover)]">
                      <LogOut size={16} /> Chiqish
                    </button>
                  </form>
                </div>
              </>
            ) : null}
          </div>
          <Link href="/kontaktlar" className="icon-btn" aria-label="Yangi suhbat" title="Yangi suhbat">
            <Plus size={20} />
          </Link>
        </div>

        <div className="relative mt-3">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--muted)" }} />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="input h-10 pl-9 pr-16"
            placeholder="Qidiruv: suhbat, xabar, fayl"
            aria-label="Qidiruv"
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} className="absolute right-2 top-1/2 -translate-y-1/2 icon-btn" style={{ width: 28, height: 28 }} aria-label="Tozalash">
              <X size={15} />
            </button>
          ) : (
            <span className="pill absolute right-2 top-1/2 -translate-y-1/2" style={{ height: 20, fontSize: 9.5, padding: "0 6px" }}>
              Ctrl K
            </span>
          )}
        </div>

        <div className="mt-2.5 flex gap-1 overflow-x-auto hide-scrollbar">
          {FOLDERS.map((folder) => {
            const count =
              folder.key === "arxiv"
                ? archivedChats.length
                : folder.key === "guruh"
                  ? chats.filter((chat) => chat.kind === "guruh" && !chat.archived).length
                  : folder.key === "kanal"
                    ? chats.filter((chat) => chat.kind === "kanal" && !chat.archived).length
                    : 0;
            return (
              <button
                key={folder.key}
                type="button"
                onClick={() => setTab(folder.key)}
                className={`tab-pill ${tab === folder.key ? "active" : ""}`}
              >
                {folder.label}
                {count > 0 ? (
                  <span className="ml-1.5 opacity-70" style={{ fontSize: 10 }}>{count}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </header>

      <div className="scroll-area flex-1 overflow-y-auto pb-3">
        {query.trim().length > 0 ? (
          <SearchPanel
            query={query}
            loading={loading}
            results={activeResults}
            failed={failed}
            onRetry={() => setRetryTick((tick) => tick + 1)}
            localMatches={localMatches}
            activeChatId={activeChatId}
          />
        ) : (
          <>
            {tab !== "arxiv" && archivedChats.length > 0 ? (
              <button
                type="button"
                onClick={() => setTab("arxiv")}
                className="chat-row"
                style={{ marginBottom: 2 }}
              >
                <span
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full"
                  style={{ background: "var(--panel-2)", border: "1px solid var(--border)" }}
                >
                  <Archive size={19} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold" style={{ fontSize: 13.5 }}>Arxiv</div>
                  <div className="chat-preview">{archivedChats.length} ta arxivlangan suhbat</div>
                </div>
                <ChevronDown size={15} style={{ color: "var(--muted)" }} />
              </button>
            ) : null}

            {visibleChats.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
                <span className="grid h-14 w-14 place-items-center rounded-2xl" style={{ background: "var(--panel-2)" }}>
                  <Search size={22} style={{ color: "var(--muted)" }} />
                </span>
                <p className="font-semibold" style={{ fontSize: 14 }}>Suhbat topilmadi</p>
                <p className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>
                  Yangi guruh yoki kanal oching, do&apos;stlaringizni qo&apos;shib muloqotni boshlang.
                </p>
                <div className="flex gap-2">
                  <Link href="/yangi/guruh" className="btn btn-primary" style={{ height: 34 }}>Guruh ochish</Link>
                  <Link href="/kontaktlar" className="btn btn-ghost" style={{ height: 34 }}>Kontaktlar</Link>
                </div>
              </div>
            ) : (
              visibleChats.map((chat) => (
                <ChatRow key={chat.id} chat={chat} active={chat.id === activeChatId} />
              ))
            )}
          </>
        )}
      </div>

      <footer className="flex items-center justify-between border-t line px-4 py-2" style={{ fontSize: 10.5, color: "var(--muted)" }}>
        <span>{chats.length} ta suhbat</span>
        <span>{unreadTotal > 0 ? `${unreadTotal} o'qilmagan` : "Hammasi o'qilgan"}</span>
      </footer>
    </div>
  );
}

function ChatRow({ chat, active }: { chat: ChatSummary; active: boolean }) {
  const accent = getAccent("moviy");
  return (
    <Link href={`/suhbatlar/${chat.id}`} className={`chat-row ${active ? "active" : ""}`}>
      <Avatar emoji={chat.emoji} color={chat.avatarColor} size={50} online={chat.peerOnline} live={chat.isLive} label={chat.title} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {chat.kind === "kanal" ? <Megaphone size={12} style={{ flexShrink: 0, opacity: 0.7 }} /> : null}
          {chat.kind === "guruh" ? <Users size={12} style={{ flexShrink: 0, opacity: 0.7 }} /> : null}
          <span className="truncate font-semibold" style={{ fontSize: 13.5 }}>{chat.title}</span>
          {chat.verified ? <BadgeCheck size={13} style={{ color: active ? "#fff" : accent.color, flexShrink: 0 }} /> : null}
          {chat.muted ? <BellOff size={11} style={{ opacity: 0.6, flexShrink: 0 }} /> : null}
          {chat.isLive ? (
            <span className="pill pill-live" style={{ height: 15, fontSize: 8, padding: "0 5px" }}>Jonli</span>
          ) : null}
          <span className="ml-auto flex shrink-0 items-center gap-1" style={{ fontSize: 10.5 }}>
            {chat.ownLast && chat.readLast ? <CheckCheck size={13} style={{ color: active ? "#d7f7ff" : accent.color }} /> : null}
            {fmtChatTime(chat.at)}
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5">
          <span className="chat-preview flex-1">
            {chat.kind === "guruh" && chat.ownLast ? <b style={{ opacity: 0.85 }}>Siz: </b> : null}
            {chat.preview}
          </span>
          {chat.pinned ? <Pin size={11} style={{ opacity: 0.7, flexShrink: 0 }} /> : null}
          {chat.unread > 0 && !chat.muted ? (
            <span className="badge" style={{ height: 18, minWidth: 18, fontSize: 10 }}>{chat.unread > 99 ? "99+" : chat.unread}</span>
          ) : null}
          {chat.unread > 0 && chat.muted ? (
            <span className="badge badge-muted" style={{ height: 18, minWidth: 18, fontSize: 10 }}>{chat.unread}</span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

function SearchPanel({
  query,
  loading,
  results,
  failed,
  onRetry,
  localMatches,
  activeChatId,
}: {
  query: string;
  loading: boolean;
  results: SearchResults | null;
  failed: boolean;
  onRetry: () => void;
  localMatches: ChatSummary[];
  activeChatId: number | null;
}) {
  const hasResults =
    localMatches.length > 0 ||
    (results &&
      (results.chats.length > 0 || results.messages.length > 0 || results.users.length > 0 || results.public.length > 0));
  return (
    <div className="px-2 py-2">
      <div className="muted px-2 py-1" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em" }}>
        Suhbatlar
      </div>
      {localMatches.length === 0 ? (
        <p className="muted px-2 py-1" style={{ fontSize: 12 }}>Suhbat nomi bo&apos;yicha topilmadi</p>
      ) : (
        localMatches.slice(0, 6).map((chat) => <ChatRow key={chat.id} chat={chat} active={chat.id === activeChatId} />)
      )}

      {loading ? (
        <div className="muted px-2 py-2" style={{ fontSize: 12 }}>Qidirilmoqda…</div>
      ) : results && results.chats.length > 0 ? (
        <>
          <div className="muted px-2 pb-1 pt-3" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em" }}>
            Global natijalar
          </div>
          {results.chats.map((chat) => (
            <Link key={chat.id} href={`/suhbatlar/${chat.id}`} className="chat-row" style={{ paddingTop: 6, paddingBottom: 6 }}>
              <Avatar emoji={chat.emoji} color={chat.color} size={36} label={chat.title} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium" style={{ fontSize: 13 }}>{chat.title}</div>
                <div className="chat-preview">{chat.kind === "kanal" ? "Kanal" : chat.kind === "guruh" ? "Guruh" : "Suhbat"}</div>
              </div>
            </Link>
          ))}
        </>
      ) : null}

      {results && results.messages.length > 0 ? (
        <>
          <div className="muted px-2 pb-1 pt-3" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em" }}>
            Xabarlar
          </div>
          {results.messages.map((message) => (
            <Link key={message.id} href={`/suhbatlar/${message.chatId}`} className="chat-row" style={{ paddingTop: 6, paddingBottom: 6 }}>
              <Avatar emoji={message.chatEmoji} color={message.chatColor} size={36} label={message.chatTitle} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium" style={{ fontSize: 12.5 }}>{message.chatTitle}</span>
                  <span className="muted ml-auto shrink-0" style={{ fontSize: 10 }}>{fmtTime(message.at)}</span>
                </div>
                <div className="chat-preview">{messagePreview(message.kind, message.body)}</div>
              </div>
            </Link>
          ))}
        </>
      ) : null}

      {results && results.users.length > 0 ? (
        <>
          <div className="muted px-2 pb-1 pt-3" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em" }}>
            Foydalanuvchilar
          </div>
          {results.users.map((person) => (
            <div key={person.id} className="chat-row" style={{ paddingTop: 6, paddingBottom: 6 }}>
              <Avatar emoji={person.emoji} color={person.color} size={36} online={person.online} label={person.name} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-medium" style={{ fontSize: 13 }}>{person.name}</span>
                  {person.verified ? <BadgeCheck size={12} style={{ color: "var(--accent)", flexShrink: 0 }} /> : null}
                </div>
                <div className="chat-preview">@{person.username}</div>
              </div>
              <form action={yangiSuhbatAction}>
                <input type="hidden" name="peerId" value={person.id} />
                <button type="submit" className="btn btn-soft shrink-0" style={{ height: 28, fontSize: 11, padding: "0 10px" }}>
                  Yozish
                </button>
              </form>
              <form action={qongiroqBoshlashAction}>
                <input type="hidden" name="peerId" value={person.id} />
                <input type="hidden" name="kind" value="video" />
                <button type="submit" className="icon-btn shrink-0" style={{ width: 30, height: 30 }} title="Video qo'ng'iroq" aria-label="Video qo'ng'iroq">
                  <Video size={15} />
                </button>
              </form>
              <form action={kontaktQoshishAction}>
                <input type="hidden" name="contactId" value={person.id} />
                <button type="submit" className="icon-btn shrink-0" style={{ width: 30, height: 30 }} title="Kontaktlarga qo'shish" aria-label="Kontaktlarga qo'shish">
                  <UserPlus size={15} />
                </button>
              </form>
            </div>
          ))}
        </>
      ) : null}

      {results && results.public.length > 0 ? (
        <>
          <div className="muted px-2 pb-1 pt-3" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em" }}>
            Ochiq kanallar va guruhlar
          </div>
          {results.public.map((chat) => (
            <div key={chat.id} className="chat-row" style={{ paddingTop: 6, paddingBottom: 6 }}>
              <Avatar emoji={chat.emoji} color={chat.color} size={36} live={chat.isLive} label={chat.title} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-medium" style={{ fontSize: 13 }}>{chat.title}</span>
                  {chat.verified ? <BadgeCheck size={12} style={{ color: "var(--accent)", flexShrink: 0 }} /> : null}
                </div>
                <div className="chat-preview">
                  {chat.kind === "kanal" ? "Kanal" : "Guruh"} · {chat.members} a&apos;zo{chat.description ? ` · ${chat.description}` : ""}
                </div>
              </div>
              <form action={chatgaQoshilishAction}>
                <input type="hidden" name="chatId" value={chat.id} />
                <button type="submit" className="btn btn-primary shrink-0" style={{ height: 28, fontSize: 11, padding: "0 10px" }}>
                  Qo&apos;shilish
                </button>
              </form>
            </div>
          ))}
        </>
      ) : null}

      {!loading && failed ? (
        <div className="flex flex-col items-center gap-2.5 px-6 py-8 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-2xl" style={{ background: "var(--panel-2)" }}>
            <Search size={20} style={{ color: "var(--muted)" }} />
          </span>
          <p className="font-semibold" style={{ fontSize: 13.5 }}>Qidiruv hozir javob bermadi</p>
          <p className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>
            Tizim vaqtincha band — iltimos, qayta urinib ko&apos;ring yoki birozdan so&apos;ng qayta kiring.
          </p>
          <button type="button" className="btn btn-primary" style={{ height: 34 }} onClick={onRetry}>
            Qayta urinish
          </button>
        </div>
      ) : null}

      {!loading && !failed && !hasResults ? (
        <p className="muted px-2 py-4" style={{ fontSize: 12 }}>
          «{query}» bo&apos;yicha hech narsa topilmadi.
        </p>
      ) : null}
    </div>
  );
}
