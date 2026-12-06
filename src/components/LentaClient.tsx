"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, Modal, useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { api, formatCount, timeAgo } from "@/lib/client";
import { StoryViewer } from "@/components/FeedClient";
import type { LentaItem } from "@/lib/types";

type PostItem = Extract<LentaItem, { type: "post" }>;
type StoryItem = Extract<LentaItem, { type: "story" }>;
type AvatarItem = Extract<LentaItem, { type: "avatar" }>;

const KINDS = [
  { id: "announcement", label: "E'lon", icon: "bolt" as const, hint: "Qisqa va muhim xabar" },
  { id: "article", label: "Maqola", icon: "layers" as const, hint: "Sarlavha + uzun matn" },
  { id: "feed", label: "Rasm/video", icon: "image" as const, hint: "Media bilan post" },
  { id: "story", label: "Story", icon: "camera" as const, hint: "24 soat turadi" },
];
const EMOJIS = ["❤", "👍", "🔥", "😂", "😮", "🙏", "🎉", "😢"];
const KIND_STYLE: Record<string, { color: string; icon: "bolt" | "layers" | "image" }> = {
  announcement: { color: "#ffb020", icon: "bolt" },
  article: { color: "#3d8bff", icon: "layers" },
  feed: { color: "#14c8a0", icon: "image" },
  short: { color: "#ff5d73", icon: "image" },
};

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

