"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";
import { Avatar, useApp } from "@/components/providers";
import { api, timeAgo } from "@/lib/client";
import type { MessageDTO, PostDTO, UserLite } from "@/lib/types";
import { translate, type DictKey } from "@/lib/i18n";

type NavItem = { href: string; label: string; icon: IconName; key: string; primary?: boolean };

const OWNER_LABELS: Record<string, string> = { mesh: "To'r", media: "MediaGrid" };
const OWNER_HREFS: Record<string, string> = { mesh: "/app/console/mesh", media: "/app/console/media" };

const NAV: NavItem[] = [
  { href: "/app/chats", label: "Chatlar", icon: "chat", key: "chats", primary: true },
  { href: "/app/lenta", label: "Lenta", icon: "feed", key: "feed", primary: true },
  { href: "/app/shorts", label: "Shorts", icon: "shorts", key: "shorts", primary: true },
  { href: "/app/media", label: "MediaGrid", icon: "video", key: "media" },
  { href: "/app/people", label: "Odamlar", icon: "people", key: "people" },
  { href: "/app/contacts", label: "Kontaktlar", icon: "phone", key: "contacts", primary: true },
  { href: "/app/mesh", label: "To'r", icon: "mesh", key: "mesh" },
  { href: "/app/settings", label: "Sozlamalar", icon: "settings", key: "settings", primary: true },
];

type SearchRes = {
  users: UserLite[];
  chats: { id: string; title: string | null; avatarUrl: string | null; type: string }[];
  messages: MessageDTO[];
  posts: (PostDTO & { author: UserLite | null })[];
  tags: string[];
};

