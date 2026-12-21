"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Ban,
  BarChart3,
  CreditCard,
  Flag,
  ImageIcon,
  LayoutDashboard,
  LogOut,
  MapPin,
  MessageSquare,
  Phone,
  Radio,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  Video,
  Users,
  Megaphone,
} from "lucide-react";
import { api, BrandingProvider, LangProvider, ThemeProvider, useBranding, useLang } from "@/components/providers";
import { LangSwitcher, ThemeToggle } from "@/components/kit";
import { Avatar } from "@/components/ui";

type NavItem = { href: string; labelKey: string; icon: React.ReactNode };
type NavGroup = { labelKey: string; items: NavItem[] };

const GROUPS: NavGroup[] = [
  {
    labelKey: "nav_section_main",
    items: [{ href: "/", labelKey: "nav_dashboard", icon: <LayoutDashboard size={17} /> }],
  },
  {
    labelKey: "nav_section_growth",
    items: [
      { href: "/users", labelKey: "nav_users", icon: <Users size={17} /> },
      { href: "/ip", labelKey: "nav_ip", icon: <MapPin size={17} /> },
    ],
  },
  {
    labelKey: "nav_section_moderation",
    items: [
      { href: "/groups", labelKey: "nav_groups", icon: <BarChart3 size={17} /> },
      { href: "/messages", labelKey: "nav_messages", icon: <MessageSquare size={17} /> },
      { href: "/reports", labelKey: "nav_reports", icon: <Flag size={17} /> },
      { href: "/appeals", labelKey: "nav_appeals", icon: <ShieldAlert size={17} /> },
    ],
  },
  {
    labelKey: "nav_section_content",
    items: [
      { href: "/reels", labelKey: "nav_reels", icon: <Video size={17} /> },
      { href: "/stories", labelKey: "nav_stories", icon: <ImageIcon size={17} /> },
      { href: "/live", labelKey: "nav_live", icon: <Radio size={17} /> },
      { href: "/calls", labelKey: "nav_calls", icon: <Phone size={17} /> },
      { href: "/ads", labelKey: "nav_ads", icon: <Megaphone size={17} /> },
    ],
  },
  {
    labelKey: "nav_section_other",
    items: [
      { href: "/broadcast", labelKey: "nav_broadcast", icon: <Send size={17} /> },
      { href: "/payments", labelKey: "nav_payments", icon: <CreditCard size={17} /> },
      { href: "/settings", labelKey: "nav_settings", icon: <Settings size={17} /> },
      { href: "/logs", labelKey: "nav_logs", icon: <Ban size={17} /> },
    ],
  },
];

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useLang();
  const branding = useBranding();
  const pathname = usePathname();
  return (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-2.5 px-4 py-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={branding.logo || "/logo.png"} alt={branding.appName} width={34} height={34} className="rounded-xl" />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{branding.appName}</p>
          <p className="text-[10px] uppercase tracking-widest text-slate-400">admin.50gram.uz</p>
        </div>
      </div>
      <nav className="flex-1 space-y-4 overflow-y-auto px-2 pb-4">
        {GROUPS.map((group) => (
          <div key={group.labelKey}>
            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-400">{t(group.labelKey)}</p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition ${
                      active
                        ? "bg-brand-600 font-medium text-white"
                        : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span className={active ? "text-white" : "text-slate-400"}>{item.icon}</span>
                    <span className="truncate">{t(item.labelKey)}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </aside>
  );
}

function Topbar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { t } = useLang();
  const router = useRouter();
  const [expires, setExpires] = useState("");
  const [adminName, setAdminName] = useState("");

  useEffect(() => {
    void api<{ admin?: { name?: string; expires: string } }>("/api/auth/me")
      .then((data) => {
        if (data.admin?.name) setAdminName(data.admin.name);
        if (data.admin?.expires) setExpires(new Date(data.admin.expires).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" }));
      })
      .catch(() => undefined);
  }, []);

  const logout = async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    router.push("/login");
    router.refresh();
  };

  return (
    <header className="flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-3 sm:px-5 dark:border-slate-800 dark:bg-slate-900">
      <button className="rounded-lg border border-slate-200 px-2.5 py-1.5 lg:hidden dark:border-slate-700" onClick={onOpenMenu} aria-label="menu">
        ☰
      </button>
      <div className="min-w-0 flex-1" />
      {adminName ? (
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500/10 px-2.5 py-1.5 text-sm font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">
          <Shield size={14} />
          <span className="hidden sm:inline">{adminName}</span>
        </span>
      ) : null}
      <span className="hidden truncate text-xs text-slate-400 md:block">{t("session_valid_until")}: {expires}</span>
      <LangSwitcher />
      <ThemeToggle />
      <button onClick={logout} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm transition hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800">
        <LogOut size={15} />
        <span className="hidden sm:inline">{t("logout")}</span>
      </button>
    </header>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <BrandingProvider>
      <ThemeProvider>
        <LangProvider>
          <div className="flex h-screen overflow-hidden">
            <div className="hidden lg:block">
              <Sidebar />
            </div>
            {menuOpen ? (
              <div className="fixed inset-0 z-40 lg:hidden">
                <div className="absolute inset-0 bg-black/40" onClick={() => setMenuOpen(false)} />
                <div className="absolute inset-y-0 left-0 w-60 shadow-2xl">
                  <Sidebar onNavigate={() => setMenuOpen(false)} />
                </div>
              </div>
            ) : null}
            <div className="flex min-w-0 flex-1 flex-col">
              <Topbar onOpenMenu={() => setMenuOpen(true)} />
              <main className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">{children}</main>
            </div>
          </div>
        </LangProvider>
      </ThemeProvider>
    </BrandingProvider>
  );
}

/** Foydalanuvchi ustuni (avatar + ism + login) — jadval/detallarda ishlatiladi. */
export function UserCell({ emoji, color, name, username, url }: { emoji: string; color: string; name: string; username: string; url?: string | null }) {
  return (
    <div className="flex items-center gap-2.5">
      <Avatar emoji={emoji} color={color} url={url} size={32} />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{name}</p>
        <p className="truncate text-xs text-slate-400">@{username}</p>
      </div>
    </div>
  );
}
