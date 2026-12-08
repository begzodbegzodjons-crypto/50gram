"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  MessageCircle, Play, Compass, Users, Radio, Search, Bell, Settings,
  Phone, Video, Network, LogOut, ChevronRight, X, Send, User as UserIcon,
} from "lucide-react";
import { Icon, type IconName } from "@/components/icons";
import { perfMark, reportClientPerf } from "@/lib/perfmarks";
import { Avatar } from "@/components/ui/Avatar";
import { api, timeAgo } from "@/lib/client";
import { useApp } from "@/components/providers";
import { ensurePushSubscription, registerServiceWorker, subscribePush } from "@/lib/push-client";
import type { MessageDTO, PostDTO, UserLite } from "@/lib/types";
import { makeT } from "@/i18n";

type NavTab = { href: string; label: string; icon: typeof MessageCircle; key: string; live?: boolean };

/* YANGI DIZAYN — 5 ta asosiy tab (maket bo'yicha) */
const TABS: NavTab[] = [
  { href: "/app/chats", label: "Chatlar", icon: MessageCircle, key: "chats" },
  { href: "/app/shorts", label: "Reels", icon: Play, key: "shorts" },
  { href: "/app/feed", label: "Lenta", icon: Compass, key: "feed" },
  { href: "/app/channels", label: "Kanallar", icon: Users, key: "channels" },
  { href: "/app/live", label: "Jonli", icon: Radio, key: "live", live: true },
];

type SearchRes = {
  users: UserLite[];
  chats: { id: string; title: string | null; avatarUrl: string | null; type: string }[];
  messages: MessageDTO[];
  posts: (PostDTO & { author: UserLite | null })[];
  tags: string[];
};

const TAB_TITLES: Record<string, string> = {
  chats: "nav.chats",
  shorts: "nav.reels",
  feed: "nav.feed",
  channels: "nav.channels",
  live: "nav.live",
};

