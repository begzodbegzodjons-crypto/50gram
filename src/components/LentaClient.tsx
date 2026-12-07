"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, Modal, useApp } from "@/components/providers";
import { api, formatCount, timeAgo } from "@/lib/client";
import { StoryViewer } from "@/components/FeedClient";
import { Eye, Bookmark, MoreHorizontal, ImagePlus, Send, Trash2 } from "lucide-react";
import type { LentaItem } from "@/lib/types";

type PostItem = Extract<LentaItem, { type: "post" }>;
type StoryItem = Extract<LentaItem, { type: "story" }>;
type AvatarItem = Extract<LentaItem, { type: "avatar" }>;

/* Maket reaksiya pill'lari */
const PILLS = [
  { emoji: "👍", label: "Like" },
  { emoji: "❤️", label: "Yurak" },
  { emoji: "🔥", label: "Olov" },
  { emoji: "👏", label: "Qarsak" },
];

const KIND_LABEL: Record<string, string> = { announcement: "E'lon", article: "Maqola", feed: "Post", short: "Reels" };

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

/* YANGI DIZAYN — Lenta tab (maket: kompozitor + post kartalari) */
export function LentaClient({ initial }: { initial: LentaItem[] }) {
  const router = useRouter();
  const { user, toast } = useApp();
  const [items, setItems] = useState<LentaItem[]>(initial);
  const [composer, setComposer] = useState(false);
  const [kind, setKind] = useState("feed");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [media, setMedia] = useState("");
  const [busy, setBusy] = useState(false);
  const [commentDraft, setCommentDraft] = useState<Record<string, string>>({});
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [feedReact, setFeedReact] = useState<Record<string, string>>({});
  const [storyIdx, setStoryIdx] = useState<number | null>(null);
  const seen = useRef<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    try {
      const res = await api<{ items: LentaItem[] }>("/api/feed?kind=lenta");
      setItems(res.items ?? []);
    } catch { /* kesh */ }
  }, []);

  useEffect(() => {
    if (!initial.length) refresh();
    const t = setInterval(refresh, 25000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  /* Ko'rishlar: post ekranda ko'ringanda bir marta +1 */
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const id = (e.target as HTMLElement).dataset.postId;
          if (!id || seen.current.has(id)) continue;
          seen.current.add(id);
          api("/api/interactions", { method: "POST", body: { action: "post_view", targetId: id } })
            .then(() => setItems((l) => l.map((x) => (x.type === "post" && x.id === id ? { ...x, views: x.views + 1 } : x))))
            .catch(() => undefined);
        }
      },
      { threshold: 0.5 },
    );
    document.querySelectorAll("[data-post-id]").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [items]);

  const posts = useMemo(() => items.filter((i): i is PostItem => i.type === "post"), [items]);
  const stories = useMemo(() => items.filter((i): i is StoryItem => i.type === "story"), [items]);
  const avatars = useMemo(() => items.filter((i): i is AvatarItem => i.type === "avatar"), [items]);

  async function publish() {
    if ((kind === "announcement" || kind === "article") && title.trim().length < 3) return toast("Sarlavha kamida 3 belgi bo'lsin", "err");
    if (!text.trim() && !media.trim()) return toast("Matn yoki media kiriting", "err");
    setBusy(true);
    try {
      await api("/api/feed", { method: "POST", body: { kind, title: title.trim() || undefined, caption: text, mediaUrl: media || undefined } });
      toast(kind === "announcement" ? "E'lon lentaga chiqdi" : kind === "article" ? "Maqola joylandi" : "Post joylandi", "ok");
      setComposer(false); setTitle(""); setText(""); setMedia("");
      await refresh();
    } catch (e) { toast(e instanceof Error ? e.message : "Joylanmadi", "err"); }
    finally { setBusy(false); }
  }

  async function toggleLike(p: PostItem) {
    setItems((l) => l.map((x) => (x.type === "post" && x.id === p.id ? { ...x, liked: !x.liked, likes: x.likes + (x.liked ? -1 : 1) } : x)));
    await api("/api/interactions", { method: "POST", body: { action: "like", targetId: p.id } }).catch(() => undefined);
  }

  async function react(p: PostItem, emoji: string) {
    setFeedReact((s) => ({ ...s, [p.id]: `${emoji} ${PILLS.find((x) => x.emoji === emoji)?.label ?? ""}` }));
    try {
      await api("/api/interactions", { method: "POST", body: { action: "react_post", targetId: p.id, emoji } });
      setItems((l) => l.map((x) => {
        if (x.type !== "post" || x.id !== p.id) return x;
        const found = x.reactions.find((r) => r.emoji === emoji);
        const next = found
          ? found.mine
            ? found.count > 1
              ? x.reactions.map((r) => (r.emoji === emoji ? { ...r, count: r.count - 1, mine: false } : r))
              : x.reactions.filter((r) => r.emoji !== emoji)
            : x.reactions.map((r) => (r.emoji === emoji ? { ...r, count: r.count + 1, mine: true } : r))
          : [...x.reactions, { emoji, count: 1, mine: true }];
        return { ...x, reactions: next.sort((a, b) => b.count - a.count) };
      }));
    } catch (e) { toast(e instanceof Error ? e.message : "Reaksiya qo'yilmadi", "err"); }
  }

  async function addComment(p: PostItem) {
    const t = (commentDraft[p.id] ?? "").trim();
    if (!t) return;
    try {
      const res = await api<{ comment: { id: string; body: string; createdAt: string; user: PostItem["author"] } }>("/api/interactions", {
        method: "POST", body: { action: "comment", targetId: p.id, body: t },
      });
      const nc = { id: res.comment.id, body: res.comment.body, createdAt: res.comment.createdAt, user: res.comment.user };
      setItems((l) => l.map((x) => (x.type === "post" && x.id === p.id ? { ...x, comments: [...x.comments, nc], commentsCount: x.commentsCount + 1 } : x)));
      setCommentDraft((s) => ({ ...s, [p.id]: "" }));
      toast("Komment qo'shildi", "ok");
    } catch (e) { toast(e instanceof Error ? e.message : "Izoh qo'yilmadi", "err"); }
  }

  async function remove(p: PostItem) {
    try {
      await api("/api/interactions", { method: "POST", body: { action: "delete_post", targetId: p.id } });
      setItems((l) => l.filter((x) => !(x.type === "post" && x.id === p.id)));
      toast("O'chirildi", "ok");
    } catch (e) { toast(e instanceof Error ? e.message : "O'chirilmadi", "err"); }
  }

  return (
    <div className="min-w-0 px-2 pb-4 pt-2 sm:px-4">
      <section className="mx-auto w-full max-w-[720px]">
        {/* Kompozitor (maket) */}
        <div className="rounded-[28px] bg-surface p-4 shadow-sm" style={{ border: "1px solid var(--border)" }}>
          <div className="flex gap-3">
            <Avatar name={user?.name ?? ""} src={user?.avatarUrl} size={44} />
            <textarea
              value={text}
              onChange={(e) => { setText(e.target.value); if (kind === "announcement" || kind === "article") setKind("feed"); }}
              placeholder="Bugun nima yangilik? E'lon yoki maqola yozing…"
              rows={3}
              className="w-full resize-none rounded-2xl p-3 text-[15px] outline-none"
              style={{ background: "var(--surface-2)", color: "var(--text)" }}
            />
            <button onClick={() => (text.trim() || media) && void publish()} className="grad h-fit shrink-0 rounded-full px-4 py-2.5 text-sm font-bold text-white">Nashr qilish</button>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs" style={{ color: "var(--text-3)" }}>
            <span className="flex items-center gap-2">
              <button onClick={() => setComposer(true)} className="flex items-center gap-1 font-semibold" style={{ color: "var(--brand)" }}><ImagePlus size={14} /> Rasm/video</button>
              <button onClick={() => { setKind("announcement"); setComposer(true); }} className="font-semibold" style={{ color: "var(--warning)" }}>E'lon</button>
              <button onClick={() => { setKind("article"); setComposer(true); }} className="font-semibold" style={{ color: "var(--accent-2)" }}>Maqola</button>
            </span>
            <span>Postlar barcha foydalanuvchilarga ko&apos;rinadi</span>
          </div>
        </div>

        {/* Story + yangi rasm relsi */}
        {(stories.length > 0 || avatars.length > 0) && (
          <div className="no-scrollbar mb-3 mt-4 flex gap-3 overflow-x-auto pb-1">
            {stories.map((s, i) => (
              <button key={s.id} onClick={() => setStoryIdx(i)} className="flex shrink-0 flex-col items-center gap-1">
                <span className="rounded-full bg-gradient-to-tr from-violet-600 via-pink-500 to-amber-400 p-[2.5px]">
                  <Avatar name={s.author.name} src={s.author.avatarUrl} size={52} />
                </span>
                <span className="w-14 truncate text-center text-[11px] font-semibold" style={{ color: "var(--text)" }}>{s.author.name.split(" ")[0]}</span>
              </button>
            ))}
            {avatars.map((a) => (
              <button key={a.id} onClick={() => router.push(`/app/u/${a.author.username}`)} className="flex shrink-0 flex-col items-center gap-1">
                <Avatar name={a.author.name} src={a.avatarUrl} size={52} />
                <span className="w-14 truncate text-center text-[11px] font-semibold" style={{ color: "var(--accent-2)" }}>yangi rasm</span>
              </button>
            ))}
          </div>
        )}

        {/* Postlar (maket kartalari) */}
        <div className="mt-4 space-y-4">
          {posts.length === 0 && (
            <div className="rounded-[28px] bg-surface p-8 text-center shadow-sm" style={{ border: "1px solid var(--border)" }}>
              <p className="font-bold" style={{ color: "var(--text)" }}>Lenta bo&apos;sh</p>
              <p className="mt-1 text-sm" style={{ color: "var(--text-3)" }}>Birinchi postni siz yozing — yuqoridagi maydondan.</p>
            </div>
          )}
          {posts.map((p) => {
            const mine = p.author.id === user?.id;
            const commentsOpen = Boolean(openComments[p.id]);
            return (
              <article key={p.id} data-post-id={p.id} className="animate-rise rounded-[28px] bg-surface p-4 shadow-sm sm:p-5" style={{ border: "1px solid var(--border)", borderLeft: p.kind === "announcement" ? "3px solid var(--warning)" : p.kind === "article" ? "3px solid var(--accent-2)" : undefined }}>
                <div className="flex items-center gap-3">
                  <Avatar name={p.author.name} src={p.author.avatarUrl} size={44} verified={p.author.verified} onClick={() => router.push(`/app/u/${p.author.username}`)} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 font-bold" style={{ color: "var(--text)" }}>
                      <button onClick={() => router.push(`/app/u/${p.author.username}`)} className="truncate hover:underline">{p.author.name}</button>
                      <span className="chip shrink-0 !py-0.5 !text-[10px]">{KIND_LABEL[p.kind] ?? "Post"}</span>
                    </div>
                    <div className="text-xs" style={{ color: "var(--text-3)" }}>@{p.author.username} • {timeAgo(p.createdAt)}{p.location ? ` • ${p.location}` : ""}</div>
                  </div>
                  {mine && (
                    <button onClick={() => void remove(p)} className="grid h-9 w-9 place-items-center rounded-full transition-colors hover:bg-surface-2" style={{ color: "var(--danger)" }} title="O'chirish" aria-label="Postni o'chirish">
                      <Trash2 size={16} />
                    </button>
                  )}
                  <MoreHorizontal size={20} style={{ color: "var(--text-3)" }} />
                </div>

                {p.title && <h2 className="mt-3 text-lg font-extrabold leading-snug" style={{ color: "var(--text)" }}>{p.title}</h2>}
                {p.text && <p className="mt-3 whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]" style={{ color: "var(--text)" }}>{p.text} {p.hashtags.slice(0, 4).map((h) => <span key={h} className="font-medium" style={{ color: "var(--brand)" }}>#{h} </span>)}</p>}

                {p.mediaUrl && (
                  <div className="mt-3 overflow-hidden rounded-2xl" style={{ background: "var(--surface-2)" }}>
                    {p.mediaType === "video" ? (
                      <video src={p.mediaUrl} poster={p.thumbUrl ?? undefined} controls playsInline preload="metadata" className="max-h-[420px] w-full object-cover" />
                    ) : (
                      <img src={p.mediaUrl} alt={p.title ?? "post"} loading="lazy" className="max-h-[420px] w-full object-cover" />
                    )}
                  </div>
                )}

                <div className="mt-4 flex items-center gap-4 text-sm" style={{ color: "var(--text-3)" }}>
                  <span className="flex items-center gap-1"><Eye size={16} />{formatCount(p.views)} ko&apos;rish</span>
                  <span className="flex items-center gap-1"><Bookmark size={16} />Saqlash</span>
                </div>

                <div className="mt-3 flex flex-wrap gap-2 py-3" style={{ borderTop: "1px solid var(--border)", borderBottom: "1px solid var(--border)" }}>
                  {PILLS.map((r) => {
                    const count = p.reactions.find((x) => x.emoji === r.emoji);
                    const on = count?.mine || feedReact[p.id] === `${r.emoji} ${r.label}`;
                    return (
                      <button key={r.emoji} onClick={() => void react(p, r.emoji)} className={`rounded-full px-3 py-2 text-sm font-bold transition-colors ${on ? "grad text-white" : "hover:bg-surface-2"}`} style={on ? undefined : { background: "var(--surface-2)", color: "var(--text)" }}>
                        {r.emoji} {r.label} {count ? count.count : ""} {on ? "✓" : ""}
                      </button>
                    );
                  })}
                  <button onClick={() => void toggleLike(p)} className={`rounded-full px-3 py-2 text-sm font-bold transition-colors ${p.liked ? "grad text-white" : "hover:bg-surface-2"}`} style={p.liked ? undefined : { background: "var(--surface-2)", color: "var(--text)" }}>
                    ❤️ Yurak {p.likes} {p.liked ? "✓" : ""}
                  </button>
                  <button onClick={() => setOpenComments((s) => ({ ...s, [p.id]: !s[p.id] }))} className="rounded-full px-3 py-2 text-sm font-bold transition-colors hover:bg-surface-2" style={{ background: "var(--surface-2)", color: "var(--text)" }}>
                    💬 Komment ({p.commentsCount})
                  </button>
                  <button
                    onClick={async () => {
                      await api("/api/interactions", { method: "POST", body: { action: "share", targetId: p.id } }).catch(() => undefined);
                      try { await navigator.clipboard.writeText(`${location.origin}/app/feed?p=${p.id}`); } catch { /* jim */ }
                      toast("Post ulashildi", "ok");
                    }}
                    className="rounded-full px-3 py-2 text-sm font-bold transition-colors hover:bg-surface-2"
                    style={{ background: "var(--surface-2)", color: "var(--text)" }}
                  >
                    ↗ Ulashish
                  </button>
                </div>

                {commentsOpen && (
                  <div className="mt-3 space-y-2">
                    {p.comments.map((c) => (
                      <div key={c.id} className="flex gap-2.5">
                        <Avatar name={c.user.name} src={c.user.avatarUrl} size={28} />
                        <div className="flex-1 rounded-2xl px-3 py-2 text-sm" style={{ background: "var(--surface-2)", color: "var(--text)" }}>
                          <b>{c.user.name}:</b> <span className="[overflow-wrap:anywhere]">{c.body}</span>
                          <span className="ml-2 text-xs" style={{ color: "var(--text-3)" }}>{timeAgo(c.createdAt)}</span>
                        </div>
                      </div>
                    ))}
                    <div className="flex gap-2">
                      <input
                        value={commentDraft[p.id] ?? ""}
                        onChange={(e) => setCommentDraft((s) => ({ ...s, [p.id]: e.target.value }))}
                        onKeyDown={(e) => { if (e.key === "Enter") void addComment(p); }}
                        placeholder="Komment yozing…"
                        className="flex-1 rounded-full px-4 py-2.5 text-sm outline-none"
                        style={{ background: "var(--surface-2)", color: "var(--text)" }}
                      />
                      <button onClick={() => void addComment(p)} className="rounded-full px-4 py-2.5 text-sm font-bold text-white" style={{ background: "var(--brand)" }} aria-label="Yuborish">
                        <Send size={15} />
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* To'liq kompozitor modali (tur + sarlavha + media) */}
      <Modal open={composer} onClose={() => setComposer(false)} title={kind === "announcement" ? "E'lon yozish" : kind === "article" ? "Maqola yozish" : "Post yozish"}>
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {[["feed", "Post"], ["announcement", "E'lon"], ["article", "Maqola"]].map(([k, l]) => (
              <button key={k} onClick={() => setKind(k)} className={`rounded-2xl py-2.5 text-sm font-bold transition-colors ${kind === k ? "grad text-white" : ""}`} style={kind === k ? undefined : { background: "var(--surface-2)", color: "var(--text)" }}>{l}</button>
            ))}
          </div>
          {(kind === "announcement" || kind === "article") && (
            <input className="input !py-2.5 text-sm" placeholder="Sarlavha" value={title} onChange={(e) => setTitle(e.target.value)} />
          )}
          <textarea className="input min-h-24 resize-none text-sm" placeholder="Matn… #hashtag" value={text} onChange={(e) => setText(e.target.value)} />
          <label className="btn w-full cursor-pointer !py-2.5 text-xs">
            <ImagePlus size={15} /> Media tanlash (rasm/video)
            <input
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                setBusy(true);
                try {
                  setMedia(await uploadMedia(f));
                  toast("Media yuklandi", "ok");
                } catch (err) {
                  toast(err instanceof Error ? err.message : "Yuklanmadi", "err");
                } finally {
                  setBusy(false);
                }
              }}
            />
          </label>
          {media && <img src={media} alt="media" className="max-h-48 w-full rounded-xl object-cover" />}
          <div className="flex justify-end gap-2">
            <button onClick={() => setComposer(false)} className="btn !py-2 text-xs">Bekor qilish</button>
            <button onClick={() => void publish()} disabled={busy} className="btn btn-primary !py-2 text-xs">Nashr qilish</button>
          </div>
        </div>
      </Modal>

      {/* Story ko'ruvchi (mavjud funksiya) */}
      {storyIdx !== null && stories.length > 0 && (
        <StoryViewer
          stories={stories.map((s) => ({
            id: s.id, kind: "story", caption: s.caption, mediaUrl: s.mediaUrl, thumbUrl: null, mediaType: "image",
            location: null, music: null, hashtags: [], durationSec: null, views: s.views, likesCount: 0, commentsCount: 0,
            sharesCount: 0, liked: false, saved: false, author: s.author, comments: [], blockHash: null, createdAt: s.createdAt,
          }))}
          index={storyIdx}
          onClose={() => setStoryIdx(null)}
          onIndex={setStoryIdx}
        />
      )}
    </div>
  );
}
