import type { Metadata } from "next";
import Link from "next/link";
import {
  Bookmark,
  Cloud,
  Database,
  GitBranch,
  Keyboard,
  Lock,
  Megaphone,
  MessageSquarePlus,
  PhoneCall,
  Radio,
  Settings2,
  Sparkles,
  Users,
  Video,
  Zap,
} from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getChatSummaries, getLiveStreams } from "@/lib/data";
import { LogoMark, Wordmark } from "@/components/Logo";
import { Avatar } from "@/components/Avatar";
import { fmtCount } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Suhbatlar",
  description: "50gram messenjeridagi barcha suhbatlar, guruhlar va kanallar.",
};

export default async function ChatsHomePage() {
  const user = await requireUser();
  const [chats, streams] = await Promise.all([getChatSummaries(user.id), getLiveStreams()]);
  const unread = chats.reduce((total, chat) => total + chat.unread, 0);
  const activeLive = streams.filter((stream) => stream.status === "jonli");
  const pinned = chats.filter((chat) => chat.pinned).slice(0, 3);

  return (
    <div className="chat-bg wp-tungi relative flex h-full flex-col overflow-y-auto scroll-area">
      <div className="relative z-10 mx-auto flex w-full max-w-4xl flex-col gap-5 px-5 py-8 md:px-8 md:py-12">
        <div className="fade-in">
          <div className="flex items-center gap-3">
            <LogoMark size={46} />
            <div>
              <Wordmark size={26} className="block" />
              <span className="muted" style={{ fontSize: 11 }}>Suhbatni tanlang yoki yangisini boshlang</span>
            </div>
          </div>
          <h1 className="mt-6 font-display font-extrabold leading-tight" style={{ fontSize: "clamp(26px, 3.4vw, 38px)" }}>
            Salom, {user.name.split(" ")[0]}! 👋
          </h1>
          <p className="muted mt-2 max-w-2xl" style={{ fontSize: 13.5, lineHeight: 1.7 }}>
            Chapdagi ro&apos;yxatdan suhbatni tanlang. {unread > 0 ? `Sizda ${unread} ta o'qilmagan xabar bor.` : "Barcha xabarlar o'qilgan."}{" "}
            Yangi guruh va kanal ochish, jonli efir boshlash yoki video qo&apos;ng&apos;iroq qilish uchun quyidagi amallardan foydalaning.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {[
            { href: "/yangi/guruh", icon: Users, title: "Guruh ochish", text: "Do'stlarni yig'ing" },
            { href: "/yangi/kanal", icon: Megaphone, title: "Kanal ochish", text: "Obunachilarga post" },
            { href: "/jonli", icon: Radio, title: "Jonli efir", text: "Real vaqtda efir" },
            { href: "/qongiroqlar", icon: Video, title: "Qo'ng'iroq", text: "Video va ovozli" },
          ].map((action) => {
            const Icon = action.icon;
            return (
              <Link key={action.href} href={action.href} className="card group flex flex-col gap-2 p-3.5 transition-transform hover:-translate-y-0.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                  <Icon size={17} />
                </span>
                <span className="font-semibold" style={{ fontSize: 13 }}>{action.title}</span>
                <span className="muted" style={{ fontSize: 11 }}>{action.text}</span>
              </Link>
            );
          })}
        </div>

        {activeLive.length > 0 ? (
          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b line px-4 py-2.5">
              <span className="flex items-center gap-2 font-semibold" style={{ fontSize: 13 }}>
                <Radio size={15} style={{ color: "#ff6b76" }} /> Hozir jonli efirda
              </span>
              <Link href="/jonli" className="accent" style={{ fontSize: 11.5 }}>Barchasi →</Link>
            </div>
            <div className="grid gap-2 p-2.5 sm:grid-cols-2">
              {activeLive.slice(0, 2).map((stream) => (
                <Link key={stream.id} href={`/jonli/${stream.slug}`} className="flex items-center gap-3 rounded-xl p-2.5 transition-colors hover:bg-[var(--hover)]">
                  <span className="relative">
                    <Avatar emoji={stream.hostEmoji} color={stream.hostColor ?? "#3b9bff"} size={40} live label={stream.hostName} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold" style={{ fontSize: 12.5 }}>{stream.title}</span>
                    <span className="muted block truncate" style={{ fontSize: 11 }}>
                      {stream.hostName} · {stream.viewers} tomoshabin
                    </span>
                  </span>
                  <span className="pill pill-live">Jonli</span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        {pinned.length > 0 ? (
          <section>
            <div className="mb-2 flex items-center gap-1.5">
              <span className="muted" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.1em" }}>Qadalgan suhbatlar</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {pinned.map((chat) => (
                <Link key={chat.id} href={`/suhbatlar/${chat.id}`} className="card flex items-center gap-2.5 p-2.5 transition-colors hover:bg-[var(--hover)]">
                  <Avatar emoji={chat.emoji} color={chat.avatarColor} size={38} online={chat.peerOnline} live={chat.isLive} label={chat.title} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold" style={{ fontSize: 12.5 }}>{chat.title}</span>
                    <span className="muted block truncate" style={{ fontSize: 11 }}>{chat.preview}</span>
                  </span>
                  {chat.unread > 0 ? <span className="badge">{chat.unread}</span> : null}
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        <section className="grid gap-2.5 md:grid-cols-3">
          {[
            { icon: Zap, title: "Tezkor", text: "Server komponentlar va indekslangan so'rovlar bilan bir zumda ochiladi." },
            { icon: Lock, title: "Xavfsiz", text: "Har bir sessiya imzolangan cookie va scrypt parol xeshi bilan himoyalangan." },
            { icon: Settings2, title: "Moslashuvchan", text: "Mavzu, rang, shrift, fon va bildirishnomalar — barchasi sizga mos." },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="soft-card p-3.5">
                <span className="mb-2 grid h-8 w-8 place-items-center rounded-lg" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                  <Icon size={15} />
                </span>
                <div className="font-semibold" style={{ fontSize: 12.5 }}>{item.title}</div>
                <p className="muted mt-1" style={{ fontSize: 11.5, lineHeight: 1.6 }}>{item.text}</p>
              </div>
            );
          })}
        </section>

        <section className="card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold" style={{ fontSize: 13 }}>50gram statistikasi</div>
              <div className="muted" style={{ fontSize: 11.5 }}>Sizning hisobingiz bo&apos;yicha jonli ko&apos;rsatkichlar</div>
            </div>
            <span className="pill pill-accent"><Sparkles size={11} /> v1.0 barqaror</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: "Suhbatlar", value: chats.length, icon: MessageSquarePlus },
              { label: "O'qilmagan", value: unread, icon: Bookmark },
              { label: "Qo'ng'iroqlar", value: 4, icon: PhoneCall },
              { label: "Jonli efir", value: fmtCount(streams.length), icon: Radio },
            ].map((stat) => (
              <div key={stat.label} className="rounded-xl px-3 py-2.5" style={{ background: "var(--panel-2)", border: "1px solid var(--border)" }}>
                <stat.icon size={14} style={{ color: "var(--accent)" }} />
                <div className="mt-1.5 font-display font-bold" style={{ fontSize: 19 }}>{stat.value}</div>
                <div className="muted" style={{ fontSize: 10.5 }}>{stat.label}</div>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-3 pb-6">
          <span className="pill"><GitBranch size={11} /> GitHub</span>
          <span className="pill"><Database size={11} /> TiDB Cloud</span>
          <span className="pill"><Cloud size={11} /> Cloudflare</span>
          <span className="pill"><Keyboard size={11} /> Ctrl + K — qidiruv</span>
        </div>
      </div>
    </div>
  );
}
