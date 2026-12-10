import type { Metadata } from "next";
import Link from "next/link";
import {
  BadgeCheck,
  Bookmark,
  Megaphone,
  MessageSquare,
  Pencil,
  PhoneCall,
  Radio,
  Settings,
  Users,
  Video,
} from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getChatSummaries, getContactsForUser, getSettings } from "@/lib/data";
import { Avatar } from "@/components/Avatar";
import { LogoMark } from "@/components/Logo";
import { fmtPhone } from "@/lib/format";
import { saqlanganlargaOtishAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Profil" };

export default async function ProfilePage() {
  const user = await requireUser();
  const [chats, contacts, settings] = await Promise.all([
    getChatSummaries(user.id),
    getContactsForUser(user.id),
    getSettings(user.id),
  ]);
  const groups = chats.filter((chat) => chat.kind === "guruh");
  const channels = chats.filter((chat) => chat.kind === "kanal");
  const unread = chats.reduce((total, chat) => total + chat.unread, 0);

  return (
    <div className="scroll-area h-full overflow-y-auto">
      <div className="chat-bg wp-tungi relative">
        <div className="relative z-10 mx-auto w-full max-w-3xl px-4 pb-8 pt-6 md:px-8 md:pt-10">
          <div className="card overflow-hidden">
            <div className="h-24 w-full" style={{ background: `linear-gradient(120deg, ${user.avatarColor}, color-mix(in srgb, ${user.avatarColor} 45%, #7c3aed))` }} />
            <div className="px-4 pb-4 md:px-6">
              <div className="-mt-10 flex flex-wrap items-end justify-between gap-3">
                <Avatar emoji={user.emoji} color={user.avatarColor} size={82} online label={user.name} className="ring-4" />
                <div className="flex gap-2 pb-1">
                  <Link href="/sozlamalar?tab=profil" className="btn btn-primary" style={{ height: 36 }}>
                    <Pencil size={14} /> Tahrirlash
                  </Link>
                  <Link href="/sozlamalar" className="btn btn-ghost" style={{ height: 36 }}>
                    <Settings size={14} /> Sozlamalar
                  </Link>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-1.5">
                <h1 className="font-display font-bold" style={{ fontSize: 23 }}>{user.name}</h1>
                {user.verified ? <BadgeCheck size={17} style={{ color: "var(--accent)" }} /> : null}
                <span className="pill pill-accent ml-1">online</span>
              </div>
              <p className="muted mt-0.5" style={{ fontSize: 12.5 }}>@{user.username} · {fmtPhone(user.phone)}</p>
              <p className="mt-2 max-w-xl" style={{ fontSize: 13, lineHeight: 1.65 }}>{user.bio || "O'zim haqimda ma'lumot qo'shilmagan."}</p>

              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: "Suhbatlar", value: chats.length, icon: MessageSquare },
                  { label: "Guruhlar", value: groups.length, icon: Users },
                  { label: "Kanallar", value: channels.length, icon: Megaphone },
                  { label: "O'qilmagan", value: unread, icon: Bookmark },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-xl px-3 py-2.5" style={{ background: "var(--panel-2)", border: "1px solid var(--border)" }}>
                    <stat.icon size={14} style={{ color: "var(--accent)" }} />
                    <div className="mt-1 font-display font-bold" style={{ fontSize: 18 }}>{stat.value}</div>
                    <div className="muted" style={{ fontSize: 10.5 }}>{stat.label}</div>
                  </div>
                ))}
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <form action={saqlanganlargaOtishAction}>
                  <button type="submit" className="btn btn-soft w-full" style={{ height: 36 }}>
                    <Bookmark size={14} /> Saqlangan xabarlar
                  </button>
                </form>
                <Link href="/qongiroqlar" className="btn btn-ghost w-full" style={{ height: 36 }}>
                  <PhoneCall size={14} /> Qo&apos;ng&apos;iroqlar
                </Link>
                <Link href="/jonli" className="btn btn-ghost w-full" style={{ height: 36 }}>
                  <Radio size={14} /> Jonli efirlar
                </Link>
              </div>
            </div>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <section className="card p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 font-semibold" style={{ fontSize: 13 }}>
                  <Users size={15} style={{ color: "var(--accent)" }} /> Mening guruhlarim
                </h2>
                <Link href="/yangi/guruh" className="accent" style={{ fontSize: 11 }}>+ Yangi</Link>
              </div>
              {groups.length === 0 ? (
                <p className="muted" style={{ fontSize: 12 }}>Hali guruh yo&apos;q. Birinchisini oching.</p>
              ) : (
                <div className="space-y-1">
                  {groups.slice(0, 6).map((group) => (
                    <Link key={group.id} href={`/suhbatlar/${group.id}`} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-[var(--hover)]">
                      <Avatar emoji={group.emoji} color={group.avatarColor} size={32} live={group.isLive} label={group.title} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium" style={{ fontSize: 12.5 }}>{group.title}</span>
                        <span className="muted block truncate" style={{ fontSize: 10.5 }}>{group.preview}</span>
                      </span>
                      {group.unread > 0 ? <span className="badge">{group.unread}</span> : null}
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="card p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 font-semibold" style={{ fontSize: 13 }}>
                  <Megaphone size={15} style={{ color: "var(--accent)" }} /> Kanallarim
                </h2>
                <Link href="/yangi/kanal" className="accent" style={{ fontSize: 11 }}>+ Yangi</Link>
              </div>
              {channels.length === 0 ? (
                <p className="muted" style={{ fontSize: 12 }}>Hali kanal yo&apos;q. Obunachilar yig&apos;ing.</p>
              ) : (
                <div className="space-y-1">
                  {channels.slice(0, 6).map((channel) => (
                    <Link key={channel.id} href={`/suhbatlar/${channel.id}`} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-[var(--hover)]">
                      <Avatar emoji={channel.emoji} color={channel.avatarColor} size={32} live={channel.isLive} label={channel.title} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1 truncate font-medium" style={{ fontSize: 12.5 }}>
                          {channel.title}
                          {channel.verified ? <BadgeCheck size={11} style={{ color: "var(--accent)" }} /> : null}
                        </span>
                        <span className="muted block truncate" style={{ fontSize: 10.5 }}>{channel.preview}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="card mt-3 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 font-semibold" style={{ fontSize: 13 }}>
                <PhoneCall size={15} style={{ color: "var(--accent)" }} /> Kontaktlar
              </h2>
              <Link href="/kontaktlar" className="accent" style={{ fontSize: 11 }}>Barchasi →</Link>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {contacts.map((contact) => (
                <div key={contact.userId} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5">
                  <Avatar emoji={contact.emoji} color={contact.avatarColor} size={32} online={contact.online} label={contact.name} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium" style={{ fontSize: 12.5 }}>{contact.name}</div>
                    <div className="muted truncate" style={{ fontSize: 10.5 }}>@{contact.username}</div>
                  </div>
                  <Link href="/qongiroqlar" className="icon-btn" style={{ width: 30, height: 30 }} aria-label="Qo'ng'iroq">
                    <Video size={14} />
                  </Link>
                </div>
              ))}
            </div>
          </section>

          <div className="mt-4 flex items-center gap-2 pb-4">
            <LogoMark size={26} />
            <span className="muted" style={{ fontSize: 11 }}>
              50gram · {settings.theme === "light" ? "kunduzgi" : "tungi"} rejim · {settings.fontSize}px shrift · @{user.username}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