export function LentaClient({ initial }: { initial: LentaItem[] }) {
  const router = useRouter();
  const { user, toast, settings } = useApp();
  const [items, setItems] = useState<LentaItem[]>(initial);
  const [composer, setComposer] = useState(false);
  const [kind, setKind] = useState("announcement");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [media, setMedia] = useState("");
  const [busy, setBusy] = useState(false);
  const [commentsFor, setCommentsFor] = useState<PostItem | null>(null);
  const [commentText, setCommentText] = useState("");
  const [reactionFor, setReactionFor] = useState<string | null>(null);
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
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
    if (kind !== "story" && !text.trim() && !media.trim()) return toast("Matn yoki media kiriting", "err");
    setBusy(true);
    try {
      await api("/api/feed", { method: "POST", body: { kind, title: title.trim() || undefined, caption: text, mediaUrl: media || undefined } });
      toast(kind === "announcement" ? "E'lon lentaga chiqdi" : kind === "article" ? "Maqola joylandi" : kind === "story" ? "Story joylandi" : "Post joylandi", "ok");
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
    setReactionFor(null);
    try {
      await api("/api/interactions", { method: "POST", body: { action: "react_post", targetId: p.id, emoji } });
      setItems((l) => l.map((x) => {
        if (x.type !== "post" || x.id !== p.id) return x;
        const found = x.reactions.find((r) => r.emoji === emoji);
        const next = found
          ? found.count > 1
            ? x.reactions.map((r) => (r.emoji === emoji ? { ...r, count: r.count - 1, mine: false } : r))
            : x.reactions.filter((r) => r.emoji !== emoji)
          : [...x.reactions, { emoji, count: 1, mine: true }];
        return { ...x, reactions: next.sort((a, b) => b.count - a.count) };
      }));
    } catch (e) { toast(e instanceof Error ? e.message : "Reaksiya qo'yilmadi", "err"); }
  }

  async function addComment() {
    if (!commentsFor || !commentText.trim()) return;
    try {
      const res = await api<{ comment: { id: string; body: string; createdAt: string; user: PostItem["author"] } }>("/api/interactions", {
        method: "POST", body: { action: "comment", targetId: commentsFor.id, body: commentText },
      });
      const nc = { id: res.comment.id, body: res.comment.body, createdAt: res.comment.createdAt, user: res.comment.user };
      setItems((l) => l.map((x) => (x.type === "post" && x.id === commentsFor.id ? { ...x, comments: [...x.comments, nc], commentsCount: x.commentsCount + 1 } : x)));
      setCommentsFor((c) => (c ? { ...c, comments: [...c.comments, nc], commentsCount: c.commentsCount + 1 } : c));
      setCommentText("");
    } catch (e) { toast(e instanceof Error ? e.message : "Izoh qo'yilmadi", "err"); }
  }

  async function remove(p: PostItem) {
    try {
      await api("/api/interactions", { method: "POST", body: { action: "delete_post", targetId: p.id } });
      setItems((l) => l.filter((x) => !(x.type === "post" && x.id === p.id)));
      toast("O'chirildi", "ok");
    } catch (e) { toast(e instanceof Error ? e.message : "O'chirilmadi", "err"); }
  }

  async function uploadFile(f: File) {
    try {
      const r = { url: await uploadMedia(f) };
      setMedia(r.url); toast("Media yuklandi", "ok");
    } catch (e) { toast(e instanceof Error ? e.message : "Yuklanmadi", "err"); }
  }

  const toggleOpen = (id: string) =>
    setOpenIds((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="mx-auto w-full max-w-[660px] px-3 py-4 sm:px-4">
      {/* Sarlavha + tez yozish */}
      <header className="mb-3 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-xl font-bold leading-tight">Lenta</h1>
          <p className="truncate text-[11.5px]" style={{ color: "var(--text-dim)" }}>E'lonlar, maqolalar, rasmlar va story'lar — barchasi bir oqimda</p>
        </div>
        <button onClick={() => setComposer(true)} className="btn btn-primary shrink-0 !px-3.5 !py-2 text-[12.5px]">
          <Icon name="plus" size={15} /> Yozish
        </button>
      </header>

      <button onClick={() => setComposer(true)} className="card mb-3 flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:border-[var(--border-strong)]">
        <Avatar name={user?.name ?? ""} src={user?.avatarUrl} size={32} />
        <span className="flex-1 truncate text-[12.5px]" style={{ color: "var(--text-mute)" }}>E'lon, maqola yoki yangilik ulashing…</span>
        <span className="grid h-7 w-7 place-items-center rounded-lg" style={{ background: "color-mix(in srgb,var(--accent) 14%, transparent)", color: "var(--accent)" }}>
          <Icon name="image" size={14} />
        </span>
        <span className="grid h-7 w-7 place-items-center rounded-lg" style={{ background: "color-mix(in srgb,#ffb020 14%, transparent)", color: "#ffb020" }}>
          <Icon name="bolt" size={14} />
        </span>
      </button>

      {/* Story + yangi rasm relsi (ixcham) */}
      {(stories.length > 0 || avatars.length > 0) && (
        <div className="no-bar -mx-1 mb-3 flex gap-2.5 overflow-x-auto px-1 pb-1">
          {stories.map((s, i) => (
            <button key={s.id} onClick={() => setStoryIdx(i)} className="flex w-[62px] shrink-0 flex-col items-center gap-1">
              <Avatar name={s.author.name} src={s.author.avatarUrl} size={54} ring="story" />
              <span className="w-full truncate text-center text-[10px] leading-tight" style={{ color: "var(--text-dim)" }}>{s.author.name.split(" ")[0]}</span>
            </button>
          ))}
          {avatars.map((a) => (
            <button key={a.id} onClick={() => router.push(`/app/u/${a.author.username}`)} className="flex w-[62px] shrink-0 flex-col items-center gap-1">
              <Avatar name={a.author.name} src={a.avatarUrl} size={54} ring="accent" />
              <span className="w-full truncate text-center text-[10px] leading-tight" style={{ color: "var(--accent-2)" }}>yangi rasm</span>
            </button>
          ))}
        </div>
      )}

      {/* Taymlayn */}
      <div className="space-y-3">
        {posts.map((p, idx) => {
          const ks = KIND_STYLE[p.kind] ?? KIND_STYLE.feed!;
          const isOpen = openIds.has(p.id);
          const long = (p.text ?? "").length > 240;
          return (
            <article
              key={p.id}
              data-post-id={p.id}
              className="card overflow-hidden"
              style={{
                animation: settings.motion ? `rise .35s ${Math.min(idx, 6) * 0.04}s both` : undefined,
                borderLeft: p.kind === "announcement" ? `3px solid ${ks.color}` : undefined,
              }}
            >
              <header className="flex items-center gap-2.5 px-3 pt-3">
                <Avatar name={p.author.name} src={p.author.avatarUrl} size={34} verified={p.author.verified} onClick={() => router.push(`/app/u/${p.author.username}`)} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1 truncate text-[12.5px] font-bold leading-tight">
                    <button onClick={() => router.push(`/app/u/${p.author.username}`)} className="truncate hover:underline">{p.author.name}</button>
                    {p.author.premium && <Icon name="sparkle" size={10} style={{ color: "#ffb020" }} />}
                  </p>
                  <p className="truncate text-[10.5px] leading-tight" style={{ color: "var(--text-mute)" }}>
                    {timeAgo(p.createdAt)}{p.location ? ` · ${p.location}` : ""}
                  </p>
                </div>
                <span className="chip shrink-0 !py-0.5 !text-[9.5px]" style={{ color: ks.color, borderColor: `color-mix(in srgb, ${ks.color} 40%, transparent)` }}>
                  <Icon name={ks.icon} size={10} /> {p.kind === "announcement" ? "E'lon" : p.kind === "article" ? "Maqola" : "Post"}
                </span>
                {p.author.id === user?.id && (
                  <button onClick={() => remove(p)} className="btn btn-ghost shrink-0 !px-1.5 !py-1" title="O'chirish">
                    <Icon name="trash" size={14} style={{ color: "var(--danger)" }} />
                  </button>
                )}
              </header>

              <div className="px-3 pb-1 pt-2">
                {p.title && <h2 className="font-display text-[15.5px] font-bold leading-snug">{p.title}</h2>}
                {p.text && (
                  <p className={`mt-1 whitespace-pre-wrap text-[13px] leading-relaxed ${p.kind === "article" ? "text-justify" : ""}`} style={{ color: "var(--text)" }}>
                    {long && !isOpen ? `${p.text.slice(0, 240).trimEnd()}…` : p.text}{" "}
                    {p.hashtags.slice(0, 4).map((h) => (
                      <span key={h} className="font-semibold" style={{ color: "var(--accent)" }}>#{h} </span>
                    ))}
                  </p>
                )}
                {long && (
                  <button onClick={() => toggleOpen(p.id)} className="mt-1 text-[11.5px] font-bold" style={{ color: "var(--accent)" }}>
                    {isOpen ? "Yig'ish ↑" : "Batafsil o'qish ↓"}
                  </button>
                )}
              </div>

              {p.mediaUrl && (
                <div className="mx-3 mb-1 overflow-hidden rounded-xl" style={{ background: "var(--surface-2)" }}>
                  {p.mediaType === "video" ? (
                    <video src={p.mediaUrl} poster={p.thumbUrl ?? undefined} controls playsInline preload="metadata" className="max-h-[340px] w-full object-cover" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.mediaUrl} alt={p.title ?? ""} loading="lazy" className="max-h-[340px] w-full object-cover" />
                  )}
                </div>
              )}

              {/* Statistika + reaksiyalar */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pt-1.5 text-[10.5px]" style={{ color: "var(--text-mute)" }}>
                <span className="flex items-center gap-1"><Icon name="eye" size={12} /> {formatCount(p.views)}</span>
                <span className="flex items-center gap-1"><Icon name="heart" size={12} /> {formatCount(p.likes)}</span>
                <span className="flex items-center gap-1"><Icon name="comment" size={12} /> {formatCount(p.commentsCount)}</span>
                {p.reactions.length > 0 && (
                  <span className="ml-auto flex items-center gap-1">
                    {p.reactions.slice(0, 5).map((r) => (
                      <button key={r.emoji} onClick={() => react(p, r.emoji)} className="rounded-full px-1.5 py-[1px] text-[10.5px] font-semibold transition-transform hover:scale-110" style={{ background: r.mine ? "color-mix(in srgb,var(--accent) 20%, transparent)" : "var(--surface-2)", color: r.mine ? "var(--accent)" : "var(--text-dim)" }}>
                        {r.emoji} {r.count}
                      </button>
                    ))}
                  </span>
                )}
              </div>

              {/* Amallar */}
              <div className="mt-1 flex items-center gap-0.5 border-t px-2 py-1" style={{ borderColor: "var(--border)" }}>
                <button onClick={() => toggleLike(p)} className="btn btn-ghost !px-2.5 !py-1.5" style={{ color: p.liked ? "#ff5d73" : "var(--text-dim)" }} title="Layk">
                  <Icon name="heart" size={17} className={p.liked ? "pop" : undefined} />
                </button>
                <div className="relative">
                  <button onClick={() => setReactionFor(reactionFor === p.id ? null : p.id)} className="btn btn-ghost !px-2.5 !py-1.5" style={{ color: "var(--text-dim)" }} title="Reaksiya">
                    <Icon name="smile" size={17} />
                  </button>
                  {reactionFor === p.id && (
                    <div className="card pop absolute bottom-9 left-0 z-30 flex gap-0.5 p-1">
                      {EMOJIS.map((e) => (
                        <button key={e} onClick={() => react(p, e)} className="rounded-md px-1 py-0.5 text-[15px] transition-transform hover:scale-125">{e}</button>
                      ))}
                    </div>
                  )}
                </div>
                <button onClick={() => setCommentsFor(p)} className="btn btn-ghost !px-2.5 !py-1.5" style={{ color: "var(--text-dim)" }} title="Izohlar">
                  <Icon name="comment" size={17} />
                </button>
                <button
                  onClick={async () => {
                    await api("/api/interactions", { method: "POST", body: { action: "share", targetId: p.id } }).catch(() => undefined);
                    toast("Havola nusxalandi", "ok");
                  }}
                  className="btn btn-ghost !px-2.5 !py-1.5"
                  style={{ color: "var(--text-dim)" }}
                  title="Ulashish"
                >
                  <Icon name="share" size={16} />
                </button>
              </div>

              {p.comments.length > 0 && (
                <div className="space-y-1 border-t px-3 py-2" style={{ borderColor: "var(--border)" }}>
                  {p.comments.slice(0, 2).map((c) => (
                    <p key={c.id} className="truncate text-[11.5px] leading-snug">
                      <b>{c.user.name}</b> <span style={{ color: "var(--text-dim)" }}>{c.body}</span>
                    </p>
                  ))}
                  {p.commentsCount > 2 && (
                    <button onClick={() => setCommentsFor(p)} className="text-[11px] font-semibold" style={{ color: "var(--text-mute)" }}>
                      Barcha {p.commentsCount} izoh
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}

        {!posts.length && (
          <div className="card p-8 text-center">
            <p className="text-[13px] font-bold">Lentada hozircha hech narsa yo'q</p>
            <p className="mt-1 text-[11.5px]" style={{ color: "var(--text-dim)" }}>Birinchi e'lon yoki maqolani siz yozing.</p>
            <button onClick={() => setComposer(true)} className="btn btn-primary mt-3 !py-2 text-[12.5px]">
              <Icon name="plus" size={15} /> Yozish
            </button>
          </div>
        )}
      </div>

      {/* Izohlar */}
      <Modal open={Boolean(commentsFor)} onClose={() => setCommentsFor(null)} title={`${commentsFor?.commentsCount ?? 0} izoh`}>
        {commentsFor && (
          <div className="space-y-3">
            <div className="scroll-thin max-h-72 space-y-2.5 overflow-y-auto pr-1">
              {commentsFor.comments.length === 0 && <p className="py-5 text-center text-[12px]" style={{ color: "var(--text-mute)" }}>Birinchi izohni siz qoldiring</p>}
              {commentsFor.comments.map((c) => (
                <div key={c.id} className="flex gap-2.5">
                  <Avatar name={c.user.name} src={c.user.avatarUrl} size={28} />
                  <div className="min-w-0 flex-1 rounded-2xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
                    <p className="text-[11.5px] font-bold">{c.user.name}</p>
                    <p className="text-[12.5px] leading-snug">{c.body}</p>
                    <p className="mt-0.5 text-[10px]" style={{ color: "var(--text-mute)" }}>{timeAgo(c.createdAt)}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input className="input flex-1 !py-2 text-[13px]" value={commentText} onChange={(e) => setCommentText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addComment()} placeholder="Izoh yozing…" />
              <button onClick={addComment} disabled={!commentText.trim()} className="btn btn-primary !px-3 !py-2">
                <Icon name="send" size={15} />
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Yaratish oynasi */}
      <Modal open={composer} onClose={() => setComposer(false)} title="Lentaga yozish">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {KINDS.map((k) => (
              <button key={k.id} onClick={() => setKind(k.id)} className="rounded-xl px-3 py-2 text-left transition-colors" style={kind === k.id ? { background: "color-mix(in srgb,var(--accent) 12%, transparent)", border: "1px solid var(--accent)" } : { background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                <span className="flex items-center gap-1.5 text-[12px] font-bold">
                  <Icon name={k.icon} size={13} style={{ color: "var(--accent)" }} /> {k.label}
                </span>
                <span className="mt-0.5 block text-[10px]" style={{ color: "var(--text-mute)" }}>{k.hint}</span>
              </button>
            ))}
          </div>
          {(kind === "announcement" || kind === "article") && (
            <input className="input !py-2 text-[13px]" placeholder={kind === "article" ? "Maqola sarlavhasi" : "E'lon sarlavhasi"} value={title} onChange={(e) => setTitle(e.target.value)} />
          )}
          <textarea className={`input resize-none !py-2 text-[13px] ${kind === "article" ? "min-h-[160px]" : "min-h-[84px]"}`} placeholder={kind === "article" ? "Maqola matni…" : kind === "announcement" ? "E'lon matni…" : "Nima yangiliklar?"} value={text} onChange={(e) => setText(e.target.value)} />
          {kind !== "announcement" && (
            <>
              <label className="btn w-full !py-2 text-[12px]">
                <Icon name="clip" size={14} /> Qurilmadan media yuklash
                <input type="file" accept="image/*,video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) uploadFile(f); }} />
              </label>
              <input className="input !py-2 text-[12px]" placeholder="yoki media havolasi (https://…)" value={media} onChange={(e) => setMedia(e.target.value)} />
              {media && (
                <div className="overflow-hidden rounded-xl" style={{ background: "var(--surface-2)" }}>
                  {media.match(/\.(mp4|webm|mov)/i) ? (
                    <video src={media} controls className="max-h-48 w-full object-cover" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={media} alt="" className="max-h-48 w-full object-cover" />
                  )}
                </div>
              )}
            </>
          )}
          <div className="flex justify-end gap-2">
            <button onClick={() => setComposer(false)} className="btn !py-2 text-[12.5px]">Bekor qilish</button>
            <button onClick={publish} disabled={busy} className="btn btn-primary !py-2 text-[12.5px]">
              <Icon name="send" size={14} /> Lentaga joylash
            </button>
          </div>
        </div>
      </Modal>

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
