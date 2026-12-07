"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { api, timeAgo } from "@/lib/client";
import { useApp } from "@/components/providers";
import type { MessageDTO, PostDTO, UserLite } from "@/lib/types";
import { translate, type DictKey } from "@/lib/i18n";
import { makeT } from "@/i18n";

type NavItem = { href: string; label: string; icon: IconName; key: string; primary?: boolean };

const OWNER_LABELS: Record<string, string> = { mesh: "To'r", media: "MediaGrid" };
const OWNER_HREFS: Record<string, string> = { mesh: "/app/console/mesh", media: "/app/console/media" };

const ALL_DESTINATIONS: NavItem[] = [
  { href: "/app/chats", label: "Chatlar", icon: "chat", key: "chats", primary: true },
  { href: "/app/feed", label: "Lenta", icon: "feed", key: "feed", primary: true },
  { href: "/app/shorts", label: "Shorts", icon: "shorts", key: "shorts", primary: true },
  { href: "/app/profile", label: "Profil", icon: "people", key: "profile", primary: true },
  { href: "/app/media", label: "MediaGrid", icon: "video", key: "media" },
  { href: "/app/people", label: "Odamlar", icon: "people", key: "people" },
  { href: "/app/contacts", label: "Kontaktlar", icon: "phone", key: "contacts" },
  { href: "/app/mesh", label: "To'r", icon: "mesh", key: "mesh" },
  { href: "/app/settings", label: "Sozlamalar", icon: "settings", key: "settings" },
];

/* Rail: faqat 4 tab; qolgan manzillar avatar menyusi va Profil qatorlarida */
const RAIL_NAV: NavItem[] = ALL_DESTINATIONS.slice(0, 4);

const NAV = ALL_DESTINATIONS;

type SearchRes = {
  users: UserLite[];
  chats: { id: string; title: string | null; avatarUrl: string | null; type: string }[];
  messages: MessageDTO[];
  posts: (PostDTO & { author: UserLite | null })[];
  tags: string[];
};

