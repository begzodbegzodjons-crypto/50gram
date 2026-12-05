"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, Modal, useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { api, formatCount, timeAgo } from "@/lib/client";
import type { PostDTO } from "@/lib/types";

export function ShortsClient({ initial }: { initial: PostDTO[] }) {
  const router = useRouter();
  const { toast, settings } = useApp();
  const [items, setItems] = useState<PostDTO[]>(initial);
  const [muted, setMuted] = useState(true);
  const [activeIdx, setActiveIdx] = useState(0);
  const [commentsFor, setCommentsFor] = useState<PostDTO | null>(null);
  const [commentText, setCommentText] = useState("");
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
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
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
              if (settings.autoplayVideo) v.play().catch(() => undefined);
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
      <div ref={container} className="snap-y-feed scroll-thin h-full overflow-y-auto">
        {items.map((p, i) => (
          <section key={p.id} data-idx={i} className="snap-item relative h-full w-full min-h-[560px] overflow-hidden bg-black" style={{ height: "calc(100dvh - 56px)" }}>
            <video
              ref={(el) => { refs.current[i] = el; }}
              src={p.mediaUrl}
              poster={p.thumbUrl ?? undefined}
              loop
              playsInline
              muted={muted}
              preload="metadata"
              className="absolute inset-0 h-full w-full object-cover"
              onClick={() => {
                const v = refs.current[i];
                if (!v) return;
                if (v.paused) v.play().catch(() => undefined);
                else v.pause();
              }}
            />
            <div className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,.45) 0%, transparent 22%, transparent 55%, rgba(0,0,0,.72) 100%)" }} />

            {/* yuqori panel */}
            <div className="absolute inset-x-0 top-0 flex items-center gap-3 p-4">
              <span className="chip !bg-black/40 !text-white" style={{ borderColor: "rgba(255,255,255,.16)" }}>
                <Icon name="shorts" size={12} /> Shorts
              </span>
              <span className="text-[11px] text-white/70">{i + 1} / {items.length}</span>
              <button onClick={() => setMuted((m) => !m)} className="ml-auto grid h-9 w-9 place-items-center rounded-full bg-black/40 text-white backdrop-blur">
                <Icon name={muted ? "volume" : "mute"} size={17} />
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
                { icon: "heart" as const, n: p.likesCount, on: p.liked, act: () => like(p), color: p.liked ? "#ff5d73" : "#fff" },
                { icon: "comment" as const, n: p.commentsCount, on: false, act: () => setCommentsFor(p), color: "#fff" },
                {
                  icon: "share" as const,
                  n: p.sharesCount,
                  on: false,
                  act: async () => {
                    await api("/api/interactions", { method: "POST", body: { action: "share", targetId: p.id } }).catch(() => undefined);
                    setItems((l) => l.map((x) => (x.id === p.id ? { ...x, sharesCount: x.sharesCount + 1 } : x)));
                    toast("Havola nusxalandi", "ok");
                  },
                  color: "#fff",
                },
                { icon: "bookmark" as const, n: 0, on: p.saved, act: () => toast("Saqlandi", "ok"), color: p.saved ? "#ffb020" : "#fff" },
              ].map((b, k) => (
                <button key={k} onClick={b.act} className="flex flex-col items-center gap-1">
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-black/35 backdrop-blur transition-transform active:scale-90" style={{ color: b.color }}>
                    <Icon name={b.icon} size={22} className={b.on ? "pop" : undefined} />
                  </span>
                  {b.n > 0 && <span className="text-[11px] font-bold text-white drop-shadow">{formatCount(b.n)}</span>}
                </button>
              ))}
              {p.music && (
                <span className="spinslow grid h-10 w-10 place-items-center rounded-full" style={{ background: "linear-gradient(135deg,#1b1b1b,#3a3a3a)", color: "#fff" }}>
                  <Icon name="sparkle" size={14} />
                </span>
              )}
            </div>

            {/* pastki ma'lumot */}
            <div className="absolute inset-x-0 bottom-0 p-4 pr-20">
              <p className="flex items-center gap-1.5 text-[13.5px] font-bold text-white">
                <button onClick={() => router.push(`/app/u/${p.author.username}`)} className="hover:underline">@{p.author.username}</button>
                {p.author.verified && <Icon name="verified" size={13} style={{ color: "var(--accent)" }} />}
                <span className="text-[10px] font-normal text-white/60">· {timeAgo(p.createdAt)}</span>
              </p>
              <p className="mt-1 line-clamp-2 text-[13px] text-white/90">{p.caption}</p>
              {p.music && (
                <p className="mt-2 flex items-center gap-1.5 text-[11px] text-white/70">
                  <Icon name="sparkle" size={11} /> {p.music} · {p.durationSec ?? 15}s
                </p>
              )}
              <div className="mt-2 flex items-center gap-3 text-[10px] text-white/60">
                <span className="flex items-center gap-1"><Icon name="eye" size={11} />{formatCount(p.views)}</span>
                <span className="flex items-center gap-1"><Icon name="lock" size={11} />himoyalangan</span>
                {i === activeIdx && <span className="flex items-center gap-1 text-[var(--accent)]"><span className="blink h-1.5 w-1.5 rounded-full bg-current" />ijro etilmoqda</span>}
              </div>
            </div>

            {/* progress */}
            <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/15">
              <span className="block h-full transition-all" style={{ width: i === activeIdx ? "100%" : "0%", background: "var(--accent)" }} />
            </div>
          </section>
        ))}
      </div>

      <Modal open={Boolean(commentsFor)} onClose={() => setCommentsFor(null)} title={`${commentsFor?.commentsCount ?? 0} izoh`}>
        {commentsFor && (
          <div className="space-y-4">
            <div className="scroll-thin max-h-80 space-y-3 overflow-y-auto pr-1">
              {commentsFor.comments.length === 0 && <p className="py-6 text-center text-xs" style={{ color: "var(--text-mute)" }}>Izoh yo'q — birinchi bo'ling</p>}
              {commentsFor.comments.map((c) => (
                <div key={c.id} className="flex gap-2.5">
                  <Avatar name={c.user.name} src={c.user.avatarUrl} size={30} />
                  <div className="flex-1 rounded-2xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
                    <p className="text-[12px] font-bold">{c.user.name}</p>
                    <p className="text-[12.5px]">{c.body}</p>
                    <p className="mt-0.5 text-[10px]" style={{ color: "var(--text-mute)" }}>{timeAgo(c.createdAt)}</p>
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