export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, setUser, update, settings, toast } = useApp();

  const [unread, setUnread] = useState(0);
  const [notes, setNotes] = useState<{ id: string; title: string; body: string | null; type: string; read: boolean; createdAt: string }[]>([]);
  const [noteOpen, setNoteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchRes | null>(null);
  const [searching, setSearching] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const active = useMemo(() => NAV.find((n) => pathname.startsWith(n.href))?.key ?? "chats", [pathname]);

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

  return (
    <div className="flex h-[100dvh] overflow-hidden">
      {/* RAIL */}
      <aside className="hidden w-[78px] shrink-0 flex-col items-center gap-1 border-r py-4 md:flex" style={{ borderColor: "var(--border)", background: "color-mix(in srgb,var(--bg-2) 70%, transparent)" }}>
        <Link href="/app/chats" className="mb-3 transition-transform hover:scale-105" title="50gram">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-50gram.png" alt="50gram" width={42} height={42} className="h-[42px] w-[42px] rounded-[13px] object-cover" />
        </Link>
        {NAV.map((n) => {
          const on = active === n.key;
          const label = user?.owner && OWNER_LABELS[n.key] ? OWNER_LABELS[n.key] : translate(`nav.${n.key}` as DictKey, settings.language);
          return (
            <Link
              key={n.key}
              href={user?.owner && OWNER_HREFS[n.key] ? OWNER_HREFS[n.key] : n.href}
              title={n.label}
              className="group relative grid h-12 w-12 place-items-center rounded-2xl transition-all"
              style={{ background: on ? "color-mix(in srgb,var(--accent) 16%, transparent)" : "transparent", color: on ? "var(--accent)" : "var(--text-dim)" }}
            >
              <Icon name={n.icon} size={21} />
              {n.key === "chats" && unread > 0 && (
                <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] font-bold text-white" style={{ background: "var(--danger)" }}>
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
              <span className="pointer-events-none absolute left-[58px] z-50 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold opacity-0 shadow transition-opacity group-hover:opacity-100" style={{ background: "var(--surface-3)", color: "var(--text)" }}>
                {label}
              </span>
            </Link>
          );
        })}

        <div className="mt-auto flex flex-col items-center gap-2">
          <button
            title="Tez tema"
            onClick={() => update({ theme: settings.theme === "daylight" ? "midnight" : "daylight" })}
            className="grid h-10 w-10 place-items-center rounded-2xl transition-colors hover:bg-[var(--surface-2)]"
            style={{ color: "var(--text-dim)" }}
          >
            <Icon name="palette" size={18} />
          </button>
          <button title="Qidiruv (⌘K)" onClick={() => setPaletteOpen(true)} className="grid h-10 w-10 place-items-center rounded-2xl transition-colors hover:bg-[var(--surface-2)]" style={{ color: "var(--text-dim)" }}>
            <Icon name="search" size={18} />
          </button>
          {user && <Avatar name={user.name} src={user.avatarUrl} size={38} status="online" onClick={() => router.push(`/app/u/${user.username}`)} className="mt-1" />}
        </div>
      </aside>

      {/* MAIN */}
      <div className="flex min-w-0 max-w-full flex-1 flex-col overflow-x-clip">
        <header className="relative z-40 flex h-14 shrink-0 items-center gap-3 border-b px-4" style={{ borderColor: "var(--border)", background: "color-mix(in srgb,var(--bg) 82%, transparent)", backdropFilter: "blur(12px)" }}>
          <button onClick={() => setPaletteOpen(true)} className="btn btn-ghost hidden min-w-[240px] justify-start gap-2 !px-3 !py-2 text-[13px] font-normal sm:flex" style={{ color: "var(--text-mute)", border: "1px solid var(--border)" }}>
            <Icon name="search" size={15} />
            Qidirish: odam, chat, xabar, post…
            <kbd className="ml-auto rounded border px-1.5 py-0.5 text-[10px]" style={{ borderColor: "var(--border-strong)" }}>
              ⌘K
            </kbd>
          </button>

          <div className="flex items-center gap-2 sm:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-50gram.png" alt="50gram" width={32} height={32} className="h-8 w-8 rounded-[10px] object-cover" />
            <span className="font-display text-sm font-bold">{translate(`nav.${active}` as DictKey, settings.language)}</span>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <Link href="/app/mesh" className="chip hidden !text-[11px] lg:inline-flex" title="Tizim holati">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: "#22c55e" }} /> Himoyalangan ulanish
            </Link>

            <div className="relative">
              <button onClick={() => { setNoteOpen((v) => !v); setMenuOpen(false); }} className="btn btn-ghost relative !px-2.5 !py-2" style={{ color: "var(--text-dim)" }} aria-label="Bildirishnomalar">
                <Icon name="bell" size={18} />
                {unreadNotes > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full" style={{ background: "var(--danger)" }} />}
              </button>
              {noteOpen && (
                <div className="card pop absolute right-0 top-12 z-[80] max-h-[70vh] w-[300px] overflow-y-auto scroll-thin shadow-[var(--shadow)]">
                  <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--border)" }}>
                    <p className="text-sm font-bold">Bildirishnomalar</p>
                    <div className="flex items-center gap-2">
                      <span className="chip !py-0.5 !text-[10px]">{unreadNotes} yangi</span>
                      {unreadNotes > 0 && (
                        <button
                          onClick={async () => {
                            await api("/api/users", { method: "POST", body: { action: "read_all" } }).catch(() => undefined);
                            setNotes((n) => n.map((x) => ({ ...x, read: true })));
                          }}
                          className="text-[11px] font-bold"
                          style={{ color: "var(--accent)" }}
                        >
                          O'qilgan
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="scroll-thin max-h-[320px] overflow-y-auto">
                    {notes.length === 0 && <p className="px-4 py-8 text-center text-xs" style={{ color: "var(--text-mute)" }}>Hozircha bo'sh</p>}
                    {notes.map((n) => (
                      <div key={n.id} className="flex gap-3 border-b px-4 py-3 last:border-0" style={{ borderColor: "var(--border)" }}>
                        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl" style={{ background: "var(--surface-2)", color: n.read ? "var(--text-mute)" : "var(--accent)" }}>
                          <Icon name={n.type === "like" ? "heart" : n.type === "follow" ? "users" : n.type === "comment" ? "comment" : "chat"} size={15} />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold">{n.title}</p>
                          {n.body && <p className="truncate text-[11px]" style={{ color: "var(--text-dim)" }}>{n.body}</p>}
                          <p className="mt-0.5 text-[10px]" style={{ color: "var(--text-mute)" }}>{timeAgo(n.createdAt)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="relative">
              <button onClick={() => { setMenuOpen((v) => !v); setNoteOpen(false); }} className="flex items-center gap-2 rounded-xl px-1.5 py-1 transition-colors hover:bg-[var(--surface-2)]">
                {user && <Avatar name={user.name} src={user.avatarUrl} size={30} />}
                <Icon name="chevron" size={14} className="hidden rotate-90 sm:block" style={{ color: "var(--text-mute)" }} />
              </button>
              {menuOpen && (
                <div className="card pop absolute right-0 top-12 z-[80] max-h-[70vh] w-60 overflow-y-auto scroll-thin shadow-[var(--shadow)]">
                  {user && (
                    <div className="border-b px-4 py-3" style={{ borderColor: "var(--border)" }}>
                      <p className="flex items-center gap-1 text-sm font-bold">
                        {user.name} {user.verified && <Icon name="verified" size={13} style={{ color: "var(--accent-2)" }} />}
                      </p>
                      <p className="text-[11px]" style={{ color: "var(--text-mute)" }}>@{user.username}{user.premium ? " · PREMIUM" : ""}</p>
                    </div>
                  )}
                  {[
                    { label: "Profilim", icon: "users" as IconName, go: () => user && router.push(`/app/u/${user.username}`) },
                    { label: "Kontaktlarim", icon: "phone" as IconName, go: () => router.push("/app/contacts") },
                    { label: "Sozlamalar", icon: "settings" as IconName, go: () => router.push("/app/settings") },
                    { label: "To'r paneli", icon: "mesh" as IconName, go: () => router.push("/app/mesh") },
                    { label: settings.theme === "daylight" ? "Tungi rejim" : "Kunduzgi rejim", icon: "palette" as IconName, go: () => update({ theme: settings.theme === "daylight" ? "midnight" : "daylight" }) },
                  ].map((m) => (
                    <button key={m.label} onClick={() => { m.go(); setMenuOpen(false); }} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13px] font-medium transition-colors hover:bg-[var(--surface-2)]">
                      <Icon name={m.icon} size={16} style={{ color: "var(--text-dim)" }} />
                      {m.label}
                    </button>
                  ))}
                  <button onClick={logout} className="flex w-full items-center gap-2.5 border-t px-4 py-2.5 text-left text-[13px] font-semibold transition-colors hover:bg-[var(--surface-2)]" style={{ borderColor: "var(--border)", color: "var(--danger)" }}>
                    <Icon name="logout" size={16} />
                    Chiqish
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="scroll-thin relative z-0 min-h-0 min-w-0 flex-1 overflow-x-clip overflow-y-auto pb-16 md:pb-0">{children}</main>
      </div>

      {/* MOBILE NAV */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t pb-[env(safe-area-inset-bottom)] md:hidden" style={{ borderColor: "var(--border)", background: "color-mix(in srgb,var(--bg) 92%, transparent)", backdropFilter: "blur(14px)" }}>
        {NAV.filter((n) => n.primary).map((n) => {
          const on = active === n.key;
          const label = user?.owner && OWNER_LABELS[n.key] ? OWNER_LABELS[n.key] : translate(`nav.${n.key}` as DictKey, settings.language);
          return (
            <Link key={n.key} href={user?.owner && OWNER_HREFS[n.key] ? OWNER_HREFS[n.key] : n.href} className="relative flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-semibold" style={{ color: on ? "var(--accent)" : "var(--text-mute)" }}>
              <Icon name={n.icon} size={19} />
              {label}
              {n.key === "chats" && unread > 0 && <span className="absolute right-[22%] top-1.5 h-1.5 w-1.5 rounded-full" style={{ background: "var(--danger)" }} />}
              {on && <span className="absolute inset-x-5 top-0 h-0.5 rounded-full" style={{ background: "var(--accent)" }} />}
            </Link>
          );
        })}
      </nav>

      {/* COMMAND PALETTE */}
      {paletteOpen && (
        <div className="fixed inset-0 z-[85] flex items-start justify-center bg-black/60 p-4 pt-[12vh] backdrop-blur-sm" onClick={() => setPaletteOpen(false)}>
          <div className="card rise w-full max-w-xl overflow-hidden shadow-[var(--shadow)]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 border-b px-4 py-3" style={{ borderColor: "var(--border)" }}>
              <Icon name="search" size={17} style={{ color: "var(--text-mute)" }} />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Odamlar, chatlar, xabarlar, postlarni qidiring…"
                className="w-full bg-transparent text-sm outline-none"
              />
              {searching && <span className="text-[10px]" style={{ color: "var(--text-mute)" }}>…</span>}
              <kbd className="rounded border px-1.5 py-0.5 text-[10px]" style={{ borderColor: "var(--border-strong)", color: "var(--text-mute)" }}>ESC</kbd>
            </div>
            <div className="scroll-thin max-h-[52vh] overflow-y-auto p-2">
              {!results && !searching && (
                <div className="px-3 py-8 text-center text-xs" style={{ color: "var(--text-mute)" }}>
                  Qidiruv natijalari shu yerda ko'rinadi. Masalan: <span className="font-semibold" style={{ color: "var(--text-dim)" }}>samarqand</span>,{" "}
                  <span className="font-semibold" style={{ color: "var(--text-dim)" }}>aziza</span>,{" "}
                  <span className="font-semibold" style={{ color: "var(--text-dim)" }}>registon</span>
                </div>
              )}
              {results && (
                <>
                  {results.users.length > 0 && (
                    <Group title="Odamlar">
                      {results.users.map((u) => (
                        <Hit key={u.id} onClick={() => { router.push(`/app/u/${u.username}`); setPaletteOpen(false); }} icon={<Avatar name={u.name} src={u.avatarUrl} size={30} />} title={u.name} sub={`@${u.username}${u.phone ? ` · ${u.phone}` : ""}`} />
                      ))}
                    </Group>
                  )}
                  {results.chats.length > 0 && (
                    <Group title="Chatlar">
                      {results.chats.map((c) => (
                        <Hit key={c.id} onClick={() => { router.push(`/app/chats?c=${c.id}`); setPaletteOpen(false); }} icon={<span className="grid h-8 w-8 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--accent)" }}><Icon name="chat" size={15} /></span>} title={c.title ?? "Chat"} sub={c.type} />
                      ))}
                    </Group>
                  )}
                  {results.messages.length > 0 && (
                    <Group title="Xabarlar">
                      {results.messages.map((m) => (
                        <Hit key={m.id} onClick={() => { router.push(`/app/chats?c=${m.chatId}`); setPaletteOpen(false); }} icon={<span className="grid h-8 w-8 place-items-center rounded-full" style={{ background: "var(--surface-2)", color: "var(--text-dim)" }}><Icon name="send" size={14} /></span>} title={m.sender?.name ?? ""} sub={m.body ?? ""} />
                      ))}
                    </Group>
                  )}
                  {results.posts.length > 0 && (
                    <Group title="Postlar">
                      {results.posts.map((p) => (
                        <Hit key={p.id} onClick={() => { router.push(`/app/feed?p=${p.id}`); setPaletteOpen(false); }} icon={<span className="h-8 w-8 overflow-hidden rounded-lg"><img src={p.thumbUrl ?? p.mediaUrl} alt="" className="h-full w-full object-cover" /></span>} title={p.caption ?? "Post"} sub={`${p.kind} · ${p.likesCount} layk`} />
                      ))}
                    </Group>
                  )}
                  {results.users.length + results.chats.length + results.messages.length + results.posts.length === 0 && (
                    <p className="px-3 py-8 text-center text-xs" style={{ color: "var(--text-mute)" }}>«{q}» bo'yicha hech narsa topilmadi</p>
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

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-1">
      <p className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>
        {title}
      </p>
      {children}
    </div>
  );
}

function Hit({ icon, title, sub, onClick }: { icon: ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-2)]">
      {icon}
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-semibold">{title}</span>
        <span className="block truncate text-[11px]" style={{ color: "var(--text-mute)" }}>{sub}</span>
      </span>
    </button>
  );
}