/* TASK 3 — mobil pastki nav: aynan 4 tab (spec) */
const BOTTOM_NAV: { key: string; href: string; icon: IconName }[] = [
  { key: "chats", href: "/app/chats", icon: "chat" },
  { key: "feed", href: "/app/feed", icon: "feed" },
  { key: "shorts", href: "/app/shorts", icon: "shorts" },
  { key: "profile", href: "/app/profile", icon: "people" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, setUser, update, settings, toast, chatOpen, setSearchOpener } = useApp();

  const [online, setOnline] = useState(true);
  const [wasOffline, setWasOffline] = useState(false);
  const [unread, setUnread] = useState(0);

  /* TASK 10 — ulanish banneri: 32px, header ostida, modal emas */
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
  const [notes, setNotes] = useState<{ id: string; title: string; body: string | null; type: string; read: boolean; createdAt: string }[]>([]);
  const [noteOpen, setNoteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchRes | null>(null);
  const [searching, setSearching] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const active = useMemo(() => NAV.find((n) => n.href !== "/app/profile" && pathname.startsWith(n.href))?.key ?? "chats", [pathname]);
  const profileHref = "/app/profile";
  const T = useMemo(() => makeT(settings.language), [settings.language]);
  const isSubRoute = useMemo(() => {
    const seg = pathname.split("/").filter(Boolean);
    return seg.length > 2 && seg[1] !== "chats" || pathname.startsWith("/app/u/") || pathname.startsWith("/app/settings/");
  }, [pathname]);

  const loadBadges = useCallback(async () => {
    try {
      const [c, n] = await Promise.all([
        api<{ unreadTotal: number }>("/api/chats"),
        api<{ notifications: typeof notes; unread: number }>("/api/users?scope=notifications"),
      ]);
      setUnread(c.unreadTotal ?? 0);
      setNotes(n.notifications ?? []);
    } catch {
      /* tarmoq xatosi — jim o'tamiz */
    }
  }, []);

  useEffect(() => {
    loadBadges();
    const t = setInterval(() => { if (document.visibilityState === "visible") loadBadges(); }, 25000);
    return () => clearInterval(t);
  }, [loadBadges]);

  /* TASK 4 — sahifa header'laridagi qidiruv ikonkasi palette'ni ochadi */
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

  const unreadNotes = notes.filter((n) => !n.read).length;

  const navLabel = (n: NavItem) =>
    user?.owner && OWNER_LABELS[n.key] ? OWNER_LABELS[n.key] : translate(`nav.${n.key}` as DictKey, settings.language);

  const navHref = (n: NavItem) => (user?.owner && OWNER_HREFS[n.key] ? OWNER_HREFS[n.key] : n.href);

  return (
    <div
      className="grid h-dvh w-full overflow-hidden"
      style={{ gridTemplateColumns: "auto minmax(0, 1fr)" }}
    >
      {/* RAIL — tablet 768–1023 va desktop 1024+ (72px) */}
      <aside
        className="hidden md:flex w-18 shrink-0 flex-col items-center gap-1 border-r border-border py-4"
        style={{ background: "color-mix(in srgb, var(--bg-subtle) 70%, transparent)" }}
      >
        <Link href="/app/chats" className="mb-3 transition-transform hover:scale-105" title="50gram" aria-label="50gram — bosh sahifa">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-50gram.png" alt="50gram" width={40} height={40} className="h-10 w-10 rounded-md object-cover" />
        </Link>
        {RAIL_NAV.map((n) => {
          const on = active === n.key;
          return (
            <Link
              key={n.key}
              href={navHref(n)}
              title={n.label}
              aria-label={n.label}
              aria-current={on ? "page" : undefined}
              className="group relative grid h-11 w-11 place-items-center rounded-md transition-colors"
              style={{
                background: on ? "var(--brand-soft)" : "transparent",
                color: on ? "var(--brand)" : "var(--text-3)",
                transitionDuration: "var(--fast)",
              }}
            >
              <Icon name={n.icon} size={21} />
              {n.key === "chats" && unread > 0 && <Badge count={unread} tone="danger" className="absolute right-1 top-1" />}
              <span
                className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-sm border border-border bg-surface px-2 py-1 text-xs font-medium opacity-0 shadow-md transition-opacity group-hover:opacity-100"
              >
                {navLabel(n)}
              </span>
            </Link>
          );
        })}

        <div className="mt-auto flex flex-col items-center gap-1">
          <button
            title="Tez tema"
            aria-label="Tez tema almashtirish"
            onClick={() => update({ theme: settings.theme === "daylight" ? "midnight" : "daylight" })}
            className="grid h-11 w-11 place-items-center rounded-md text-text-3 transition-colors hover:bg-surface-2 hover:text-text"
          >
            <Icon name="palette" size={18} />
          </button>
          <button
            title="Qidiruv (⌘K)"
            aria-label="Qidiruv (Command K)"
            onClick={() => setPaletteOpen(true)}
            className="grid h-11 w-11 place-items-center rounded-md text-text-3 transition-colors hover:bg-surface-2 hover:text-text"
          >
            <Icon name="search" size={18} />
          </button>
          {user && <Avatar name={user.name} src={user.avatarUrl} size={36} online onClick={() => router.push(profileHref)} className="mt-1" />}
        </div>
      </aside>

      {/* ASOSIY USTUN */}
      <div className="flex h-dvh min-w-0 flex-col">
        {/* HEADER — mobil: 56px sticky, maksimal 2 ikonka; chat ochiq bo'lsa yashiriladi */}
        {!chatOpen && (
          <header
            className="relative z-40 flex shrink-0 items-center gap-3 border-b border-border px-4 md:h-14 md:min-h-14"
            style={{
              height: "var(--header-h)",
              position: "sticky",
              top: 0,
              background: "color-mix(in srgb, var(--bg) 82%, transparent)",
              backdropFilter: "blur(12px)",
            }}
          >
            <div className="flex min-w-0 items-center gap-1 md:hidden">
              {isSubRoute && (
                <button onClick={() => router.back()} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-text-2 hover:bg-surface-2" aria-label="Orqaga">
                  <Icon name="arrowLeft" size={22} />
                </button>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-50gram.png" alt="50gram" width={32} height={32} className="h-8 w-8 shrink-0 rounded-sm object-cover" />
              <span className="truncate t-title">{translate(`nav.${active}` as DictKey, settings.language)}</span>
            </div>

            <button
              onClick={() => setPaletteOpen(true)}
              className="btn btn-ghost hidden min-w-60 justify-start gap-2 !px-3 !py-2 text-sm font-normal md:flex"
              style={{ color: "var(--text-3)", border: "1px solid var(--border)" }}
              aria-label="Qidiruv: odam, chat, xabar, post"
            >
              <Icon name="search" size={15} />
              Qidirish: odam, chat, xabar, post…
              <kbd className="ml-auto rounded-sm border border-border px-1.5 py-0.5 text-xs">⌘K</kbd>
            </button>

            {/* O'ng tomonda MAKSIMAL 2 ikonka amal (mobilda): bildirishnoma + sozlamalar */}
            <div className="ml-auto flex items-center gap-1">
              <div className="relative">
                <button
                  onClick={() => { setNoteOpen((v) => !v); setMenuOpen(false); }}
                  className="relative grid h-11 w-11 place-items-center rounded-full text-text-2 transition-colors hover:bg-surface-2"
                  aria-label="Bildirishnomalar"
                >
                  <Icon name="bell" size={20} />
                  {unreadNotes > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full" style={{ background: "var(--danger)" }} />}
                </button>
                {noteOpen && <NotesPanel notes={notes} unreadNotes={unreadNotes} onClose={() => setNoteOpen(false)} onReadAll={async () => {
                  await api("/api/users", { method: "POST", body: { action: "read_all" } }).catch(() => undefined);
                  setNotes((n) => n.map((x) => ({ ...x, read: true })));
                }} />}
              </div>

              {/* Desktopda avatar menyusi (barcha yo'nalishlar shu yerda) */}
              <div className="relative">
                <button
                  onClick={() => { setMenuOpen((v) => !v); setNoteOpen(false); }}
                  className="hidden items-center gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-surface-2 md:flex"
                  aria-label="Profil menyusi"
                  aria-haspopup="menu"
                >
                  {user && <Avatar name={user.name} src={user.avatarUrl} size={28} />}
                  <Icon name="chevron" size={14} className="hidden rotate-90 md:block" style={{ color: "var(--text-3)" }} />
                </button>
                {/* Mobilda: sozlamalar tugmasi (2-ikonka chegarasi) */}
                <button
                  onClick={() => router.push("/app/settings")}
                  className="grid h-11 w-11 place-items-center rounded-full text-text-2 transition-colors hover:bg-surface-2 md:hidden"
                  aria-label="Sozlamalar"
                >
                  <Icon name="settings" size={20} />
                </button>
                {menuOpen && (
                  <div style={{ maxHeight: "70vh" }} className="card pop absolute right-0 top-12 z-80 w-60 overflow-y-auto scroll-thin shadow-lg">
                    {user && (
                      <div className="border-b border-border px-4 py-3">
                        <p className="flex items-center gap-1 text-sm font-medium">
                          {user.name} {user.verified && <Icon name="verified" size={13} style={{ color: "var(--accent-2)" }} />}
                        </p>
                        <p className="text-xs text-text-3">@{user.username}{user.premium ? " · PREMIUM" : ""}</p>
                      </div>
                    )}
                    {[
                      { label: "Profilim", icon: "people" as IconName, go: () => user && router.push(profileHref) },
                      { label: "Odamlar", icon: "users" as IconName, go: () => router.push("/app/people") },
                      { label: "Kontaktlarim", icon: "phone" as IconName, go: () => router.push("/app/contacts") },
                      { label: user?.owner ? "MediaGrid" : "Qo'ng'iroqlar", icon: "video" as IconName, go: () => router.push(user?.owner ? "/app/console/media" : "/app/media") },
                      { label: user?.owner ? "To'r paneli" : "Tizim holati", icon: "mesh" as IconName, go: () => router.push(user?.owner ? "/app/console/mesh" : "/app/mesh") },
                      { label: "Sozlamalar", icon: "settings" as IconName, go: () => router.push("/app/settings") },
                      { label: settings.theme === "daylight" ? "Tungi rejim" : "Kunduzgi rejim", icon: "palette" as IconName, go: () => update({ theme: settings.theme === "daylight" ? "midnight" : "daylight" }) },
                    ].map((m) => (
                      <button
                        key={m.label}
                        onClick={() => { m.go(); setMenuOpen(false); }}
                        className="flex min-h-11 w-full items-center gap-2.5 px-4 text-left text-sm font-medium transition-colors hover:bg-surface-2"
                      >
                        <Icon name={m.icon} size={16} style={{ color: "var(--text-2)" }} />
                        {m.label}
                      </button>
                    ))}
                    <button
                      onClick={logout}
                      className="flex min-h-11 w-full items-center gap-2.5 border-t border-border px-4 text-left text-sm font-medium transition-colors hover:bg-surface-2"
                      style={{ color: "var(--danger)" }}
                    >
                      <Icon name="logout" size={16} />
                      Chiqish
                    </button>
                  </div>
                )}
              </div>

              <Link href="/app/mesh" className="chip hidden !text-xs lg:inline-flex" title="Tizim holati">
                <span className="h-1.5 w-1.5 rounded-full bg-online" /> Himoyalangan ulanish
              </Link>
            </div>
          </header>
        )}

        {/* Ulanish banneri — offline'da ko'rinadi, tiklanganda "Ulanmoqda..." va yo'qoladi */}
        {!online && (
          <div
            className="flex shrink-0 items-center justify-center gap-2 text-white"
            style={{ height: 32, background: "var(--danger)" }}
            role="status"
          >
            <Icon name="close" size={12} /> Ulanish yo&apos;q — xabarlar navbatda kutadi
          </div>
        )}
        {online && wasOffline && (
          <div
            className="flex shrink-0 items-center justify-center gap-2 text-white"
            style={{ height: 32, background: "var(--brand)", animation: "pop .2s both" }}
            role="status"
          >
            <Icon name="check" size={12} /> {T("net.reconnecting")}
          </div>
        )}
        <AutoHideReconnecting wasOffline={wasOffline} onDone={() => setWasOffline(false)} />

        {/* CONTENT — kenglik content-max bilan cheklanadi, markazda */}
        <main
          className="scroll-thin relative z-0 min-h-0 min-w-0 flex-1 overflow-x-clip overflow-y-auto"
          style={chatOpen ? undefined : { paddingBottom: "calc(var(--bottomnav-h) + env(safe-area-inset-bottom))" }}
        >
          <div className="mx-auto flex h-full w-full max-w-full flex-col lg:max-w-content-max">
            {children}
          </div>
        </main>
      </div>

      {/* PASTKI NAV — faqat mobil, chat ochiq bo'lsa yashiriladi (kompozitor o'rnini egallaydi) */}
      {!chatOpen && (
        <nav
          className="fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-border pb-[env(safe-area-inset-bottom)] md:hidden"
          style={{ height: "calc(var(--bottomnav-h) + env(safe-area-inset-bottom))", background: "color-mix(in srgb, var(--bg) 92%, transparent)", backdropFilter: "blur(14px)" }}
          aria-label="Asosiy navigatsiya"
        >
          {BOTTOM_NAV.map((n) => {
            const on = active === n.key;
            const label = n.key === "profile" ? T("nav.profile") : translate(`nav.${n.key}` as DictKey, settings.language);
            return (
              <Link key={n.key} href={n.href} className="relative flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 t-micro font-medium transition-colors" style={{ color: on ? "var(--brand)" : "var(--text-3)", transitionDuration: "var(--fast)" }} aria-current={on ? "page" : undefined}>
                <span className="relative">
                  <Icon name={n.icon} size={22} />
                  {n.key === "chats" && unread > 0 && <Badge count={unread} tone="danger" className="absolute -right-2 -top-1.5" />}
                </span>
                {label}
              </Link>
            );
          })}
        </nav>
      )}

      {/* COMMAND PALETTE — ⌘K qidiruv */}
      {paletteOpen && (
        <div className="fixed inset-0 z-85 flex items-start justify-center bg-black/60 p-4 backdrop-blur-sm" style={{ paddingTop: "12vh" }} onClick={() => setPaletteOpen(false)}>
          <div className="card rise w-full max-w-xl overflow-hidden shadow-lg" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <Icon name="search" size={17} style={{ color: "var(--text-3)" }} />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Odamlar, chatlar, xabarlar, postlarni qidiring…"
                className="w-full bg-transparent text-sm outline-none"
                aria-label="Qidiruv"
              />
              {searching && <span className="text-xs text-text-3">…</span>}
              <kbd className="rounded-sm border border-border px-1.5 py-0.5 text-xs text-text-3">ESC</kbd>
            </div>
            <div className="scroll-thin overflow-y-auto p-2" style={{ maxHeight: "52vh" }}>
              {!results && !searching && (
                <div className="px-3 py-8 text-center text-xs text-text-3">
                  Qidiruv natijalari shu yerda ko'rinadi. Masalan: <span className="font-medium text-text-2">samarqand</span>,{" "}
                  <span className="font-medium text-text-2">aziza</span>,{" "}
                  <span className="font-medium text-text-2">registon</span>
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
                        <Hit key={c.id} onClick={() => { router.push(`/app/chats?c=${c.id}`); setPaletteOpen(false); }} icon={<span className="grid h-8 w-8 place-items-center rounded-full bg-surface-2 text-brand"><Icon name="chat" size={15} /></span>} title={c.title ?? "Chat"} sub={c.type} />
                      ))}
                    </Group>
                  )}
                  {results.messages.length > 0 && (
                    <Group title="Xabarlar">
                      {results.messages.map((m) => (
                        <Hit key={m.id} onClick={() => { router.push(`/app/chats?c=${m.chatId}`); setPaletteOpen(false); }} icon={<span className="grid h-8 w-8 place-items-center rounded-full bg-surface-2 text-text-2"><Icon name="send" size={14} /></span>} title={m.sender?.name ?? ""} sub={m.body ?? ""} />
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
                    <p className="px-3 py-8 text-center text-xs text-text-3">«{q}» bo'yicha hech narsa topilmadi</p>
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

/* "Ulanmoqda..." — tiklanganidan 1.5s keyin yo'qoladi */
function AutoHideReconnecting({ wasOffline, onDone }: { wasOffline: boolean; onDone: () => void }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!wasOffline) return;
    setShow(true);
    const t = setTimeout(() => {
      setShow(false);
      onDone();
    }, 1500);
    return () => clearTimeout(t);
  }, [wasOffline, onDone]);
  if (!show || typeof navigator === "undefined" || !navigator.onLine) return null;
  return null;
}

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
    <div style={{ maxHeight: "70vh" }} className="card pop absolute right-0 top-12 z-80 w-75 overflow-y-auto scroll-thin shadow-lg">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <p className="text-sm font-medium">Bildirishnomalar</p>
        <div className="flex items-center gap-2">
          <span className="chip !py-0.5 !text-xs">{unreadNotes} yangi</span>
          {unreadNotes > 0 && (
            <button onClick={onReadAll} className="min-h-11 text-xs font-medium text-brand md:min-h-0">
              O'qilgan
            </button>
          )}
          <button onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full text-text-3 hover:bg-surface-2 md:hidden" aria-label="Yopish">
            <Icon name="close" size={16} />
          </button>
        </div>
      </div>
      <div className="scroll-thin max-h-80 overflow-y-auto">
        {notes.length === 0 && <p className="px-4 py-8 text-center text-xs text-text-3">Hozircha bo'sh</p>}
        {notes.map((n) => (
          <div key={n.id} className="flex gap-3 border-b border-border px-4 py-3 last:border-0">
            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-md bg-surface-2" style={{ color: n.read ? "var(--text-3)" : "var(--brand)" }}>
              <Icon name={n.type === "like" ? "heart" : n.type === "follow" ? "users" : n.type === "comment" ? "comment" : "chat"} size={15} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{n.title}</p>
              {n.body && <p className="truncate text-xs text-text-2">{n.body}</p>}
              <p className="mt-0.5 text-xs text-text-3">{timeAgo(n.createdAt)}</p>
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
      <p className="px-3 py-1.5 text-xs font-medium uppercase tracking-[0.08em] text-text-3">
        {title}
      </p>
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
        <span className="block truncate text-xs text-text-3">{sub}</span>
      </span>
    </button>
  );
}
