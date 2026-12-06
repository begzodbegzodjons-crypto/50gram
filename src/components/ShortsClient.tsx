"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, Modal, useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { api, formatCount, timeAgo } from "@/lib/client";
import type { PostDTO } from "@/lib/types";

async function uploadMedia(f: File): Promise<string> {
  // 1) presign (to'g'ridan-to'g'ri R2) — imkon qadar; xatolik bo'lsa zaxira yo'l
  try {
    const pres = await api<{ key: string; url: string; publicUrl: string }>(
      `/api/media?presign=1&ct=${encodeURIComponent(f.type || "video/mp4")}&name=${encodeURIComponent(f.name || "short.mp4")}`,
    );
    const up = await fetch(pres.url, { method: "PUT", headers: { "Content-Type": f.type || "video/mp4" }, body: f });
    if (up.ok) return pres.publicUrl;
  } catch {
    // presign mavjud emas — zaxira yo'lga o'tish
  }
  // 2) zaxira: Worker orqali yuklash
  const fd = new FormData();
  fd.append("file", f);
  const r2 = await (await fetch("/api/media", { method: "POST", body: fd })).json() as { url: string };
  return r2.url;
}

export function ShortsClient({ initial }: { initial: PostDTO[] }) {
  const router = useRouter();
  const { toast, settings } = useApp();
  const [items, setItems] = useState<PostDTO[]>(initial);
  const [muted, setMuted] = useState(true);
  const [activeIdx, setActiveIdx] = useState(0);
  const [commentsFor, setCommentsFor] = useState<PostDTO | null>(null);
  const [commentText, setCommentText] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [cap, setCap] = useState("");
  const [music, setMusic] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const refs = useRef<(HTMLVideoElement | null)[]>([]);
  const container = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api<{ posts: PostDTO[] }>("/api/feed?kind=short&limit=30");
      setItems(res.posts);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!initial.length) load();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 30000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          const idx = Number((e.target as HTMLElement).dataset.idx);
          if (e.isIntersecting && e.intersectionRatio > 0.6) {
            setActiveIdx(idx);
            const v = refs.current[idx];
            if (v) {
              v.muted = muted;
              if (settings.autoplayVideo && !settings.dataSaver) v.play().catch(() => undefined);
            }
            /* TASK 7 — faqat bitta video oldindan yuklanadi */
            const nxt = refs.current[idx + 1];
            if (nxt && !settings.dataSaver) {
              nxt.preload = "auto";
              nxt.load();
            }
            const far = refs.current[idx + 2];
            if (far && far.preload === "auto") {
              far.preload = "metadata";
              far.load();
            }
          } else {
            refs.current[idx]?.pause();
          }
        });
      },
      { root: el, threshold: [0, 0.6, 0.9] },
    );
    el.querySelectorAll("[data-idx]").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [items, muted, settings.autoplayVideo]);

  async function like(p: PostDTO) {
    setItems((l) => l.map((x) => (x.id === p.id ? { ...x, liked: !x.liked, likesCount: x.likesCount + (x.liked ? -1 : 1) } : x)));
    await api("/api/interactions", { method: "POST", body: { action: "like", targetId: p.id } }).catch(() => undefined);
  }

  async function follow(p: PostDTO) {
    try {
      const res = await api<{ following: boolean }>("/api/interactions", {
        method: "POST",
        body: { action: p.author.isFollowing ? "unfollow" : "follow", targetId: p.author.id },
      });
      setItems((l) => l.map((x) => (x.author.id === p.author.id ? { ...x, author: { ...x.author, isFollowing: res.following } } : x)));
      toast(res.following ? `${p.author.name} kuzatilmoqda` : "Kuzatuv bekor qilindi", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Amal bajarilmadi", "err");
    }
  }

  async function addComment() {
    if (!commentsFor || !commentText.trim()) return;
    try {
      const res = await api<{ comment: PostDTO["comments"][number] }>("/api/interactions", {
        method: "POST",
        body: { action: "comment", targetId: commentsFor.id, body: commentText },
      });
      setCommentsFor((c) => (c ? { ...c, comments: [...c.comments, res.comment], commentsCount: c.commentsCount + 1 } : c));
      setItems((l) => l.map((x) => (x.id === commentsFor.id ? { ...x, comments: [...x.comments, res.comment], commentsCount: x.commentsCount + 1 } : x)));
      setCommentText("");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Izoh qo'yilmadi", "err");
    }
  }

  return (
    <div className="relative h-full">
      {items.length === 0 && (
        <div className="grid h-full place-items-center px-6">
          <div className="card max-w-sm p-8 text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-lg bg-brand-soft text-brand">
              <Icon name="shorts" size={26} />
            </span>
            <p className="mt-3 font-display text-lg font-medium">Hozircha short video yo'q</p>
            <p className="mt-1 text-xs" style={{ color: "var(--text-dim)" }}>
              Birinchi short videoni siz joylang — barcha foydalanuvchilar lentasida va Shorts bo'limida ko'rinadi.
            </p>
            <button onClick={() => setCreateOpen(true)} className="btn btn-primary mt-4 w-full !py-2.5">
              <Icon name="plus" size={16} /> Short video joylash
            </button>
          </div>
        </div>
      )}

      <div ref={container} className="snap-y-feed scroll-thin h-full overflow-y-auto">
        {items.map((p, i) => (
          <section key={p.id} data-idx={i} className="snap-item relative w-full overflow-hidden bg-black" style={{ height: "100%", minHeight: "min(560px, 100%)" }}>
            <video
              ref={(el) => { refs.current[i] = el; }}
              src={p.mediaUrl}
              poster={p.thumbUrl ?? undefined}
              loop
              playsInline
              muted={muted}
              preload={settings.dataSaver ? "none" : "metadata"}
              className="absolute inset-0 h-full w-full object-cover"
              onClick={() => {
                const v = refs.current[i];
                if (!v) return;
                if (v.paused) v.play().catch(() => undefined);
                else v.pause();
              }}
            />
            {settings.dataSaver && (
              <button
                onClick={() => refs.current[i]?.play().catch(() => undefined)}
                className="absolute inset-0 z-10 grid place-items-center bg-black/40"
                aria-label="Ijro etish"
              >
                <span className="grid h-16 w-16 place-items-center rounded-full text-white" style={{ background: "var(--brand)" }}>
                  <Icon name="play" size={26} />
                </span>
              </button>
            )}
            <div className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,.45) 0%, transparent 22%, transparent 55%, rgba(0,0,0,.72) 100%)" }} />

            {/* yuqori panel — safe-area bilan */}
            <div className="absolute inset-x-0 top-0 flex items-center gap-3 p-4" style={{ paddingLeft: "calc(16px + env(safe-area-inset-left))", paddingRight: "calc(16px + env(safe-area-inset-right))", paddingTop: "calc(16px + env(safe-area-inset-top))" }}>
              <span className="chip !bg-black/40 !text-white" style={{ borderColor: "rgba(255,255,255,.16)" }}>
                <Icon name="shorts" size={12} /> Shorts
              </span>
              <span className="text-xs text-white/70">{i + 1} / {items.length}</span>
              <button
                onClick={() => setCreateOpen(true)}
                className="ml-auto grid h-11 w-11 place-items-center rounded-full text-white backdrop-blur"
                style={{ background: "var(--on-media-scrim)" }}
                title="Short video joylash"
                aria-label="Short video joylash"
              >
                <Icon name="plus" size={20} />
              </button>
              <button onClick={() => setMuted((m) => !m)} className="grid h-11 w-11 place-items-center rounded-full bg-black/40 backdrop-blur" style={{ color: "var(--on-media)" }} aria-label={muted ? "Ovozni yoqish" : "Ovozni o'chirish"}>
                <Icon name={muted ? "volume" : "mute"} size={18} />
              </button>
            </div>

            {/* o'ng ustun */}
            <div className="absolute bottom-24 right-3 flex flex-col items-center gap-4">
              <div className="relative">
                <Avatar name={p.author.name} src={p.author.avatarUrl} size={46} ring="accent" onClick={() => router.push(`/app/u/${p.author.username}`)} />
                {!p.author.isFollowing && (
                  <button onClick={() => follow(p)} className="absolute -bottom-2 left-1/2 grid h-5 w-5 -translate-x-1/2 place-items-center rounded-full text-white" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
                    <Icon name="plus" size={12} />
                  </button>
                )}
              </div>
              {[
                { icon: "heart" as const, n: p.likesCount, on: p.liked, act: () => like(p), color: p.liked ? "var(--danger)" : "var(--on-media)" },
                { icon: "comment" as const, n: p.commentsCount, on: false, act: () => setCommentsFor(p), color: "var(--on-media)" },
                {
                  icon: "share" as const,
                  n: p.sharesCount,
                  on: false,
                  act: async () => {
                    await api("/api/interactions", { method: "POST", body: { action: "share", targetId: p.id } }).catch(() => undefined);
                    setItems((l) => l.map((x) => (x.id === p.id ? { ...x, sharesCount: x.sharesCount + 1 } : x)));
                    toast("Havola nusxalandi", "ok");
                  },
                  color: "var(--on-media)",
                },
                { icon: "bookmark" as const, n: 0, on: p.saved, act: () => toast("Saqlandi", "ok"), color: p.saved ? "var(--warning)" : "var(--on-media)" },
              ].map((b, k) => (
                <button key={k} onClick={b.act} className="flex flex-col items-center gap-1">
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-black/35 backdrop-blur transition-transform active:scale-90" style={{ color: b.color }} aria-hidden="true">
                    <Icon name={b.icon} size={22} className={b.on ? "pop" : undefined} />
                  </span>
                  {b.n > 0 && <span className="text-xs font-medium drop-shadow" style={{ color: "var(--on-media)" }}>{formatCount(b.n)}</span>}
                </button>
              ))}
              {p.music && (
                <span className="spinslow grid h-11 w-11 place-items-center rounded-full" style={{ background: "var(--on-media-scrim)", color: "var(--on-media)" }}>
                  <Icon name="sparkle" size={14} />
                </span>
              )}
            </div>

            {/* pastki ma'lumot — caption max-width 70%, safe-area */}
            <div className="absolute inset-x-0 bottom-0 p-4 pr-20" style={{ paddingLeft: "calc(16px + env(safe-area-inset-left))", paddingBottom: "calc(16px + env(safe-area-inset-bottom))", paddingRight: "calc(80px + env(safe-area-inset-right))" }}>
              <p className="flex items-center gap-1.5 text-sm font-medium" style={{ color: "var(--on-media)" }}>
                <button onClick={() => router.push(`/app/u/${p.author.username}`)} className="hover:underline">@{p.author.username}</button>
                {p.author.verified && <Icon name="verified" size={13} style={{ color: "var(--accent)" }} />}
                <span className="text-xs font-normal" style={{ color: "var(--on-media-dim)" }}>· {timeAgo(p.createdAt)}</span>
              </p>
              <p className="mt-1 line-clamp-2 t-label" style={{ color: "var(--on-media)", maxWidth: "70%" }}>{p.caption}</p>
              {p.music && (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-white/70">
                  <Icon name="sparkle" size={11} /> {p.music} · {p.durationSec ?? 15}s
                </p>
              )}
              <div className="mt-2 flex items-center gap-3 text-xs" style={{ color: "var(--on-media-dim)" }}>
                <span className="flex items-center gap-1"><Icon name="eye" size={11} />{formatCount(p.views)}</span>
                <span className="flex items-center gap-1"><Icon name="lock" size={11} />himoyalangan</span>
                {i === activeIdx && <span className="flex items-center gap-1 text-accent"><span className="blink h-1.5 w-1.5 rounded-full bg-current" />ijro etilmoqda</span>}
              </div>
            </div>

            {/* progress */}
            <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
              <span className="block h-full transition-all" style={{ width: i === activeIdx ? "100%" : "0%", background: "var(--accent)" }} />
            </div>
          </section>
        ))}
      </div>

      {/* TASK 7 — yaratish FAB */}
      <button
        onClick={() => setCreateOpen(true)}
        className="absolute bottom-20 right-4 z-20 grid h-14 w-14 place-items-center rounded-full text-white shadow-[var(--shadow-md)]"
        style={{ background: "var(--brand)" }}
        aria-label="Short video joylash"
      >
        <Icon name="plus" size={22} />
      </button>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Short video joylash">
        <div className="space-y-3">
          <label className="btn w-full !py-2.5 text-xs">
            <Icon name="video" size={15} /> Video tanlash (telefoningizdan)
            <input
              type="file"
              accept="video/*"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (!f.type.startsWith("video")) return toast("Faqat video fayl yuklang", "err");
                setBusy(true);
                try {
                  setVideoUrl(await uploadMedia(f));
                  toast("Video yuklandi", "ok");
                } catch (err) {
                  toast(err instanceof Error ? err.message : "Yuklanmadi", "err");
                } finally {
                  setBusy(false);
                }
              }}
            />
          </label>
          {videoUrl && <video src={videoUrl} controls playsInline className="max-h-56 w-full rounded-xl" style={{ background: "var(--overlay-bg)" }} />}
          <input className="input !py-2 text-sm" placeholder="Havola (https://….mp4) — ixtiyoriy" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} />
          <textarea className="input min-h-16 resize-none !py-2 text-sm" placeholder="Tavsif / hashtaglar (#trend)" value={cap} onChange={(e) => setCap(e.target.value)} />
          <input className="input !py-2 text-sm" placeholder="Musiqa nomi (ixtiyoriy)" value={music} onChange={(e) => setMusic(e.target.value)} />
          <div className="flex justify-end gap-2">
            <button onClick={() => setCreateOpen(false)} className="btn !py-2 text-xs">Bekor qilish</button>
            <button
              onClick={async () => {
                if (!videoUrl.trim()) return toast("Video tanlang", "err");
                setBusy(true);
                try {
                  await api("/api/feed", { method: "POST", body: { kind: "short", caption: cap, music: music || undefined, mediaUrl: videoUrl, mediaType: "video" } });
                  toast("Short joylandi — barcha foydalanuvchilarga ko'rinadi", "ok");
                  setCreateOpen(false);
                  setCap(""); setMusic(""); setVideoUrl("");
                  await load();
                } catch (e) {
                  toast(e instanceof Error ? e.message : "Joylanmadi", "err");
                } finally {
                  setBusy(false);
                }
              }}
              disabled={busy || !videoUrl.trim()}
              className="btn btn-primary !py-2 text-xs"
            >
              <Icon name="send" size={15} /> Joylash
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(commentsFor)} onClose={() => setCommentsFor(null)} title={`${commentsFor?.commentsCount ?? 0} izoh`}>
        {commentsFor && (
          <div className="space-y-4">
            <div className="scroll-thin max-h-80 space-y-3 overflow-y-auto pr-1">
              {commentsFor.comments.length === 0 && <p className="py-6 text-center text-xs" style={{ color: "var(--text-mute)" }}>Izoh yo'q — birinchi bo'ling</p>}
              {commentsFor.comments.map((c) => (
                <div key={c.id} className="flex gap-2.5">
                  <Avatar name={c.user.name} src={c.user.avatarUrl} size={30} />
                  <div className="flex-1 rounded-2xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
                    <p className="text-xs font-medium">{c.user.name}</p>
                    <p className="text-xs">{c.body}</p>
                    <p className="mt-0.5 text-xs" style={{ color: "var(--text-mute)" }}>{timeAgo(c.createdAt)}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input className="input flex-1" value={commentText} onChange={(e) => setCommentText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addComment()} placeholder="Izoh yozing…" />
              <button onClick={addComment} disabled={!commentText.trim()} className="btn btn-primary !px-3">
                <Icon name="send" size={16} />
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