export function AppShell({ children }: { children: ReactNode }) {
  // TASK 0 (perf): app shell mount belgisi + yagona client perf hisoboti
  useEffect(() => {
    perfMark("shell-mounted");
    const t = setTimeout(reportClientPerf, 4000);
    return () => clearTimeout(t);
  }, []);
  const router = useRouter();
  const pathname = usePathname();
  const { user, setUser, update, settings, chatOpen, setSearchOpener, toast } = useApp();

  const [online, setOnline] = useState(true);
  const [wasOffline, setWasOffline] = useState(false);
  const [unread, setUnread] = useState(0);
  const [pushNeed, setPushNeed] = useState(false);
  const [notes, setNotes] = useState<{ id: string; title: string; body: string | null; type: string; read: boolean; createdAt: string }[]>([]);
  const [notesUnread, setNotesUnread] = useState(0);
  const [noteOpen, setNoteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchRes | null>(null);
  const [searching, setSearching] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* Ulanish banneri (mavjud funksiya) */
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => { setOnline(false); setWasOffline(true); };
    setOnline(navigator.onLine);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  const active = useMemo(() => {
    if (pathname.startsWith("/app/chats")) return "chats";
    if (pathname.startsWith("/app/shorts")) return "shorts";
    if (pathname.startsWith("/app/feed") || pathname.startsWith("/app/lenta")) return "feed";
    if (pathname.startsWith("/app/channels") || pathname.startsWith("/app/c/")) return "channels";
    if (pathname.startsWith("/app/live")) return "live";
    return "chats";
  }, [pathname]);

  const T = useMemo(() => makeT(settings.language), [settings.language]);

  const loadBadges = useCallback(async () => {
    try {
      // TEZLIK: /api/chats (to'liq ro'yxat — OpenNext'da ~10ms+ CPU) o'rniga
      // xom Worker darajasidagi yengil /api/badges (~2ms CPU). 25s poller
      // barcha ochiq tablarda endi CPU limitlarini yeymaydi (503 kamayadi).
      const b = await api<{ unreadTotal: number; unread: number }>("/api/badges");
      setUnread(b.unreadTotal ?? 0);
      setNotesUnread(b.unread ?? 0);
    } catch {
      /* tarmoq xatosi — jim o'tamiz */
    }
  }, []);

  /** Bildirishnomalar paneli ochilganda — ro'yxatni on-demand yuklash. */
  const loadNotes = useCallback(async () => {
    try {
      const n = await api<{ notifications: typeof notes; unread: number }>("/api/users?scope=notifications");
      setNotes(n.notifications ?? []);
      setNotesUnread(n.unread ?? 0);
    } catch {
      /* jim */
    }
  }, []);

  useEffect(() => {
    loadBadges();
    const t = setInterval(() => { if (document.visibilityState === "visible") loadBadges(); }, 25000);
    return () => clearInterval(t);
  }, [loadBadges]);

  /* Sarlavhada o'qilmagan xabarlar badge'i — har bir tab'ni ochib bo'qmasdan ko'rinadi */
  useEffect(() => {
    const base = "50gram";
    document.title = unread > 0 ? `(${unread > 99 ? "99+" : unread}) ${base}` : base;
  }, [unread]);

  /* Web Push: Service Worker + obuna (ilova yopiq/fonda bo'lsa ham qo'ng'iroq va xabar yetadi) */
  useEffect(() => {
    if (!user) return;
    void registerServiceWorker();
    void ensurePushSubscription().then((r) => setPushNeed(r === "need-permission"));
  }, [user]);

  /* SW push xabarlari: yangi xabar → badge'ni yangilash + ko'rinmas tabda toast */
  useEffect(() => {
    const onMsg = (e: Event) => {
      const d = (e as CustomEvent<{ chatId?: string; senderName?: string; text?: string }>).detail;
      void loadBadges();
      if (d?.senderName && document.visibilityState === "hidden") {
        toast(`${d.senderName}: ${d.text?.slice(0, 60) ?? "yangi xabar"}`, "info");
      }
    };
    window.addEventListener("g50-message", onMsg);
    return () => window.removeEventListener("g50-message", onMsg);
  }, [loadBadges, toast]);

  useEffect(() => {
    setSearchOpener(() => setPaletteOpen(true));
    return () => setSearchOpener(() => undefined);
  }, [setSearchOpener]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      if (e.key === "Escape") {
        setPaletteOpen(false);
        setNoteOpen(false);
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  useEffect(() => {
    if (!paletteOpen) return;
    if (q.trim().length < 1) {
      setResults(null);
      return;
    }
    setSearching(true);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(async () => {
      try {
        const res = await api<SearchRes>(`/api/search?q=${encodeURIComponent(q)}`);
        setResults(res);
      } catch {
        setResults(null);
      } finally {
        setSearching(false);
      }
    }, 260);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [q, paletteOpen]);

  async function logout() {
    await api("/api/auth", { method: "POST", body: { action: "logout" } }).catch(() => undefined);
    setUser(null);
    router.push("/login");
    router.refresh();
  }

  const unreadNotes = notesUnread;
  const titleKey = TAB_TITLES[active];

  return (
    <div className="grid h-dvh w-full overflow-hidden" style={{ background: "var(--bg)", gridTemplateColumns: "auto minmax(0, 1fr)" }}>
      {/* SIDEBAR — desktop (maket: 248px, oq, grad aktiv) */}
      <aside className="hidden w-[248px] shrink-0 flex-col p-4 lg:flex" style={{ background: "var(--surface)" }}>
        <Link href="/app/chats" className="flex items-center gap-2 px-2" aria-label="50gram">
          <span className="grad grid h-10 w-10 place-items-center rounded-2xl text-xl text-white shadow-lg">💜</span>
          <span>
            <span className="font-display block text-lg leading-none">50 gram</span>
            <span className="mt-1 block text-[11px]" style={{ color: "var(--text-3)" }}>Yengil. Tezkor. Chiroyli.</span>
          </span>
        </Link>

        <nav className="mt-7 space-y-1">
          {TABS.map((n) => {
            const IconC = n.icon;
            const on = active === n.key;
            return (
              <Link
                key={n.key}
                href={n.href}
                aria-current={on ? "page" : undefined}
                className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-[15px] font-semibold transition-all ${on ? "grad text-white shadow-lg shadow-violet-300/40" : "hover:bg-violet-50"}`}
                style={on ? undefined : { color: "var(--text)" }}
              >
                <IconC size={20} />
                {T(`nav.${n.key}`)}
                {n.live && (
                  <span className="ml-auto flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-600">
                    <span className="live-dot h-1.5 w-1.5 rounded-full bg-red-500" />LIVE
                  </span>
                )}
                {n.key === "chats" && unread > 0 && (
                  <span className={`grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-[11px] font-bold ${on ? "bg-white/25 text-white" : "grad text-white"}`}>{unread}</span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Qo'shimcha yo'nalishlar — real funksiyalar ishlashda davom etadi */}
        <div className="mt-5 space-y-0.5 px-1">
          {[
            { label: "Profil", icon: UserIcon, href: "/app/profile" },
            { label: "Odamlar", icon: Users, href: "/app/people" },
            { label: "Kontaktlar", icon: Phone, href: "/app/contacts" },
            { label: user?.owner ? "MediaGrid" : "Media", icon: Video, href: user?.owner ? "/app/console/media" : "/app/media" },
            { label: user?.owner ? "To'r paneli" : "Tizim holati", icon: Network, href: user?.owner ? "/app/console/mesh" : "/app/mesh" },
          ].map((m) => (
            <Link key={m.label} href={m.href} className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors hover:bg-surface-2" style={{ color: "var(--text-2)" }}>
              <m.icon size={15} />
              {m.label}
            </Link>
          ))}
        </div>

        {/* Promo kartasi (maket) — jonli efir boshlash */}
        <div className="mt-auto rounded-3xl p-4" style={{ background: "var(--grad-soft)" }}>
          <div className="font-bold" style={{ color: "var(--text)" }}>Bugun nima yangilik?</div>
          <p className="mt-1 text-[13px] leading-relaxed" style={{ color: "var(--text-2)" }}>Reels yuklang, lentaga post yozing yoki jonli efir boshlang.</p>
          <Link href="/app/live?start=1" className="grad mt-3 block w-full rounded-xl py-2.5 text-center text-sm font-bold text-white">Jonli efir boshlash</Link>
        </div>
      </aside>

      {/* ASOSIY USTUN */}
      <div className="flex h-dvh min-w-0 flex-col">
        {/* HEADER — maket: sticky, oq/90 blur */}
        {!chatOpen && (
          <header
            className="relative z-40 -mx-0 mb-0 flex shrink-0 items-center justify-between gap-2 px-3 py-2 sm:px-4"
            style={{
              position: "sticky",
              top: 0,
              background: "color-mix(in srgb, var(--surface) 92%, transparent)",
              backdropFilter: "blur(12px)",
              borderBottom: "1px solid var(--border)",
            }}
          >
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <span className="grad grid h-9 w-9 place-items-center rounded-xl text-white">💜</span>
              <span className="font-display text-base">50 gram</span>
            </div>
            <h1 className="hidden text-xl font-extrabold lg:block" style={{ color: "var(--text)" }}>
              {titleKey ? T(titleKey) : "50 gram"}
            </h1>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setPaletteOpen(true)}
                className="grid h-10 w-10 place-items-center rounded-full"
                style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                aria-label="Qidiruv (⌘K)"
              >
                <Search size={19} />
              </button>
              <div className="relative">
                <button
                  onClick={() => {
                    const next = !noteOpen;
                    setNoteOpen(next);
                    setMenuOpen(false);
                    if (next) void loadNotes(); // ro'yxat faqat panel ochilganda yuklanadi
                  }}
                  className="relative grid h-10 w-10 place-items-center rounded-full"
                  style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                  aria-label="Bildirishnomalar"
                >
                  <Bell size={19} />
                  {unreadNotes > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full" style={{ background: "var(--pink)" }} />}
                </button>
                {noteOpen && <NotesPanel notes={notes} unreadNotes={unreadNotes} onClose={() => setNoteOpen(false)} onReadAll={async () => {
                  await api("/api/users", { method: "POST", body: { action: "read_all" } }).catch(() => undefined);
                  setNotes((n) => n.map((x) => ({ ...x, read: true })));
                  setNotesUnread(0);
                }} />}
              </div>

              <div className="relative">
                <button
                  onClick={() => router.push("/app/settings")}
                  className="hidden h-10 w-10 place-items-center rounded-full sm:grid"
                  style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                  aria-label="Sozlamalar"
                >
                  <Settings size={19} />
                </button>
              </div>

              <button onClick={() => { setMenuOpen((v) => !v); setNoteOpen(false); }} className="hidden items-center gap-2 sm:flex" aria-label="Profil menyusi">
                {user && <Avatar name={user.name} src={user.avatarUrl} size={42} />}
                <span className="hidden leading-tight md:block">
                  <span className="block text-sm font-bold" style={{ color: "var(--text)" }}>{user?.name ?? "Siz"}</span>
                  <span className="block text-[11px]" style={{ color: "var(--online)" }}>● onlayn</span>
                </span>
              </button>

              {/* Mobilda avatar menyusi faqat avatar tugmasi orqali */}
              <button onClick={() => { setMenuOpen((v) => !v); }} className="grid h-10 w-10 place-items-center sm:hidden" aria-label="Menyu">
                {user && <Avatar name={user.name} src={user.avatarUrl} size={36} />}
              </button>
            </div>

            {menuOpen && (
              <div className="card pop absolute right-3 top-14 z-80 w-64 overflow-y-auto scroll-thin shadow-xl" style={{ maxHeight: "70vh" }}>
                {user && (
                  <div className="border-b border-border px-4 py-3">
                    <p className="flex items-center gap-1 text-sm font-semibold">{user.name} {user.verified && <Icon name="verified" size={13} style={{ color: "var(--accent-2)" }} />}</p>
                    <p className="text-xs" style={{ color: "var(--text-3)" }}>@{user.username}{user.premium ? " · PREMIUM" : ""}</p>
                  </div>
                )}
                {[
                  { label: "Profilim", icon: "people" as IconName, go: () => user && router.push("/app/profile") },
                  { label: "Odamlar", icon: "users" as IconName, go: () => router.push("/app/people") },
                  { label: "Kontaktlarim", icon: "phone" as IconName, go: () => router.push("/app/contacts") },
                  { label: user?.owner ? "MediaGrid" : "Media", icon: "video" as IconName, go: () => router.push(user?.owner ? "/app/console/media" : "/app/media") },
                  { label: user?.owner ? "To'r paneli" : "Tizim holati", icon: "mesh" as IconName, go: () => router.push(user?.owner ? "/app/console/mesh" : "/app/mesh") },
                  { label: "Sozlamalar", icon: "settings" as IconName, go: () => router.push("/app/settings") },
                  { label: settings.theme === "daylight" ? "Tungi rejim" : "Kunduzgi rejim", icon: "palette" as IconName, go: () => update({ theme: settings.theme === "daylight" ? "midnight" : "daylight" }) },
                ].map((m) => (
                  <button key={m.label} onClick={() => { m.go(); setMenuOpen(false); }} className="flex min-h-11 w-full items-center gap-2.5 px-4 text-left text-sm font-medium transition-colors hover:bg-surface-2" style={{ color: "var(--text)" }}>
                    <Icon name={m.icon} size={16} style={{ color: "var(--text-2)" }} />
                    {m.label}
                  </button>
                ))}
                <button onClick={logout} className="flex min-h-11 w-full items-center gap-2.5 border-t border-border px-4 text-left text-sm font-medium transition-colors hover:bg-surface-2" style={{ color: "var(--danger)" }}>
                  <LogOut size={16} />
                  Chiqish
                </button>
              </div>
            )}
          </header>
        )}

        {/* Ulanish banneri */}
        {!online && (
          <div className="flex shrink-0 items-center justify-center gap-2 text-white" style={{ height: 32, background: "var(--danger)" }} role="status">
            <X size={12} /> Ulanish yo&apos;q — xabarlar navbatda kutadi
          </div>
        )}
        {online && wasOffline && (
          <div className="flex shrink-0 items-center justify-center gap-2 text-white" style={{ height: 32, background: "var(--brand)" }} role="status">
            {T("net.reconnecting")}
          </div>
        )}

        {/* Bildirishnomalarni yoqish (bir marta, foydalanuvchi tegishi bilan — iOS talabi) */}
        {pushNeed && user && (
          <button
            onClick={async () => {
              const r = await subscribePush();
              setPushNeed(false);
              if (r === "subscribed") toast("Bildirishnomalar yoqildi — qo'ng'iroq va xabarlar yetadi", "ok");
              else if (r === "denied") toast("Bildirishnomalar bloklandi — brauzer sozlamasidan ruxsat bering", "err");
            }}
            className="grad fixed bottom-24 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold text-white shadow-lg lg:bottom-6"
          >
            <Bell size={15} /> Bildirishnomalarni yoqish
          </button>
        )}

        {/* CONTENT */}
        <main
          className="scroll-thin relative z-0 min-h-0 min-w-0 flex-1 overflow-x-clip overflow-y-auto"
          style={chatOpen ? undefined : { paddingBottom: "calc(var(--bottomnav-h) + env(safe-area-inset-bottom))" }}
        >
          <div className="mx-auto flex h-full w-full max-w-full flex-col lg:max-w-[1440px]">{children}</div>
        </main>
      </div>

      {/* PASTKI NAV — mobil, 5 tab (maket) */}
      {!chatOpen && (
        <nav
          className="fixed inset-x-0 bottom-0 z-40 border-t px-2 pb-[env(safe-area-inset-bottom)] pt-2 backdrop-blur lg:hidden"
          style={{ background: "color-mix(in srgb, var(--surface) 95%, transparent)", borderColor: "var(--border)" }}
          aria-label="Asosiy navigatsiya"
        >
          <div className="mx-auto grid max-w-lg grid-cols-5">
            {TABS.map((n) => {
              const IconC = n.icon;
              const on = active === n.key;
              return (
                <Link
                  key={n.key}
                  href={n.href}
                  aria-current={on ? "page" : undefined}
                  className="relative flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] font-bold transition-colors"
                  style={{ color: on ? "var(--brand)" : "var(--text-3)" }}
                >
                  <span className="relative">
                    <IconC size={22} />
                    {n.key === "chats" && unread > 0 && (
                      <span className="grad absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold text-white">{unread > 99 ? "99+" : unread}</span>
                    )}
                  </span>
                  {T(`nav.${n.key}`)}
                </Link>
              );
            })}
          </div>
        </nav>
      )}

      {/* COMMAND PALETTE — ⌘K qidiruv (real funksiya) */}
      {paletteOpen && (
        <div className="fixed inset-0 z-85 flex items-start justify-center bg-black/60 p-4 backdrop-blur-sm" style={{ paddingTop: "12vh" }} onClick={() => setPaletteOpen(false)}>
          <div className="card rise w-full max-w-xl overflow-hidden shadow-lg" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <Search size={17} style={{ color: "var(--text-3)" }} />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Odamlar, chatlar, xabarlar, postlarni qidiring…"
                className="w-full bg-transparent text-sm outline-none"
                aria-label="Qidiruv"
              />
              {searching && <span className="text-xs" style={{ color: "var(--text-3)" }}>…</span>}
              <kbd className="rounded-sm border border-border px-1.5 py-0.5 text-xs" style={{ color: "var(--text-3)" }}>ESC</kbd>
            </div>
            <div className="scroll-thin overflow-y-auto p-2" style={{ maxHeight: "52vh" }}>
              {!results && !searching && (
                <div className="px-3 py-8 text-center text-xs" style={{ color: "var(--text-3)" }}>
                  Qidiruv natijalari shu yerda ko&apos;rinadi. Masalan: <span className="font-medium" style={{ color: "var(--text-2)" }}>samarqand</span>
                </div>
              )}
              {results && (
                <>
                  {results.users.length > 0 && (
                    <Group title="Odamlar">
                      {results.users.map((u) => (
                        <Hit key={u.id} onClick={() => { router.push(`/app/u/${u.username}`); setPaletteOpen(false); }} icon={<Avatar name={u.name} src={u.avatarUrl} size={28} />} title={u.name} sub={`@${u.username}${u.phone ? ` · ${u.phone}` : ""}`} />
                      ))}
                    </Group>
                  )}
                  {results.chats.length > 0 && (
                    <Group title="Chatlar">
                      {results.chats.map((c) => (
                        <Hit key={c.id} onClick={() => { router.push(`/app/chats?c=${c.id}`); setPaletteOpen(false); }} icon={<span className="grid h-8 w-8 place-items-center rounded-full bg-surface-2 text-brand"><MessageCircle size={15} /></span>} title={c.title ?? "Chat"} sub={c.type} />
                      ))}
                    </Group>
                  )}
                  {results.messages.length > 0 && (
                    <Group title="Xabarlar">
                      {results.messages.map((m) => (
                        <Hit key={m.id} onClick={() => { router.push(`/app/chats?c=${m.chatId}`); setPaletteOpen(false); }} icon={<span className="grid h-8 w-8 place-items-center rounded-full bg-surface-2"><Send size={14} style={{ color: "var(--text-2)" }} /></span>} title={m.sender?.name ?? ""} sub={m.body ?? ""} />
                      ))}
                    </Group>
                  )}
                  {results.posts.length > 0 && (
                    <Group title="Postlar">
                      {results.posts.map((p) => (
                        <Hit key={p.id} onClick={() => { router.push(`/app/feed?p=${p.id}`); setPaletteOpen(false); }} icon={<span className="h-8 w-8 overflow-hidden rounded-sm"><img src={p.thumbUrl ?? p.mediaUrl} alt="" className="h-full w-full object-cover" /></span>} title={p.caption ?? "Post"} sub={`${p.kind} · ${p.likesCount} layk`} />
                      ))}
                    </Group>
                  )}
                  {results.users.length + results.chats.length + results.messages.length + results.posts.length === 0 && (
                    <p className="px-3 py-8 text-center text-xs" style={{ color: "var(--text-3)" }}>«{q}» bo&apos;yicha hech narsa topilmadi</p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* Bildirishnomalar paneli (real /api/users?scope=notifications) */
function NotesPanel({
  notes,
  unreadNotes,
  onClose,
  onReadAll,
}: {
  notes: { id: string; title: string; body: string | null; type: string; read: boolean; createdAt: string }[];
  unreadNotes: number;
  onClose: () => void;
  onReadAll: () => void;
}) {
  return (
    <div style={{ maxHeight: "70vh" }} className="card pop absolute right-0 top-12 z-80 w-75 overflow-y-auto scroll-thin shadow-xl">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <p className="text-sm font-semibold">Bildirishnomalar</p>
        <div className="flex items-center gap-2">
          <span className="chip !py-0.5 !text-xs">{unreadNotes} yangi</span>
          {unreadNotes > 0 && (
            <button onClick={onReadAll} className="min-h-11 text-xs font-medium text-brand md:min-h-0">O&apos;qilgan</button>
          )}
          <button onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full md:hidden" style={{ color: "var(--text-3)" }} aria-label="Yopish">
            <X size={16} />
          </button>
        </div>
      </div>
      <div className="scroll-thin max-h-80 overflow-y-auto">
        {notes.length === 0 && <p className="px-4 py-8 text-center text-xs" style={{ color: "var(--text-3)" }}>Hozircha bo&apos;sh</p>}
        {notes.map((n) => (
          <div key={n.id} className="flex gap-3 border-b border-border px-4 py-3 last:border-0">
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-md bg-surface-2" style={{ color: n.read ? "var(--text-3)" : "var(--brand)" }}>
              <Icon name={n.type === "like" ? "heart" : n.type === "follow" ? "users" : n.type === "comment" ? "comment" : "chat"} size={15} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{n.title}</p>
              {n.body && <p className="truncate text-xs" style={{ color: "var(--text-2)" }}>{n.body}</p>}
              <p className="mt-0.5 text-xs" style={{ color: "var(--text-3)" }}>{timeAgo(n.createdAt)}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-1">
      <p className="px-3 py-1.5 text-xs font-medium uppercase tracking-[0.08em]" style={{ color: "var(--text-3)" }}>{title}</p>
      {children}
    </div>
  );
}

function Hit({ icon, title, sub, onClick }: { icon: ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left transition-colors hover:bg-surface-2">
      {icon}
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{title}</span>
        <span className="block truncate text-xs" style={{ color: "var(--text-3)" }}>{sub}</span>
      </span>
      <ChevronRight size={14} style={{ color: "var(--text-3)", marginLeft: "auto" }} />
    </button>
  );
}
