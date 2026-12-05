"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, Modal, useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { api, formatCount, timeAgo } from "@/lib/client";
import { StoryViewer } from "@/components/FeedClient";
import type { LentaItem } from "@/lib/types";

const KINDS = [
  { id: "announcement", label: "E'lon", icon: "bolt" as const, hint: "Qisqa va muhim xabar — barcha lentasida" },
  { id: "article", label: "Maqola", icon: "layers" as const, hint: "Sarlavha va uzun matn" },
  { id: "feed", label: "Rasm/video", icon: "image" as const, hint: "Media bilan post" },
  { id: "story", label: "Story", icon: "camera" as const, hint: "24 soat turadi, lentada ko'rinadi" },
];
const EMOJIS = ["❤", "👍", "🔥", "😂", "😮", "🙏", "🎉", "😢"];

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
  const [commentsFor, setCommentsFor] = useState<Extract<LentaItem, { type: "post" }> | null>(null);
  const [commentText, setCommentText] = useState("");
  const [reactionFor, setReactionFor] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [storyIdx, setStoryIdx] = useState<number | null>(null);
  const seen = useRef<Set<string>>(new Set());
  const viewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await api<{ items: LentaItem[] }>("/api/feed?kind=lenta");
      setItems(res.items ?? []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const t = setInterval(refresh, 20000);
    return () => clearInterval(t);
  }, [refresh]);

  /* Ko'rishlar soni: post ekranda ko'rinsa +1 (bir marta) */
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const id = (e.target as HTMLElement).dataset.postId;
          if (!id || seen.current.has(id)) continue;
          seen.current.add(id);
          api("/api/interactions", { method: "POST", body: { action: "post_view", targetId: id } })
            .then(() => setItems((list) => list.map((x) => (x.type === "post" && x.id === id ? { ...x, views: x.views + 1 } : x))))
            .catch(() => undefined);
        }
      },
      { threshold: 0.55 },
    );
    document.querySelectorAll("[data-post-id]").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [items]);

  const stories = useMemo(
    () => items.filter((i): i is Extract<LentaItem, { type: "story" }> => i.type === "story"),
    [items],
  );
  const avatars = useMemo(
    () => items.filter((i): i is Extract<LentaItem, { type: "avatar" }> => i.type === "avatar"),
    [items],
  );

  async function publish() {
    if ((kind === "announcement" || kind === "article") && title.trim().length < 3) return toast("Sarlavha kamida 3 belgi bo'lsin", "err");
    if (kind !== "story" && !text.trim() && !media.trim()) return toast("Matn yoki media kiriting", "err");
    setBusy(true);
    try {
      await api("/api/feed", { method: "POST", body: { kind, title: title.trim() || undefined, caption: text, mediaUrl: media || undefined } });
      toast(kind === "announcement" ? "E'lon lentaga chiqdi" : kind === "article" ? "Maqola joylandi" : kind === "story" ? "Story joylandi" : "Post joylandi", "ok");
      setComposer(false);
      setTitle("");
      setText("");
      setMedia("");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Joylanmadi", "err");
    } finally {
      setBusy(false);
    }
  }

  async function toggleLike(p: Extract<LentaItem, { type: "post" }>) {
    setItems((l) => l.map((x) => (x.type === "post" && x.id === p.id ? { ...x, liked: !x.liked, likes: x.likes + (x.liked ? -1 : 1) } : x)));
    await api("/api/interactions", { method: "POST", body: { action: "like", targetId: p.id } }).catch(() => undefined);
  }

  async function react(p: Extract<LentaItem, { type: "post" }>, emoji: string) {
    try {
      await api("/api/interactions", { method: "POST", body: { action: "react_post", targetId: p.id, emoji } });
      setItems((l) =>
        l.map((x) => {
          if (x.type !== "post" || x.id !== p.id) return x;
          const found = x.reactions.find((r) => r.emoji === emoji);
          const next = found
            ? found.count > 1
              ? x.reactions.map((r) => (r.emoji === emoji ? { ...r, count: r.count - 1, mine: false } : r))
              : x.reactions.filter((r) => r.emoji !== emoji)
            : [...x.reactions, { emoji, count: 1, mine: true }];
          return { ...x, reactions: next.sort((a, b) => b.count - a.count) };
        }),
      );
      setReactionFor(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Reaksiya qo'yilmadi", "err");
    }
  }

  async function addComment() {
    if (!commentsFor || !commentText.trim()) return;
    try {
      const res = await api<{ comment: { id: string; body: string; createdAt: string; user: { id: string; name: string; username: string; avatarUrl: string | null; verified: boolean; premium: boolean; status: string } } }>(
        "/api/interactions",
        { method: "POST", body: { action: "comment", targetId: commentsFor.id, body: commentText } },
      );
      setItems((l) =>
        l.map((x) =>
          x.type === "post" && x.id === commentsFor.id
            ? { ...x, comments: [...x.comments, { id: res.comment.id, body: res.comment.body, createdAt: res.comment.createdAt, user: res.comment.user }], commentsCount: x.commentsCount + 1 }
            : x,
        ),
      );
      setCommentsFor((c) => (c ? { ...c, comments: [...c.comments, { id: res.comment.id, body: res.comment.body, createdAt: res.comment.createdAt, user: res.comment.user }], commentsCount: c.commentsCount + 1 } : c));
      setCommentText("");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Izoh qo'yilmadi", "err");
    }
  }

  async function remove(p: Extract<LentaItem, { type: "post" }>) {
    try {
      await api("/api/interactions", { method: "POST", body: { action: "delete_post", targetId: p.id } });
      setItems((l) => l.filter((x) => !(x.type === "post" && x.id === p.id)));
      toast("O'chirildi", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "O'chirilmadi", "err");
    }
  }

  async function uploadFile(f: File) {
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result).split(",")[1] ?? "");
        fr.onerror = () => reject(new Error("o'qilmadi"));
        fr.readAsDataURL(f);
      });
      const res = await api<{ url: string }>("/api/media", { method: "POST", body: { filename: f.name, contentType: f.type, data } });
      setMedia(res.url);
      toast("Media yuklandi", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Yuklanmadi", "err");
    }
  }

  const kindMeta = (k: string) => KINDS.find((x) => x.id === k) ?? KINDS[0]!;

  return (
    <div className="mx-auto w-full max-w-2xl px-3 py-4 lg:px-6">
      <header className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">Lenta</h1>
          <p className="mt-0.5 text-[12.5px]" style={{ color: "var(--text-dim)" }}>
            Barcha foydalanuvchilarning e'lonlari, maqolalari, rasmlari va story'lari bir joyda
          </p>
        </div>
        <button onClick={() => setComposer(true)} className="btn btn-primary shrink-0 !py-2 text-[12.5px]">
          <Icon name="plus" size={15} /> Yozish
        </button>
      </header>

      {/* Story va yangi rasm qo'yganlar */}
      {(stories.length > 0 || avatars.length > 0) && (
        <div className="card mb-4 p-3">
          <div className="no-bar flex gap-3 overflow-x-auto">
            {stories.map((s, i) => (
              <button key={s.id} onClick={() => setStoryIdx(i)} className="flex w-[68px] shrink-0 flex-col items-center gap-1">
                <Avatar name={s.author.name} src={s.author.avatarUrl} size={58} ring="story" />
                <span className="w-full truncate text-center text-[10.5px]" style={{ color: "var(--text-dim)" }}>{s.author.name.split(" ")[0]}</span>
                <span className="text-[9px]" style={{ color: "var(--accent)" }}>story</span>
              </button>
            ))}
            {avatars.map((a) => (
              <button key={a.id} onClick={() => router.push(`/app/u/${a.author.username}`)} className="flex w-[68px] shrink-0 flex-col items-center gap-1">
                <Avatar name={a.author.name} src={a.avatarUrl} size={58} ring="accent" />
                <span className="w-full truncate text-center text-[10.5px]" style={{ color: "var(--text-dim)" }}>{a.author.name.split(" ")[0]}</span>
                <span className="text-[9px]" style={{ color: "var(--accent-2)" }}>yangi rasm</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Taymlayn */}
      <div className="space-y-4">
        {items
          .filter((i) => i.type === "post")
          .map((raw, idx) => {
            const p = raw as Extract<LentaItem, { type: "post" }>;
            const meta = kindMeta(p.kind);
            const isLong = (p.text ?? "").length > 260;
            const isOpen = expanded.has(p.id);
            return (
              <article key={p.id} data-post-id={p.id} className="card overflow-hidden" style={{ animation: settings.motion ? `rise .4s ${Math.min(idx, 6) * 0.04}s both` : undefined }}>
                <header className="flex items-center gap-2.5 px-3.5 pt-3.5">
                  <Avatar name={p.author.name} src={p.author.avatarUrl} size={38} verified={p.author.verified} onClick={() => router.push(`/app/u/${p.author.username}`)} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-[13px] font-bold">
                      <button onClick={() => router.push(`/app/u/${p.author.username}`)} className="truncate hover:underline">{p.author.name}</button>
                      {p.author.premium && <Icon name="sparkle" size={11} style={{ color: "#ffb020" }} />}
                    </p>
                    <p className="flex items-center gap-1.5 truncate text-[10.5px]" style={{ color: "var(--text-mute)" }}>
                      {timeAgo(p.createdAt)}
                      {p.location && <span>· {p.location}</span>}
                    </p>
                  </div>
                  <span className="chip shrink-0 !py-0.5 !text-[9.5px]" style={{ color: "var(--accent)", borderColor: "color-mix(in srgb,var(--accent) 35%, transparent)" }}>
                    <Icon name={meta.icon} size={10} /> {meta.label}
                  </span>
                  {p.author.id === user?.id && (
                    <button onClick={() => remove(p)} className="btn btn-ghost shrink-0 !px-1.5" title="O'chirish">
                      <Icon name="trash" size={15} style={{ color: "var(--danger)" }} />
                    </button>
                  )}
                </header>

                <div className="px-3.5 pb-2 pt-2.5">
                  {p.title && (
                    <h2 className={`font-display font-bold leading-snug ${p.kind === "article" ? "text-lg" : "text-[15px]"}`}>{p.title}</h2>
                  )}
                  {p.text && (
                    <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-relaxed" style={{ color: "var(--text)" }}>
                      {isLong && !isOpen ? `${p.text.slice(0, 260)}…` : p.text}{" "}
                      {p.hashtags.map((h) => (
                        <span key={h} className="font-semibold" style={{ color: "var(--accent)" }}>#{h}</span>
                      ))}
                    </p>
                  )}
                  {isLong && (
                    <button
                      onClick={() => setExpanded((s) => { const n = new Set(s); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n; })}
                      className="mt-1 text-[12px] font-bold"
                      style={{ color: "var(--accent)" }}
                    >
                      {isOpen ? "Yig'ish" : "Batafsil o'qish"}
                    </button>
                  )}
                </div>

                {p.mediaUrl && (
                  <div className="bg-black/30">
                    {p.mediaType === "video" ? (
                      <video src={p.mediaUrl} poster={p.thumbUrl ?? undefined} controls playsInline className="max-h-[520px] w-full object-cover" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.mediaUrl} alt={p.title ?? ""} loading="lazy" className="max-h-[520px] w-full object-cover" />
                    )}
                  </div>
                )}

                <div className="flex items-center gap-3 px-3.5 pt-2 text-[11.5px]" style={{ color: "var(--text-mute)" }}>
                  <span className="flex items-center gap-1" title="Ko'rishlar">
                    <Icon name="eye" size={13} /> {formatCount(p.views)}
                  </span>
                  <span className="flex items-center gap-1">
                    <Icon name="heart" size={13} /> {formatCount(p.likes)}
                  </span>
                  <span className="flex items-center gap-1">
                    <Icon name="comment" size={13} /> {formatCount(p.commentsCount)}
                  </span>
                  {p.reactions.length > 0 && (
                    <span className="ml-auto flex items-center gap-1">
                      {p.reactions.slice(0, 4).map((r) => (
                        <span key={r.emoji} className="rounded-full px-1.5 py-0.5 text-[10.5px]" style={{ background: r.mine ? "color-mix(in srgb,var(--accent) 20%, transparent)" : "var(--surface-2)", color: r.mine ? "var(--accent)" : "var(--text-dim)" }}>
                          {r.emoji} {r.count}
                        </span>
                      ))}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 px-2 py-2">
                  <button onClick={() => toggleLike(p)} className="btn btn-ghost !px-2.5" style={{ color: p.liked ? "#ff5d73" : "var(--text-dim)" }}>
                    <Icon name="heart" size={19} className={p.liked ? "pop" : undefined} />
                  </button>
                  <div className="relative">
                    <button onClick={() => setReactionFor(reactionFor === p.id ? null : p.id)} className="btn btn-ghost !px-2.5" style={{ color: "var(--text-dim)" }}>
                      <Icon name="smile" size={19} />
                    </button>
                    {reactionFor === p.id && (
                      <div className="card pop absolute bottom-11 left-0 z-20 flex gap-0.5 p-1.5">
                        {EMOJIS.map((e) => (
                          <button key={e} onClick={() => react(p, e)} className="rounded-lg px-1.5 py-1 text-base transition-transform hover:scale-125">{e}</button>
                        ))}
                      </div>
                    )}
                  </div>
                  <button onClick={() => setCommentsFor(p)} className="btn btn-ghost !px-2.5" style={{ color: "var(--text-dim)" }}>
                    <Icon name="comment" size={19} />
                  </button>
                  <button
                    onClick={async () => {
                      await api("/api/interactions", { method: "POST", body: { action: "share", targetId: p.id } }).catch(() => undefined);
                      toast("Havola nusxalandi", "ok");
                    }}
                    className="btn btn-ghost ml-auto !px-2.5"
                    style={{ color: "var(--text-dim)" }}
                  >
                    <Icon name="share" size={18} />
                  </button>
                </div>

                {p.comments.length > 0 && (
                  <div className="space-y-1.5 border-t px-3.5 py-2.5" style={{ borderColor: "var(--border)" }}>
                    {p.comments.slice(0, 2).map((c) => (
                      <p key={c.id} className="text-[12.5px]">
                        <b>{c.user.name}</b> <span style={{ color: "var(--text-dim)" }}>{c.body}</span>
                      </p>
                    ))}
                    {p.commentsCount > 2 && (
                      <button onClick={() => setCommentsFor(p)} className="text-[11.5px] font-semibold" style={{ color: "var(--text-mute)" }}>
                        Barcha {p.commentsCount} izohni ko'rish
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}

        {items.filter((i) => i.type === "post").length === 0 && (
          <div className="card p-10 text-center">
            <p className="text-sm font-bold">Lentada hozircha hech narsa yo'q</p>
            <p className="mt-1 text-[12px]" style={{ color: "var(--text-dim)" }}>Birinchi e'lon yoki maqolani siz yozing.</p>
            <button onClick={() => setComposer(true)} className="btn btn-primary mt-3">
              <Icon name="plus" size={15} /> Yozish
            </button>
          </div>
        )}
      </div>

      {/* IZOHlar */}
      <Modal open={Boolean(commentsFor)} onClose={() => setCommentsFor(null)} title={`${commentsFor?.commentsCount ?? 0} izoh`}>
        {commentsFor && (
          <div className="space-y-3">
            <div className="scroll-thin max-h-72 space-y-2.5 overflow-y-auto pr-1">
              {commentsFor.comments.length === 0 && <p className="py-5 text-center text-[12px]" style={{ color: "var(--text-mute)" }}>Birinchi izohni siz qoldiring</p>}
              {commentsFor.comments.map((c) => (
                <div key={c.id} className="flex gap-2.5">
                  <Avatar name={c.user.name} src={c.user.avatarUrl} size={30} />
                  <div className="min-w-0 flex-1 rounded-2xl px-3 py-2" style={{ background: "var(--surface-2)" }}>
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

      {/* YARATISH */}
      <Modal open={composer} onClose={() => setComposer(false)} title="Lentaga yozish">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {KINDS.map((k) => (
              <button key={k.id} onClick={() => setKind(k.id)} className="rounded-xl px-3 py-2.5 text-left" style={kind === k.id ? { background: "color-mix(in srgb,var(--accent) 14%, transparent)", border: "1px solid var(--accent)" } : { background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                <span className="flex items-center gap-1.5 text-[12.5px] font-bold">
                  <Icon name={k.icon} size={14} style={{ color: "var(--accent)" }} /> {k.label}
                </span>
                <span className="mt-0.5 block text-[10.5px]" style={{ color: "var(--text-mute)" }}>{k.hint}</span>
              </button>
            ))}
          </div>

          {(kind === "announcement" || kind === "article") && (
            <input className="input" placeholder={kind === "article" ? "Maqola sarlavhasi" : "E'lon sarlavhasi"} value={title} onChange={(e) => setTitle(e.target.value)} />
          )}

          <textarea
            className={`input resize-none ${kind === "article" ? "min-h-[180px]" : "min-h-[90px]"}`}
            placeholder={kind === "article" ? "Maqola matnini yozing… (uzun matn 'Batafsil' ostida ochiladi)" : kind === "announcement" ? "E'lon matni…" : "Nima yangiliklar?"}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />

          {kind !== "announcement" && (
            <>
              <label className="btn w-full !py-2 text-[12.5px]">
                <Icon name="clip" size={15} /> Qurilmadan media yuklash
                <input type="file" accept="image/*,video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) uploadFile(f); }} />
              </label>
              <input className="input" placeholder="yoki media havolasi (https://…)" value={media} onChange={(e) => setMedia(e.target.value)} />
              {media && (
                <div className="overflow-hidden rounded-xl" style={{ background: "var(--surface-2)" }}>
                  {media.match(/\.(mp4|webm|mov)/i) ? <video src={media} controls className="max-h-56 w-full object-cover" /> : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={media} alt="" className="max-h-56 w-full object-cover" />
                  )}
                </div>
              )}
            </>
          )}

          <div className="flex justify-end gap-2">
            <button onClick={() => setComposer(false)} className="btn">Bekor qilish</button>
            <button onClick={publish} disabled={busy} className="btn btn-primary">
              <Icon name="send" size={15} /> Lentaga joylash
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
