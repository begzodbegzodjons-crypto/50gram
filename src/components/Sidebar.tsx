"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bookmark,
  Contact,
  LayoutGrid,
  LogOut,
  Megaphone,
  Moon,
  PhoneCall,
  Radio,
  Settings,
  Sun,
  UserRound,
  Users,
} from "lucide-react";
import { Avatar } from "./Avatar";
import { LogoMark } from "./Logo";
import { APP } from "@/lib/constants";
import { chiqishAction, mavzuniAlmashtirishAction, saqlanganlargaOtishAction } from "@/lib/actions";

type RailUser = { id: number; name: string; username: string; emoji: string; avatarColor: string };

const NAV_ITEMS = [
  { href: "/profil", label: "Profil", icon: UserRound },
  { href: "/yangi/guruh", label: "Guruh", icon: Users },
  { href: "/yangi/kanal", label: "Kanal", icon: Megaphone },
  { href: "/kontaktlar", label: "Aloqa", icon: Contact },
  { href: "/qongiroqlar", label: "Qo'ng'iroq", icon: PhoneCall },
  { href: "/jonli", label: "Jonli", icon: Radio },
  { href: "/sozlamalar", label: "Sozlama", icon: Settings },
];

export function Sidebar({ user, isLight }: { user: RailUser; isLight: boolean }) {
  const pathname = usePathname();
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <aside className="rail hidden h-dvh w-[80px] shrink-0 flex-col border-r line lg:flex">
      <div className="flex justify-center pt-4 pb-3">
        <Link href="/suhbatlar" title="50gram" className="transition-transform hover:scale-105">
          <LogoMark size={42} />
        </Link>
      </div>

      <div className="hide-scrollbar flex flex-1 flex-col items-center overflow-y-auto px-2">
        <Link
          href="/profil"
          className={`nav-item ${pathname === "/profil" ? "active" : ""}`}
          style={{ paddingTop: 6 }}
          title="Mening profilim"
        >
          <Avatar emoji={user.emoji} color={user.avatarColor} size={34} label={user.name} />
          <span className="max-w-[60px] truncate">{user.name.split(" ")[0]}</span>
        </Link>

        <div className="my-2 h-px w-8" style={{ background: "var(--border)" }} />

        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <Link key={item.href} href={item.href} className={`nav-item w-full ${isActive(item.href) ? "active" : ""}`}>
              <Icon size={20} strokeWidth={1.9} />
              <span>{item.label}</span>
            </Link>
          );
        })}

        <form action={saqlanganlargaOtishAction} className="w-full">
          <button type="submit" className="nav-item w-full" title="Saqlangan xabarlar">
            <Bookmark size={20} strokeWidth={1.9} />
            <span>Saqlangan</span>
          </button>
        </form>
      </div>

      <div className="mt-auto flex flex-col items-center gap-1 px-2 pb-3">
        <form action={mavzuniAlmashtirishAction} className="w-full">
          <input type="hidden" name="theme" value={isLight ? "dark" : "light"} />
          <button type="submit" className="nav-item w-full" title="Tungi/kunduzgi rejim">
            {isLight ? <Moon size={20} strokeWidth={1.9} /> : <Sun size={20} strokeWidth={1.9} />}
            <span>{isLight ? "Tungi" : "Kunduz"}</span>
          </button>
        </form>
        <Link href="/suhbatlar" className="nav-item w-full" title="Suhbatlar">
          <LayoutGrid size={19} strokeWidth={1.9} />
          <span>Suhbat</span>
        </Link>
        <form action={chiqishAction} className="w-full">
          <button type="submit" className="nav-item w-full" title="Chiqish">
            <LogOut size={19} strokeWidth={1.9} />
            <span>Chiqish</span>
          </button>
        </form>
        <div className="pt-1 text-center" style={{ color: "var(--muted)", fontSize: 9, lineHeight: 1.35 }}>
          50gram
          <br />
          v{APP.version}
        </div>
      </div>
    </aside>
  );
}

export function MobileNav({ unread }: { unread: number }) {
  const pathname = usePathname();
  const items = [
    { href: "/suhbatlar", label: "Suhbatlar", icon: LayoutGrid, badge: unread },
    { href: "/qongiroqlar", label: "Qo'ng'iroq", icon: PhoneCall },
    { href: "/jonli", label: "Jonli", icon: Radio },
    { href: "/sozlamalar", label: "Sozlama", icon: Settings },
  ];
  return (
    <nav
      className="panel fixed inset-x-0 bottom-0 z-40 flex items-stretch justify-around border-t line px-2 pb-[env(safe-area-inset-bottom)] md:hidden"
      style={{ backdropFilter: "blur(18px)" }}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className="relative flex flex-1 flex-col items-center gap-1 py-2.5"
            style={{ color: active ? "var(--accent)" : "var(--muted)", fontSize: 10, fontWeight: 600 }}
          >
            <Icon size={21} strokeWidth={active ? 2.4 : 1.9} />
            {item.label}
            {item.badge ? (
              <span className="badge absolute right-3 top-1" style={{ height: 16, minWidth: 16, fontSize: 9 }}>
                {item.badge > 99 ? "99+" : item.badge}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
