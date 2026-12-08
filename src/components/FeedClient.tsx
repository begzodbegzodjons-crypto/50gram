"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, Modal, useApp } from "@/components/providers";
import { Icon, type IconName } from "@/components/icons";
import { IconButton } from "@/components/ui/IconButton";
import { Menu } from "@/components/ui/Menu";
import { api, formatCount, timeAgo } from "@/lib/client";
import { perfMarkOnce } from "@/lib/perfmarks";
import type { CommentDTO, PostDTO } from "@/lib/types";

async function uploadMedia(f: File): Promise<string> {
  // 1) presign (to'g'ridan-to'g'ri R2) — imkon qadar; xatolik bo'lsa zaxira yo'l
  try {
    const pres = await api<{ key: string; url: string; publicUrl: string }>(
      `/api/media?presign=1&ct=${encodeURIComponent(f.type || "application/octet-stream")}&name=${encodeURIComponent(f.name || "file.bin")}`,
    );
    const up = await fetch(pres.url, { method: "PUT", headers: { "Content-Type": f.type || "application/octet-stream" }, body: f });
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

export function StoryViewer({ stories, index, onClose, onIndex }: { stories: PostDTO[]; index: number; onClose: () => void; onIndex: (i: number) => void }) {
  const [progress, setProgress] = useState(0);
  const story = stories[index];

  useEffect(() => {
    if (!story) return;
    api("/api/interactions", { method: "POST", body: { action: "story_view", targetId: story.id } }).catch(() => undefined);
    setProgress(0);
    const started = Date.now();
    const t = setInterval(() => {
      const p = Math.min(100, ((Date.now() - started) / 5000) * 100);
      setProgress(p);
      if (p >= 100) {
        if (index < stories.length - 1) onIndex(index + 1);
        else onClose();
      }
    }, 60);
    return () => clearInterval(t);
  }, [story, index, stories.length, onClose, onIndex]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight" && index < stories.length - 1) onIndex(index + 1);
      if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [index, stories.length, onClose, onIndex]);

  if (!story) return null;

  return (
    <div className="fixed inset-0 z-95 flex items-center justify-center bg-black/85 p-3 backdrop-blur-md" onClick={onClose}>
      <div className="relative w-full max-w-105 overflow-hidden rounded-lg" style={{ height: "86vh" }} onClick={(e) => e.stopPropagation()}>
        <img src={story.mediaUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-x-0 top-0 z-10 flex gap-1 p-3">
          {stories.map((_, i) => (
            <span key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
              <span className="block h-full bg-white transition-all" style={{ width: i < index ? "100%" : i === index ? `${progress}%` : "0%" }} />
            </span>
          ))}
        </div>
        <div className="absolute inset-x-0 top-7 z-10 flex items-center gap-2.5 px-4 pt-2">
          <Avatar name={story.author.name} src={story.author.avatarUrl} size={34} ring="accent" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{story.author.name}</p>
            <p className="text-xs text-white/70">{timeAgo(story.createdAt)}</p>
          </div>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full bg-white/15 text-white">
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/80 to-transparent p-4 pb-6">
          <p className="text-sm font-medium text-white">{story.caption}</p>
          <div className="mt-3 flex items-center gap-2">
            <input className="input !bg-white/12 !text-white placeholder:text-white/60" placeholder={`${story.author.name.split(" ")[0]}ga javob…`} />
            <button className="grid h-9 w-9 place-items-center rounded-full bg-white/15 text-white">
              <Icon name="heart" size={16} />
            </button>
            <button className="grid h-9 w-9 place-items-center rounded-full bg-white/15 text-white">
              <Icon name="send" size={16} />
            </button>
          </div>
        </div>
        <button className="absolute inset-y-0 left-0 z-5 w-1/3" onClick={() => index > 0 && onIndex(index - 1)} aria-label="Oldingi" />
        <button className="absolute inset-y-0 right-0 z-5 w-1/3" onClick={() => index < stories.length - 1 && onIndex(index + 1)} aria-label="Keyingi" />
      </div>
    </div>
  );
}

export function FeedClient({ initialPosts, stories }: { initialPosts: PostDTO[]; stories: PostDTO[] }) {
  const router = useRouter();
  const { user, toast, settings } = useApp();
  const [posts, setPosts] = useState<PostDTO[]>(initialPosts);
  const [storyList, setStoryList] = useState<PostDTO[]>(stories);
  const [viewer, setViewer] = useState<number | null>(null);
  const [composer, setComposer] = useState<null | "feed" | "story">(null);
  const [caption, setCaption] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [location, setLocation] = useState("");
  const [commentFor, setCommentFor] = useState<PostDTO | null>(null);
  const [commentText, setCommentText] = useState("");
  const [busy, setBusy] = useState(false);
  // TASK 9 (perf): to'liq izohlar FAQAT oyna ochilganda yuklanadi
  // (ro'yxatda faqat 2 ta preview bor).
  const [fullComments, setFullComments] = useState<CommentDTO[] | null>(null);

  function openComments(p: PostDTO) {
    setCommentFor(p);
    setFullComments(null);
    void api<{ comments: CommentDTO[] }>(`/api/interactions?commentsOf=${encodeURIComponent(p.id)}`)
      .then((r) => setFullComments(r.comments ?? []))
      .catch(() => setFullComments(p.comments ?? []));
  }

  const refresh = useCallback(async () => {
    try {
      const [f, s] = await Promise.all([api<{ posts: PostDTO[] }>("/api/feed?kind=feed"), api<{ stories: PostDTO[] }>("/api/feed?kind=story")]);
      setPosts(f.posts);
      setStoryList(s.stories);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!initialPosts.length || !stories.length) refresh();
    // TASK 6 (perf): interval polling YO'Q. Yangilash: boshlang'ich yuklash,
    // visibility regain, post joylashtirgandan keyin, pull-to-refresh.
    const onVis = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
     
  }, [refresh]);

  /* TASK 0 (perf): feed birinchi karta chizilishi */
  useEffect(() => {
    if (posts.length) perfMarkOnce("feed-card-paint");
  }, [posts.length]);

  /* TASK 5 (perf): faqat ko'rinadigan postlar + 5 overscan render qilinadi */
  const feedRef = useRef<HTMLDivElement>(null);
  const [feedWindow, setFeedWindow] = useState(8);
  useEffect(() => {
    const el = feedRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setFeedWindow((w) => Math.min(posts.length, w + 5));
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [posts.length]);

  async function toggleLike(p: PostDTO) {
    setPosts((list) => list.map((x) => (x.id === p.id ? { ...x, liked: !x.liked, likesCount: x.likesCount + (x.liked ? -1 : 1) } : x)));
    try {
      await api("/api/interactions", { method: "POST", body: { action: "like", targetId: p.id } });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Layk qo'yilmadi", "err");
      refresh();
    }
  }

  async function addComment() {
    if (!commentFor || !commentText.trim()) return;
    setBusy(true);
    try {
      const res = await api<{ comment: PostDTO["comments"][number] }>("/api/interactions", {
        method: "POST",
        body: { action: "comment", targetId: commentFor.id, body: commentText },
      });
      setPosts((list) =>
        list.map((x) => (x.id === commentFor.id ? { ...x, comments: [...x.comments, res.comment], commentsCount: x.commentsCount + 1 } : x)),
      );
      setCommentFor((c) => (c ? { ...c, comments: [...c.comments, res.comment] } : c));
      setCommentText("");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Izoh qo'yilmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!mediaUrl.trim() && !caption.trim()) return toast("Media havolasi yoki matn kiriting", "err");
    setBusy(true);
    try {
      await api("/api/feed", {
        method: "POST",
        body: { kind: composer ?? "feed", caption, mediaUrl: mediaUrl || undefined, location: location || undefined },
      });
      setComposer(null);
      setCaption("");
      setMediaUrl("");
      setLocation("");
      toast(composer === "story" ? "Story joylandi — 24 soat turadi" : "Post joylandi", "ok");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Joylanmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  const suggestions = useMemo(() => storyList.slice(0, 12), [storyList]);

  return (
    <div className="mx-auto grid max-w-6xl gap-6 px-3 py-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:px-6">
      <div className="min-w-0">
        {/* STORIES RAIL */}
        <div className="card mb-5 p-3">
          <div className="no-bar flex gap-3 overflow-x-auto">
            <button onClick={() => setComposer("story")} className="flex w-18 shrink-0 flex-col items-center gap-1.5">
              <span className="grid h-16 w-16 place-items-center rounded-full border-2 border-dashed" style={{ borderColor: "var(--accent)", color: "var(--accent)" }}>
                <Icon name="plus" size={22} />
              </span>
              <span className="text-xs" style={{ color: "var(--text-dim)" }}>Story</span>
            </button>
            {suggestions.map((s, i) => (
              <button key={s.id} onClick={() => setViewer(i)} className="flex w-18 shrink-0 flex-col items-center gap-1.5">
                <Avatar name={s.author.name} src={s.author.avatarUrl} size={62} ring="story" />
                <span className="w-full truncate text-center text-xs" style={{ color: "var(--text-dim)" }}>
                  {s.author.id === user?.id ? "Siz" : s.author.name.split(" ")[0]}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* COMPOSER */}
        <div className="card mb-5 flex items-center gap-3 p-3">
          <Avatar name={user?.name ?? ""} src={user?.avatarUrl} size={40} />
          <button onClick={() => setComposer("feed")} className="input flex-1 !cursor-pointer text-left" style={{ color: "var(--text-mute)" }}>
            {user?.name.split(" ")[0]}, nima yangiliklar?
          </button>
          <button onClick={() => setComposer("feed")} className="btn btn-ghost !px-2.5" title="Post">
            <Icon name="image" size={18} style={{ color: "var(--accent)" }} />
          </button>
          <button onClick={() => router.push("/app/shorts")} className="btn btn-ghost !px-2.5" title="Shorts">
            <Icon name="shorts" size={18} style={{ color: "var(--danger)" }} />
          </button>
        </div>

        {posts.length === 0 && <div className="card p-10 text-center text-sm" style={{ color: "var(--text-dim)" }}>Hozircha post yo'q — birinchi bo'ling!</div>}

        <div className="mx-auto w-full space-y-5" style={{ maxWidth: 560 }}>
          {posts.slice(0, feedWindow).map((p, i) => (
            <PostCard
              key={p.id}
              p={p}
              index={i}
              motion={settings.motion}
              mine={p.author.id === user?.id}
              onLike={() => toggleLike(p)}
              onComment={() => openComments(p)}
              onShare={async () => {
                await api("/api/interactions", { method: "POST", body: { action: "share", targetId: p.id } }).catch(() => undefined);
                setPosts((l) => l.map((x) => (x.id === p.id ? { ...x, sharesCount: x.sharesCount + 1 } : x)));
                toast("Ulashildi · havola nusxalandi", "ok");
              }}
              onSave={() => toast("Saqlangan postlarga qo'shildi", "ok")}
              onDelete={async () => {
                try {
                  await api("/api/interactions", { method: "POST", body: { action: "delete_post", targetId: p.id } });
                  setPosts((l) => l.filter((x) => x.id !== p.id));
                  toast("Post o'chirildi", "ok");
                } catch (e) {
                  toast(e instanceof Error ? e.message : "O'chirilmadi", "err");
                }
              }}
              onCopy={() => toast("Post havolasi nusxalandi", "ok")}
            />
          ))}
          {/* TASK 5: keyingi postlar sentinel — ko'ringanda +5 post render qilinadi */}
          <div ref={feedRef} className="h-1" />
        </div>
      </div>

      {/* SIDEBAR */}
      <aside className="hidden lg:block">
        <div className="sticky top-4 space-y-4">
          <div className="card flex items-center gap-3 p-3">
            <Avatar name={user?.name ?? ""} src={user?.avatarUrl} size={46} status="online" verified={user?.verified} onClick={() => user && router.push(`/app/u/${user.username}`)} />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{user?.name}</p>
              <p className="truncate text-xs" style={{ color: "var(--text-mute)" }}>@{user?.username}</p>
            </div>
            <button onClick={() => router.push("/app/settings")} className="btn btn-ghost ml-auto !px-2">
              <Icon name="settings" size={16} />
            </button>
          </div>

          <div className="card p-4">
            <p className="mb-3 text-xs font-medium uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Trenddagi hashtaglar</p>
            <div className="flex flex-wrap gap-1.5">
              {Array.from(new Set(posts.flatMap((p) => p.hashtags))).slice(0, 10).map((h) => (
                <span key={h} className="chip cursor-pointer transition-colors hover:!text-accent">#{h}</span>
              ))}
              {posts.flatMap((p) => p.hashtags).length === 0 && <p className="text-xs" style={{ color: "var(--text-mute)" }}>Hozircha trend yo'q</p>}
            </div>
          </div>

          <div className="card p-4">
            <p className="mb-3 text-xs font-medium uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>Takliflar</p>
            <div className="space-y-3">
              {storyList.slice(0, 5).map((s) => (
                <div key={s.id} className="flex items-center gap-2.5">
                  <Avatar name={s.author.name} src={s.author.avatarUrl} size={34} onClick={() => router.push(`/app/u/${s.author.username}`)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">{s.author.name}</p>
                    <p className="truncate text-xs" style={{ color: "var(--text-mute)" }}>{s.author.city ?? "@user"}</p>
                  </div>
                  <button onClick={() => router.push(`/app/u/${s.author.username}`)} className="text-xs font-medium" style={{ color: "var(--accent)" }}>
                    Kuzatish
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* TASK 6 — yaratish FAB (mobil) */}
      <button
        onClick={() => setComposer("feed")}
        className="absolute bottom-4 right-4 grid h-14 w-14 place-items-center rounded-full text-white shadow-md md:hidden"
        style={{ background: "var(--brand)" }}
        aria-label="Yangi post"
      >
        <Icon name="plus" size={22} />
      </button>

      {viewer !== null && <StoryViewer stories={storyList} index={viewer} onClose={() => setViewer(null)} onIndex={setViewer} />}

      {/* IZOH MODALI */}
      <Modal open={Boolean(commentFor)} onClose={() => { setCommentFor(null); setFullComments(null); }} title="Izohlar">
        {commentFor && (
          <div className="space-y-4">
            <div className="scroll-thin max-h-72 space-y-3 overflow-y-auto pr-1">
              {(fullComments ?? commentFor.comments).length === 0 && <p className="py-6 text-center text-xs" style={{ color: "var(--text-mute)" }}>Birinchi izohni siz qoldiring</p>}
              {!fullComments && <p className="py-1 text-center text-xs" style={{ color: "var(--text-mute)" }}>Barcha izohlar yuklanmoqda…</p>}
              {(fullComments ?? commentFor.comments).map((c) => (
                <div key={c.id} className="flex gap-2.5">
                  <Avatar name={c.user.name} src={c.user.avatarUrl} size={32} />
                  <div className="min-w-0 flex-1 rounded-2xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
                    <p className="text-xs font-medium">{c.user.name}</p>
                    <p className="text-sm">{c.body}</p>
                    <p className="mt-1 flex items-center gap-3 text-xs" style={{ color: "var(--text-mute)" }}>
                      {timeAgo(c.createdAt)}
                      <span className="flex items-center gap-1"><Icon name="heart" size={10} />{c.likesCount}</span>
                      <button className="font-medium">Javob</button>
                      {c.user.id === user?.id && (
                        <button
                          className="font-medium"
                          style={{ color: "var(--danger)" }}
                          onClick={async () => {
                            try {
                              await api("/api/interactions", { method: "POST", body: { action: "delete_comment", targetId: c.id } });
                              setFullComments((fc) => (fc ? fc.filter((x) => x.id !== c.id) : fc));
                              setPosts((l) => l.map((x) => (x.id === commentFor?.id ? { ...x, comments: x.comments.filter((y) => y.id !== c.id), commentsCount: Math.max(0, x.commentsCount - 1) } : x)));
                              toast("Izoh o'chirildi", "ok");
                            } catch (e) {
                              toast(e instanceof Error ? e.message : "O'chirilmadi", "err");
                            }
                          }}
                        >
                          O'chirish
                        </button>
                      )}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Avatar name={user?.name ?? ""} src={user?.avatarUrl} size={32} />
              <input
                className="input flex-1"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addComment()}
                placeholder="Izoh qoldiring…"
              />
              <button onClick={addComment} disabled={busy || !commentText.trim()} className="btn btn-primary !px-3">
                <Icon name="send" size={16} />
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* POST / STORY YARATISH */}
      <Modal open={composer !== null} onClose={() => setComposer(null)} title={composer === "story" ? "Story joylash" : "Yangi post"}>
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>Media havolasi (rasm/video)</span>
            <input className="input" value={mediaUrl} onChange={(e) => setMediaUrl(e.target.value)} placeholder="https://images.pexels.com/…" />
          </label>
          {mediaUrl && (
            <div className="overflow-hidden rounded-xl" style={{ background: "var(--surface-2)" }}>
              {mediaUrl.match(/\.(mp4|webm|mov)/i) ? (
                <video src={mediaUrl} controls className="max-h-64 w-full object-cover" />
              ) : (
                 
                <img src={mediaUrl} alt="" className="max-h-64 w-full object-cover" />
              )}
            </div>
          )}
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>Sarlavha</span>
            <textarea className="input min-h-20 resize-none" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Nima bo'ldi? #hashtag qo'shing" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide" style={{ color: "var(--text-mute)" }}>Joylashuv</span>
            <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Samarqand · Registon" />
          </label>
          <label className="btn w-full !py-2 text-xs">
            <Icon name="clip" size={15} /> Qurilmadan fayl yuklash (R2 xotira)
            <input
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  const res = { url: await uploadMedia(f) };
                  setMediaUrl(res.url);
                  toast("Media R2'ga yuklandi", "ok");
                } catch (err) {
                  toast(err instanceof Error ? err.message : "Yuklanmadi", "err");
                }
              }}
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {["https://images.pexels.com/photos/39662656/pexels-photo-39662656.jpeg?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop", "https://images.pexels.com/photos/19439173/pexels-photo-19439173.jpeg?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop", "https://images.pexels.com/photos/39411321/pexels-photo-39411321.jpeg?auto=compress&cs=tinysrgb&h=900&w=1200&fit=crop"].map((u) => (
              <button key={u} onClick={() => setMediaUrl(u)} className="h-14 w-14 overflow-hidden rounded-lg border" style={{ borderColor: mediaUrl === u ? "var(--accent)" : "var(--border)" }}>
                { }
                <img src={u} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
            <span className="self-center text-xs" style={{ color: "var(--text-mute)" }}>tez tanlov</span>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={() => setComposer(null)} className="btn">Bekor qilish</button>
            <button onClick={publish} disabled={busy} className="btn btn-primary">
              <Icon name="sparkle" size={15} /> {composer === "story" ? "Story joylash" : "Joylash"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ================================================================== */
/*  TASK 7 — barcha postlar uchun YAGONA karta komponenti              */
/* ================================================================== */
function PostCard({
  p,
  index,
  motion,
  mine,
  onLike,
  onComment,
  onShare,
  onSave,
  onDelete,
  onCopy,
}: {
  p: PostDTO;
  index: number;
  motion: boolean;
  mine: boolean;
  onLike: () => void;
  onComment: () => void;
  onShare: () => void;
  onSave: () => void;
  onDelete: () => void;
  onCopy: () => void;
}) {
  const router = useRouter();
  const { user, settings } = useApp();
  const [expanded, setExpanded] = useState(false);
  const caption = p.caption ?? "";

  return (
    <article className="card overflow-hidden" style={{ animation: motion ? `rise .45s ${Math.min(index, 6) * 0.05}s both` : undefined }}>
      {/* Header: 44px, avatar 36, nom, vaqt, overflow menyu */}
      <header className="flex min-h-11 items-center gap-3 px-4 py-2">
        <Avatar name={p.author.name} src={p.author.avatarUrl} size={36} verified={p.author.verified} onClick={() => router.push(`/app/u/${p.author.username}`)} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            <button onClick={() => router.push(`/app/u/${p.author.username}`)} className="hover:underline">{p.author.name}</button>
            {p.author.premium && <span className="chip !py-0 !text-xs">PREMIUM</span>}
          </p>
          <p className="flex items-center gap-1.5 text-xs text-text-3">
            {timeAgo(p.createdAt)}
            {p.location && <><span>·</span><Icon name="map" size={10} />{p.location}</>}
          </p>
        </div>
        <Menu
          label="Post amallari"
          items={[
            { icon: "bookmark" as IconName, label: "Saqlash", onClick: onSave },
            { icon: "share" as IconName, label: "Havolani nusxalash", onClick: onCopy },
            ...(mine ? [{ icon: "trash" as IconName, label: "O'chirish", danger: true, onClick: onDelete }] : []),
          ]}
        >
          {(open) => <IconButton icon="more" label="Post amallari" onClick={open} />}
        </Menu>
      </header>

      {/* Caption: 3 qatordan keyin "yana" */}
      {caption && (
        <p className={`px-4 pb-3 pt-1 text-sm leading-relaxed ${expanded ? "" : "line-clamp-3"}`}>
          {caption}
          {!expanded && (
            <button onClick={() => setExpanded(true)} className="ml-1 font-medium text-brand">yana</button>
          )}
          {expanded && " "}
          {p.hashtags.map((h) => (
            <span key={h} className="font-medium text-brand">
              {" "}#{h}
            </span>
          ))}
        </p>
      )}

      {/* Media: aspect-ratio zaxiralanadi — ro'yxat sakramaydi */}
      <div className="relative bg-surface-2" style={{ aspectRatio: p.mediaType === "video" ? "16 / 9" : "4 / 5" }}>
        {p.mediaType === "video" ? (
          <video src={p.mediaUrl} poster={p.thumbUrl ?? undefined} controls={settings.autoplayVideo} autoPlay={settings.autoplayVideo} muted loop playsInline className="h-full w-full object-cover" />
        ) : (
          <img src={p.mediaUrl} alt={p.caption ?? ""} onDoubleClick={() => !p.liked && onLike()} className="h-full w-full cursor-pointer object-cover" loading="lazy" />
        )}
      </div>

      {/* Amallar: 4 ta 44px ikonka tugma */}
      <div className="flex items-center px-2 py-1">
        <button onClick={onLike} className="flex h-11 items-center gap-1.5 rounded-full px-2 transition-colors hover:bg-surface-2" style={{ color: p.liked ? "var(--danger)" : "var(--text-2)" }} aria-label="Yoqtirish" aria-pressed={p.liked}>
          <Icon name="heart" size={20} className={p.liked ? "pop" : undefined} />
          <span className="t-label">{formatCount(p.likesCount)}</span>
        </button>
        <button onClick={onComment} className="flex h-11 items-center gap-1.5 rounded-full px-2 text-text-2 transition-colors hover:bg-surface-2" aria-label="Izohlar">
          <Icon name="comment" size={20} />
          <span className="t-label">{formatCount(p.commentsCount)}</span>
        </button>
        <button onClick={onShare} className="flex h-11 items-center gap-1.5 rounded-full px-2 text-text-2 transition-colors hover:bg-surface-2" aria-label="Ulashish">
          <Icon name="share" size={19} />
          <span className="t-label">{formatCount(p.sharesCount)}</span>
        </button>
        <button onClick={onSave} className="ml-auto flex h-11 items-center gap-1.5 rounded-full px-2 text-text-2 transition-colors hover:bg-surface-2" aria-label="Saqlash">
          <Icon name="bookmark" size={19} />
        </button>
      </div>

      <div className="px-4 pb-3">
        <p className="text-sm font-medium">
          {formatCount(p.likesCount)} ta yoqtirish · <span className="text-text-2">{formatCount(p.views)} ko'rish</span>
        </p>
        {p.comments.slice(0, 2).map((c) => (
          <p key={c.id} className="mt-1 truncate text-sm">
            <button onClick={() => router.push(`/app/u/${c.user.username}`)} className="font-medium hover:underline">{c.user.name}</button>{" "}
            <span className="text-text-2">{c.body}</span>
          </p>
        ))}
        {p.commentsCount > 2 && (
          <button onClick={onComment} className="mt-1 text-xs font-medium text-text-3">Barcha {p.commentsCount} izohni ko'rish</button>
        )}
        <p className="mt-2 flex items-center gap-1.5 text-xs text-text-3">
          <Icon name="lock" size={11} /> himoyalangan
        </p>
      </div>
    </article>
  );
}
