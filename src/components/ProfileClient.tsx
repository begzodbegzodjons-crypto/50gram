"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Avatar, Modal, useApp } from "@/components/providers";
import { Icon, type IconName } from "@/components/icons";
import { IconButton } from "@/components/ui/IconButton";
import { Menu } from "@/components/ui/Menu";
import { QrModal } from "@/components/ui/QrModal";
import { api, formatCount, timeAgo } from "@/lib/client";
import type { PostDTO, UserLite } from "@/lib/types";

type ProfileUser = UserLite & { followers: number; following: number; postsCount: number; createdAt?: string };

export function ProfileClient({
  profile,
  posts,
  shorts,
}: {
  profile: ProfileUser;
  posts: PostDTO[];
  shorts: PostDTO[];
}) {
  const router = useRouter();
  const { user, toast } = useApp();
  const [tab, setTab] = useState<"posts" | "shorts" | "about">("posts");
  const [following, setFollowing] = useState(Boolean(profile.isFollowing));
  const [followers, setFollowers] = useState(profile.followers);
  const [open, setOpen] = useState<PostDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const isMe = user?.id === profile.id;

  function shareProfile() {
    const link = `https://50gram.uz/u/${profile.username}`;
    const text = `Men 50gram'daman. Shu yerda yozing: ${link}`;
    if (navigator.share) {
      navigator.share({ title: profile.name, text, url: link }).catch(() => undefined);
    } else {
      navigator.clipboard?.writeText(text).then(() => toast("Havola nusxalandi", "ok"), () => undefined);
    }
  }

  async function toggleFollow() {
    setBusy(true);
    try {
      const res = await api<{ following: boolean }>("/api/interactions", {
        method: "POST",
        body: { action: following ? "unfollow" : "follow", targetId: profile.id },
      });
      setFollowing(res.following);
      setFollowers((f) => f + (res.following ? 1 : -1));
      toast(res.following ? `${profile.name} kuzatilmoqda` : "Kuzatuv bekor qilindi", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Amal bajarilmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  async function startChat() {
    try {
      const res = await api<{ id: string }>("/api/chats", { method: "POST", body: { type: "direct", peerId: profile.id } });
      router.push(`/app/chats?c=${res.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Chat ochilmadi", "err");
    }
  }

  const list = tab === "shorts" ? shorts : posts;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 lg:px-6">
      {/* TASK 8 — sahifa header: Profil + gear + ⋯ */}
      <header className="mb-3 flex min-h-14 items-center gap-1">
        <button onClick={() => router.back()} className="grid h-11 w-11 place-items-center rounded-full text-text-2 hover:bg-bg-subtle md:hidden" aria-label="Orqaga">
          <Icon name="arrowLeft" size={22} />
        </button>
        <h1 className="min-w-0 flex-1 truncate t-title">Profil</h1>
        {isMe && (
          <>
            <IconButton icon="settings" label="Sozlamalar" onClick={() => router.push("/app/settings")} />
            <Menu
              label="Profil amallari"
              items={[
                { icon: "share" as IconName, label: "Havolani ulashish", onClick: shareProfile },
                { icon: "sparkle" as IconName, label: "QR kod ko'rsatish", onClick: () => setQrOpen(true) },
              ]}
            >
              {(open) => <IconButton icon="more" label="Yana" onClick={open} />}
            </Menu>
          </>
        )}
      </header>
      <QrModal open={qrOpen} onClose={() => setQrOpen(false)} data={`https://50gram.uz/u/${profile.username}`} label={`@${profile.username}`} />
      <div className="card overflow-hidden">
        <div className="relative h-44 sm:h-56" style={{ background: profile.coverUrl ? undefined : "linear-gradient(120deg, color-mix(in srgb,var(--accent) 40%, var(--overlay-bg-2)), var(--overlay-bg-2))" }}>
          {profile.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.coverUrl} alt="" className="h-full w-full object-cover" />
          )}
          <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, transparent 30%, color-mix(in srgb,var(--surface) 96%, transparent))" }} />
          <button onClick={() => router.back()} className="btn absolute left-3 top-3 !bg-black/40 !text-white backdrop-blur">
            <Icon name="arrowLeft" size={16} />
          </button>
        </div>

        <div className="px-5 pb-5">
          <div className="-mt-12 flex flex-wrap items-end gap-4">
            <Avatar name={profile.name} src={profile.avatarUrl} size={96} ring="accent" verified={profile.verified} status={profile.status} />
            <div className="min-w-0 flex-1">
              <h1 className="flex flex-wrap items-center gap-2 t-title">
                {profile.name}
                {profile.premium && (
                  <span className="chip !text-xs" style={{ color: "var(--warning)", borderColor: "rgba(255,176,32,.35)" }}>
                    <Icon name="sparkle" size={11} /> PREMIUM
                  </span>
                )}
              </h1>
              <p className="t-label text-text-2">
                @{profile.username}
                {profile.city ? ` · ${profile.city}` : ""}
              </p>
              {profile.bio && <p className="mt-1 line-clamp-2 t-label text-text-2">{profile.bio}</p>}
            </div>
            <div className="flex gap-2">
              {isMe ? (
                <Link href="/app/settings/hisob" className="btn">
                  <Icon name="edit" size={15} /> Profilni tahrirlash
                </Link>
              ) : (
                <>
                  <button onClick={toggleFollow} disabled={busy} className="btn" style={following ? {} : { background: "var(--accent)", color: "var(--accent-ink)", borderColor: "transparent" }}>
                    <Icon name={following ? "check" : "plus"} size={15} /> {following ? "Kuzatilmoqda" : "Kuzatish"}
                  </button>
                  <button onClick={startChat} className="btn btn-primary">
                    <Icon name="send" size={15} /> Xabar
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        const res = await api<{ blocked: boolean }>("/api/blocks", {
                          method: blocked ? "DELETE" : "POST",
                          body: { userId: profile.id },
                        });
                        setBlocked(res.blocked);
                        toast(res.blocked ? `${profile.name} bloklandi` : "Blok bekor qilindi", "ok");
                      } catch (e) {
                        toast(e instanceof Error ? e.message : "Bajarilmadi", "err");
                      }
                    }}
                    className="btn"
                    title={blocked ? "Blokni bekor qilish" : "Bloklash"}
                    style={blocked ? { borderColor: "color-mix(in srgb,var(--danger) 45%, transparent)", color: "var(--danger)" } : undefined}
                  >
                    <Icon name="lock" size={15} /> {blocked ? "Blokda" : "Bloklash"}
                  </button>
                </>
              )}
            </div>
          </div>

          {profile.bio && <p className="mt-4 max-w-2xl text-sm leading-relaxed">{profile.bio}</p>}

          {isMe && (
            <nav className="mt-4 overflow-hidden rounded-md border border-border" aria-label="Profil bo'limlari">
              {[
                { icon: "phone" as IconName, label: "Qo'ng'iroqlar", href: "/app/chats/calls" },
                { icon: "people" as IconName, label: "Odamlar", href: "/app/people" },
                { icon: "phone" as IconName, label: "Kontaktlar", href: "/app/contacts" },
                { icon: "video" as IconName, label: user?.owner ? "MediaGrid" : "Qo'ng'iroq konsoli", href: user?.owner ? "/app/console/media" : "/app/media" },
                { icon: "mesh" as IconName, label: user?.owner ? "To'r paneli" : "Tizim holati", href: user?.owner ? "/app/console/mesh" : "/app/mesh" },
                { icon: "shield" as IconName, label: "Qurilmalar va sessiyalar", href: "/app/settings/hisob" },
              ].map((r, i) => (
                <Link
                  key={r.label}
                  href={r.href}
                  className={`flex min-h-11 items-center gap-3 px-4 transition-colors hover:bg-bg-subtle ${i > 0 ? "border-t border-border" : ""}`}
                  style={{ transitionDuration: "var(--fast)" }}
                >
                  <Icon name={r.icon} size={18} className="shrink-0 text-text-2" />
                  <span className="min-w-0 flex-1 t-label">{r.label}</span>
                  <Icon name="chevron" size={14} className="shrink-0 text-text-3" />
                </Link>
              ))}
            </nav>
          )}

          <div className="mt-4 flex flex-wrap gap-6">
            {[
              [formatCount(posts.length + shorts.length), "post"],
              [formatCount(followers), "kuzatuvchi"],
              [formatCount(profile.following), "kuzatilgan"],
            ].map(([v, k]) => (
              <div key={k}>
                <p className="font-display text-lg font-medium tabular-nums">{v}</p>
                <p className="text-xs uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>{k}</p>
              </div>
            ))}
            <div className="ml-auto flex items-center gap-1.5 self-center text-xs" style={{ color: "var(--text-mute)" }}>
              <Icon name="clock" size={12} /> {profile.createdAt ? `${timeAgo(profile.createdAt)}dan beri` : "50gram'da"}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5 flex gap-1 border-b" style={{ borderColor: "var(--border)" }}>
        {([["posts", "Postlar", "image"], ["shorts", "Shorts", "shorts"], ["about", "Haqida", "users"]] as const).map(([k, label, icon]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className="flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors"
            style={{ borderColor: tab === k ? "var(--accent)" : "transparent", color: tab === k ? "var(--accent)" : "var(--text-dim)" }}
          >
            <Icon name={icon} size={15} /> {label}
          </button>
        ))}
      </div>

      {tab === "about" ? (
        <div className="card mt-4 grid gap-4 p-5 sm:grid-cols-2">
          {[
            ["Login", `@${profile.username}`],
            ["Ism", profile.name],
            ["Shahar", profile.city ?? "—"],
            ["Holat", profile.status === "online" ? "onlayn" : profile.status === "away" ? "band" : "oflayn"],
            ["Kuzatuvchilar", String(followers)],
            ["Kuzatilganlar", String(profile.following)],
            ["Postlar", String(posts.length + shorts.length)],
            ["Tekshirilgan", profile.verified ? "ha" : "yo'q"],
          ].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between rounded-xl px-3 py-2.5" style={{ background: "var(--surface-2)" }}>
              <span className="text-xs" style={{ color: "var(--text-dim)" }}>{k}</span>
              <span className="text-sm font-medium">{v}</span>
            </div>
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className="card mt-4 p-12 text-center">
          <p className="text-sm font-medium">Hozircha {tab === "shorts" ? "shorts" : "post"} yo'q</p>
          <p className="mt-1 text-xs" style={{ color: "var(--text-dim)" }}>
            {isMe ? "Feed bo'limidan birinchi postingizni joylang." : "Bu foydalanuvchi hali joylamagan."}
          </p>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {list.map((p, i) => (
            <button
              key={p.id}
              onClick={() => setOpen(p)}
              className="group relative aspect-[4/5] overflow-hidden rounded-2xl"
              style={{ background: "var(--surface-2)", animation: `rise .4s ${Math.min(i, 9) * 0.04}s both` }}
            >
              {p.mediaType === "video" ? (
                <video src={p.mediaUrl} poster={p.thumbUrl ?? undefined} muted playsInline preload="metadata" className="h-full w-full object-cover" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.mediaUrl} alt={p.caption ?? ""} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" loading="lazy" />
              )}
              <span className="absolute inset-0 opacity-0 transition-opacity group-hover:opacity-100" style={{ background: "linear-gradient(180deg, transparent 45%, rgba(0,0,0,.75))" }} />
              <span className="absolute inset-x-2 bottom-2 flex items-center gap-3 text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                <span className="flex items-center gap-1"><Icon name="heart" size={12} />{formatCount(p.likesCount)}</span>
                <span className="flex items-center gap-1"><Icon name="comment" size={12} />{formatCount(p.commentsCount)}</span>
                <span className="ml-auto flex items-center gap-1"><Icon name="eye" size={12} />{formatCount(p.views)}</span>
              </span>
              {p.kind === "short" && (
                <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-black/45 text-white">
                  <Icon name="play" size={11} />
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      <Modal open={Boolean(open)} onClose={() => setOpen(null)} wide>
        {open && (
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_240px]">
            <div className="overflow-hidden rounded-2xl" style={{ background: "var(--overlay-bg)" }}>
              {open.mediaType === "video" ? (
                <video src={open.mediaUrl} controls autoPlay muted className="w-full object-contain" style={{ maxHeight: "60vh" }} />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={open.mediaUrl} alt="" className="w-full object-contain" style={{ maxHeight: "60vh" }} />
              )}
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-2.5 border-b pb-3" style={{ borderColor: "var(--border)" }}>
                <Avatar name={open.author.name} src={open.author.avatarUrl} size={36} verified={open.author.verified} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{open.author.name}</p>
                  <p className="truncate text-xs" style={{ color: "var(--text-mute)" }}>{timeAgo(open.createdAt)}{open.location ? ` · ${open.location}` : ""}</p>
                </div>
              </div>
              {open.caption && <p className="mt-3 text-sm leading-relaxed">{open.caption}</p>}
              <div className="scroll-thin mt-3 max-h-48 flex-1 space-y-2.5 overflow-y-auto pr-1">
                {open.comments.length === 0 && <p className="text-xs" style={{ color: "var(--text-mute)" }}>Izoh yo'q</p>}
                {open.comments.map((c) => (
                  <div key={c.id} className="flex gap-2">
                    <Avatar name={c.user.name} src={c.user.avatarUrl} size={26} />
                    <div className="min-w-0">
                      <p className="text-xs font-medium">{c.user.name}</p>
                      <p className="text-xs">{c.body}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-3 border-t pt-3 text-xs" style={{ borderColor: "var(--border)" }}>
                <button
                  onClick={async () => {
                    await api("/api/interactions", { method: "POST", body: { action: "like", targetId: open.id } }).catch(() => undefined);
                    setOpen((o) => (o ? { ...o, liked: !o.liked, likesCount: o.likesCount + (o.liked ? -1 : 1) } : o));
                  }}
                  className="flex items-center gap-1.5 font-medium"
                  style={{ color: open.liked ? "var(--danger)" : "var(--text-dim)" }}
                >
                  <Icon name="heart" size={17} /> {formatCount(open.likesCount)}
                </button>
                <span className="flex items-center gap-1.5" style={{ color: "var(--text-dim)" }}>
                  <Icon name="comment" size={16} /> {formatCount(open.commentsCount)}
                </span>
                <span className="ml-auto flex items-center gap-1 text-xs" style={{ color: "var(--text-mute)" }}>
                  <Icon name="lock" size={11} /> himoyalangan
                </span>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
