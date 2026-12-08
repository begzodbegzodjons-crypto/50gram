"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, Modal, useApp } from "@/components/providers";
import { api, formatCount, timeAgo } from "@/lib/client";
import { perfMarkOnce } from "@/lib/perfmarks";
import { Play, Heart, MessageCircle, Share2, Music2, Plus } from "lucide-react";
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

/* YANGI DIZAYN — Reels tab (maket: 9:16 kartochkalar grid + yurak portlashi) */
export function ShortsClient({ initial }: { initial: PostDTO[] }) {
  const router = useRouter();
  const { toast, settings } = useApp();
  const [items, setItems] = useState<PostDTO[]>(initial);
  const [muted, setMuted] = useState(true);
  const [commentsFor, setCommentsFor] = useState<PostDTO | null>(null);
  const [commentText, setCommentText] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [cap, setCap] = useState("");
  const [music, setMusic] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [burst, setBurst] = useState<string | null>(null);
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const refs = useRef<(HTMLVideoElement | null)[]>([]);
  const container = useRef<HTMLDivElement | null>(null);
  const sentinel = useRef<HTMLDivElement | null>(null);

  // TASK 5/6 (perf): ko'rinayotgan kartadagi faqat current/prev/next video
  // mount qilinadi; sahifa 10 tadan cursor bilan yuklanadi, 80% scroll'da keyingi
  // sahifa; setInterval YO'Q (refresh — boshlang'ich + visibility regain).
  const [visibleIdx, setVisibleIdx] = useState(0);
  const cursorRef = useRef<string | null>(null);
  const loadingMoreRef = useRef(false);
  const hasMoreRef = useRef(true);

  const fetchPage = useCallback(async (before?: string | null) => {
    const url = before ? `/api/feed?kind=short&limit=10&before=${encodeURIComponent(before)}` : "/api/feed?kind=short&limit=10";
    try {
      const res = await api<{ posts: PostDTO[]; nextCursor: string | null }>(url);
      const page = res.posts ?? [];
      cursorRef.current = res.nextCursor ?? null;
      hasMoreRef.current = Boolean(res.nextCursor);
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return before ? [...prev, ...page.filter((p) => !seen.has(p.id))] : page;
      });
    } catch {
      /* ignore */
    }
  }, []);

  const loadMore = useCallback(() => {
    if (loadingMoreRef.current || !hasMoreRef.current) return;
    loadingMoreRef.current = true;
    void fetchPage(cursorRef.current).finally(() => { loadingMoreRef.current = false; });
  }, [fetchPage]);

  useEffect(() => {
    if (!initial.length) void fetchPage(null);
    const onVis = () => { if (document.visibilityState === "visible" && !items.length) void fetchPage(null); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchPage]);

  /* grid ichida ko'rinayotgan video avto-ijro + visibleIdx kuzatuvi */
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          const idx = Number((e.target as HTMLElement).dataset.idx);
          const v = refs.current[idx];
          if (e.isIntersecting && e.intersectionRatio > 0.6) setVisibleIdx(idx);
          if (!v) return;
          if (e.isIntersecting && e.intersectionRatio > 0.6) {
            v.muted = muted;
            if (settings.autoplayVideo && !settings.dataSaver) v.play().catch(() => undefined);
          } else {
            v.pause();
          }
        });
      },
      { root: el, threshold: [0, 0.6] },
    );
    el.querySelectorAll("[data-idx]").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [items, muted, settings.autoplayVideo, settings.dataSaver]);

  /* TASK 6: sahifa oxiri sentinel — 80% scroll'da keyingi 10 ta yuklanadi */
  useEffect(() => {
    const s = sentinel.current;
    if (!s) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      },
      { rootMargin: "200px" },
    );
    io.observe(s);
    return () => io.disconnect();
  }, [loadMore, items.length]);

  async function like(p: PostDTO) {
    const willLike = !(p.liked || liked[p.id]);
    if (willLike) { setBurst(p.id); setTimeout(() => setBurst((b) => (b === p.id ? null : b)), 650); }
    setLiked((s) => ({ ...s, [p.id]: willLike }));
    setItems((l) => l.map((x) => (x.id === p.id ? { ...x, liked: willLike, likesCount: x.likesCount + (willLike ? 1 : -1) } : x)));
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
    <div className="relative min-h-full px-2 pb-4 pt-2 sm:px-4">
      {/* Sarlavha qatori (maket) */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-extrabold" style={{ color: "var(--text)" }}>Bugungi reels</h2>
        <button onClick={() => setCreateOpen(true)} className="grad flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold text-white shadow-lg">
          <Plus size={18} />Reels yuklash
        </button>
      </div>

      {items.length === 0 && (
        <div className="grid place-items-center rounded-[28px] bg-surface px-6 py-16 text-center shadow-sm" style={{ border: "1px solid var(--border)" }}>
          <span className="grad mx-auto grid h-14 w-14 place-items-center rounded-2xl text-white"><Play size={26} /></span>
          <p className="mt-3 text-lg font-extrabold" style={{ color: "var(--text)" }}>Hozircha reels yo&apos;q</p>
          <p className="mt-1 max-w-sm text-sm" style={{ color: "var(--text-3)" }}>Birinchi reels videoni siz joylang — barcha foydalanuvchilar ko&apos;radi. Video telefoningizdan yuklanadi.</p>
          <button onClick={() => setCreateOpen(true)} className="grad mt-4 rounded-full px-5 py-2.5 text-sm font-bold text-white">Reels yuklash</button>
        </div>
      )}

      {/* Reels grid (maket) */}
      <div ref={container} className="grid gap-4 pb-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((p, i) => {
          const isLiked = Boolean(p.liked || liked[p.id]);
          // TASK 5: faqat ko'rinayotgan + qo'shni (current/prev/next) videolar
          // mount qilinadi; qolganlar — poster (video resurslari yo'q).
          const near = Math.abs(i - visibleIdx) <= 1;
          return (
            <article key={p.id} data-idx={i} className="relative aspect-[9/16] max-h-[560px] overflow-hidden rounded-[28px] text-white shadow-lg" style={{ background: "var(--reel-card-bg)" }}>
              {near ? (
              <video
                ref={(el) => { refs.current[i] = el; }}
                src={p.mediaUrl}
                poster={p.thumbUrl ?? undefined}
                loop
                playsInline
                muted={muted}
                preload={settings.dataSaver ? "none" : "metadata"}
                onLoadedData={() => perfMarkOnce("reels-video-ready")}
                className="absolute inset-0 h-full w-full object-cover"
                onClick={() => {
                  const v = refs.current[i];
                  if (!v) return;
                  if (v.paused) v.play().catch(() => undefined);
                  else v.pause();
                }}
                onDoubleClick={() => void like(p)}
              />
              ) : (
                <img src={p.thumbUrl ?? p.mediaUrl} alt={p.caption ?? "reels"} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
              )}
              {settings.dataSaver && (
                <button onClick={() => refs.current[i]?.play().catch(() => undefined)} className="absolute inset-0 m-auto grid h-16 w-16 place-items-center rounded-full bg-black/40 backdrop-blur" aria-label="Ijro etish">
                  <Play size={28} className="ml-1" />
                </button>
              )}
              <span className="absolute left-3 top-3 rounded-full bg-black/35 px-3 py-1 text-xs font-bold">9:16 • HD</span>
              <button onClick={() => setMuted((m) => !m)} className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-black/35 text-xs font-bold" aria-label={muted ? "Ovozni yoqish" : "Ovozni o'chirish"}>
                {muted ? "🔇" : "🔊"}
              </button>
              {burst === p.id && (
                <div className="pointer-events-none absolute inset-0 grid place-items-center">
                  <Heart size={100} className="animate-pop fill-white text-white" />
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-4 pt-12">
                <div className="flex items-end justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <b className="truncate">@{p.author.username}</b>
                      {!p.author.isFollowing && (
                        <button onClick={() => void follow(p)} className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-900">Obuna</button>
                      )}
                      {p.author.isFollowing && (
                        <button onClick={() => router.push(`/app/u/${p.author.username}`)} className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold">Kuzatilyapti ✓</button>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-2 text-sm leading-snug [overflow-wrap:anywhere]">{p.caption}</p>
                    <p className="mt-2 flex items-center gap-1 text-xs opacity-90"><Music2 size={13} />{p.music ?? "Original audio"} · {timeAgo(p.createdAt)}</p>
                  </div>
                  <div className="flex shrink-0 flex-col gap-3">
                    <button onClick={() => void like(p)} className="flex flex-col items-center gap-1">
                      <span className={`grid h-11 w-11 place-items-center rounded-full bg-black/35 ${isLiked ? "text-pink-400" : ""}`}>
                        <Heart size={21} className={isLiked ? "fill-pink-400" : ""} />
                      </span>
                      <span className="text-xs font-bold">{formatCount(p.likesCount)}</span>
                    </button>
                    <button onClick={() => setCommentsFor(p)} className="flex flex-col items-center gap-1">
                      <span className="grid h-11 w-11 place-items-center rounded-full bg-black/35"><MessageCircle size={21} /></span>
                      <span className="text-xs font-bold">{formatCount(p.commentsCount)}</span>
                    </button>
                    <button
                      onClick={async () => {
                        await api("/api/interactions", { method: "POST", body: { action: "share", targetId: p.id } }).catch(() => undefined);
                        setItems((l) => l.map((x) => (x.id === p.id ? { ...x, sharesCount: x.sharesCount + 1 } : x)));
                        try { await navigator.clipboard.writeText(`${location.origin}/app/shorts`); } catch { /* jim */ }
                        toast("Ulashish havolasi tayyor", "ok");
                      }}
                      className="flex flex-col items-center gap-1"
                    >
                      <span className="grid h-11 w-11 place-items-center rounded-full bg-black/35"><Share2 size={20} /></span>
                      <span className="text-xs font-bold">{formatCount(p.sharesCount)}</span>
                    </button>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
        {/* TASK 6: keyingi sahifa sentinel (80% scroll) */}
        <div ref={sentinel} className="col-span-full h-1" />
      </div>

      {/* Yuklash modali (real video yuklash — R2) */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Reels yuklash">
        <div className="space-y-3">
          <label className="grad block w-full cursor-pointer rounded-2xl py-3 text-center text-sm font-bold text-white">
            Video tanlash (telefoningizdan)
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
          <textarea className="input min-h-16 resize-none !py-2 text-sm" placeholder="Reels haqida yozing… #50gram" value={cap} onChange={(e) => setCap(e.target.value)} />
          <input className="input !py-2 text-sm" placeholder="Musiqa nomi (ixtiyoriy)" value={music} onChange={(e) => setMusic(e.target.value)} />
          <div className="flex justify-end gap-2">
            <button onClick={() => setCreateOpen(false)} className="btn !py-2 text-xs">Bekor qilish</button>
            <button
              onClick={async () => {
                if (!videoUrl.trim()) return toast("Video tanlang", "err");
                setBusy(true);
                try {
                  await api("/api/feed", { method: "POST", body: { kind: "short", caption: cap, music: music || undefined, mediaUrl: videoUrl, mediaType: "video" } });
                  toast("Reels joylandi — barcha foydalanuvchilarga ko'rinadi", "ok");
                  setCreateOpen(false);
                  setCap(""); setMusic(""); setVideoUrl("");
                  await fetchPage(null);
                } catch (e) {
                  toast(e instanceof Error ? e.message : "Joylanmadi", "err");
                } finally {
                  setBusy(false);
                }
              }}
              disabled={busy || !videoUrl.trim()}
              className="btn btn-primary !py-2 text-xs"
            >
              Yuklash
            </button>
          </div>
        </div>
      </Modal>

      {/* Kommentlar (real) */}
      <Modal open={Boolean(commentsFor)} onClose={() => setCommentsFor(null)} title={`${commentsFor?.commentsCount ?? 0} izoh`}>
        {commentsFor && (
          <div className="space-y-4">
            <div className="scroll-thin max-h-80 space-y-3 overflow-y-auto pr-1">
              {commentsFor.comments.length === 0 && <p className="py-6 text-center text-xs" style={{ color: "var(--text-mute)" }}>Izoh yo&apos;q — birinchi bo&apos;ling</p>}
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
              <input className="input flex-1" value={commentText} onChange={(e) => setCommentText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addComment()} placeholder="Komment yozing…" />
              <button onClick={addComment} disabled={!commentText.trim()} className="grad !px-3 btn text-white">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m22 2-7 20-4-9-9-4Z" /><path d="M22 2 11 13" /></svg>
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
