import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Heart,
  MessageCircle,
  Music2,
  PlayCircle,
  Plus,
  RefreshCw,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ID, Reel } from '@50gram/shared';
import { useApp } from '@/store/AppContext';
import { formatCompactNumber } from '@/lib/format';
import { Avatar, EmptyState, IconButton, Modal, Spinner } from '@/components/common';
import { CommentDrawer } from '@/components/CommentDrawer';

const PLATFORM_LABEL: Record<string, string> = {
  youtube: 'YouTube Shorts',
  instagram: 'Instagram Reels',
  facebook: 'Facebook Reels',
  local: '50gram',
};

function embedSrc(reel: Reel, muted: boolean): string {
  const url = reel.embedUrl ?? reel.videoUrl;
  if (reel.source !== 'youtube') return url;
  const id = url.match(/(?:embed\/|watch\?v=)([A-Za-z0-9_-]{11})/)?.[1] ?? '';
  const params = new URLSearchParams({
    autoplay: '1',
    mute: muted ? '1' : '0',
    playsinline: '1',
    rel: '0',
    modestbranding: '1',
    ...(id ? { loop: '1', playlist: id } : {}),
  });
  return `${url}${url.includes('?') ? '&' : '?'}${params.toString()}`;
}

export function ReelsView() {
  const {
    reels,
    users,
    loading,
    toggleReelLike,
    createReel,
    loadMoreReels,
    refreshReels,
    upload,
    toast,
  } = useApp();
  const navigate = useNavigate();
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef<Array<HTMLVideoElement | null>>([]);
  const lastWheel = useRef(0);
  const loadingRef = useRef(false);
  const pendingIndex = useRef<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  // Reels doim ovoz bilan ochiladi; foydalanuvchi ixtiyoriy ravishda o'chirishi mumkin.
  const [muted, setMuted] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [commentsId, setCommentsId] = useState<ID | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [caption, setCaption] = useState('');
  const [music, setMusic] = useState('');
  const [saving, setSaving] = useState(false);

  const loadMore = useCallback(async (): Promise<boolean> => {
    if (loadingRef.current) return false;
    loadingRef.current = true;
    setLoadingMore(true);
    try {
      return await loadMoreReels();
    } finally {
      loadingRef.current = false;
      setLoadingMore(false);
    }
  }, [loadMoreReels]);

  const scrollToIndex = useCallback(
    (index: number) => {
      const stage = stageRef.current;
      if (!stage || index < 0 || index >= reels.length) return;
      stage.scrollTo({ top: index * stage.clientHeight, behavior: 'smooth' });
      setActiveIndex(index);
    },
    [reels.length],
  );

  const goTo = useCallback(
    (index: number) => {
      if (index < 0) return;
      if (index >= reels.length) {
        pendingIndex.current = index;
        void loadMore();
        return;
      }
      scrollToIndex(index);
    },
    [loadMore, reels.length, scrollToIndex],
  );

  // Har safar bo'limga kirganda lentani yangi tartibda qayta ochamiz.
  const enteredRef = useRef(false);
  useEffect(() => {
    if (enteredRef.current) return;
    enteredRef.current = true;
    void refreshReels();
  }, [refreshReels]);

  // Brauzer autoplay-ni bloklagan bo'lsa, ilk tegishda ovoz bilan davom etamiz.
  useEffect(() => {
    const unlock = () => {
      const video = videoRefs.current[activeIndex];
      if (!video) return;
      video.muted = false;
      void video.play().catch(() => undefined);
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, [activeIndex]);

  // Yangi sahifa kelganda kutib turgan o'ringa o'tamiz — lenta hech tugamaydi.
  useEffect(() => {
    if (pendingIndex.current === null) return;
    const target = pendingIndex.current;
    if (target < reels.length) {
      pendingIndex.current = null;
      scrollToIndex(target);
    }
  }, [reels.length, scrollToIndex]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < 8) return;
      event.preventDefault();
      const now = Date.now();
      if (now - lastWheel.current < 380) return;
      lastWheel.current = now;
      goTo(activeIndex + (event.deltaY > 0 ? 1 : -1));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [activeIndex, goTo]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown') { event.preventDefault(); goTo(activeIndex + 1); }
      if (event.key === 'ArrowUp') { event.preventDefault(); goTo(activeIndex - 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, goTo]);

  useEffect(() => {
    videoRefs.current.forEach((video, index) => {
      if (!video) return;
      video.muted = muted;
      if (index === activeIndex) void video.play().catch(() => undefined);
      else video.pause();
    });
  }, [activeIndex, muted, reels.length]);

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshReels();
      stageRef.current?.scrollTo({ top: 0 });
      setActiveIndex(0);
    } finally {
      setRefreshing(false);
    }
  };

  const share = async (reel: Reel) => {
    const url = reel.pageUrl || `${window.location.origin}/reels?reel=${reel.id}`;
    try {
      if (navigator.share) await navigator.share({ title: '50gram Reels', url });
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        toast('Havola nusxalandi', 'success');
      }
    } catch {
      /* dismissed */
    }
  };

  const submitReel = async () => {
    if (!videoFile || !caption.trim() || saving) return;
    setSaving(true);
    try {
      const stored = await upload(videoFile);
      await createReel({
        videoUrl: stored.url,
        caption: caption.trim(),
        music: music.trim() || undefined,
      });
      setVideoFile(null);
      setCaption('');
      setMusic('');
      setCreateOpen(false);
      await refreshReels();
      stageRef.current?.scrollTo({ top: 0 });
      setActiveIndex(0);
      toast('Video 50gram serveriga saqlandi 🎬', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Reel nashr qilinmadi', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !reels.length) return <Spinner large label="Trend reels yuklanmoqda" />;

  if (!reels.length) {
    return (
      <EmptyState
        icon={<PlayCircle size={28} />}
        title="Hali reels yo'q"
        description="Birinchi qisqa videoni nashr qiling."
        action={<button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>Reel yaratish</button>}
      />
    );
  }

  return (
    <div className="reels-page">
      <div
        className="reels-stage"
        ref={stageRef}
        onScroll={(event) => {
          const stage = event.currentTarget;
          const index = Math.round(stage.scrollTop / stage.clientHeight);
          setActiveIndex(index);
          if (index >= reels.length - 2) void loadMore();
        }}
      >
        {reels.map((reel, index) => {
          const author = reel.user ?? users[reel.userId];
          const isEmbed = reel.source !== 'local' && Boolean(reel.embedUrl);
          const authorName = reel.authorName ?? author?.displayName ?? '50gram';
          const handle = reel.authorName
            ? String(reel.authorName).replace(/^@/, '')
            : author?.username ?? 'user';
          return (
            <section className="reel-card" key={`${reel.id}-${index}`} aria-label={reel.caption}>
              {isEmbed ? (
                index === activeIndex ? (
                  <iframe
                    className="reel-embed"
                    src={embedSrc(reel, muted)}
                    title={reel.caption || 'Trend reel'}
                    allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                ) : (
                  <button
                    type="button"
                    className="reel-embed-poster"
                    onClick={() => goTo(index)}
                    aria-label={`${reel.caption || 'Reel'} ni ko'rish`}
                  >
                    {reel.posterUrl ? <img src={reel.posterUrl} alt="" loading="lazy" /> : null}
                    <span className="reel-play"><PlayCircle size={54} /></span>
                  </button>
                )
              ) : (
                <video
                  ref={(element) => { videoRefs.current[index] = element; }}
                  src={reel.videoUrl}
                  autoPlay={index === 0}
                  muted={muted}
                  loop
                  playsInline
                  preload={index <= 1 ? 'auto' : 'metadata'}
                />
              )}
              <div className="reel-shade" />
              <div className="reel-source-badge">
                {PLATFORM_LABEL[reel.source ?? 'local'] ?? '50gram'}
                <span>· trend</span>
              </div>

              <div className="reel-rail">
                <div className="reel-action">
                  <button
                    type="button"
                    className={`icon-btn ${reel.likedByMe ? 'active' : ''}`}
                    onClick={() => void toggleReelLike(reel.id)}
                    aria-label={reel.likedByMe ? 'Yoqtirishni olib tashlash' : 'Yoqtirish'}
                  >
                    <Heart size={23} fill={reel.likedByMe ? 'currentColor' : 'none'} />
                  </button>
                  <span>{formatCompactNumber(reel.likesCount)}</span>
                </div>
                <div className="reel-action">
                  <button type="button" className="icon-btn" onClick={() => setCommentsId(reel.id)} aria-label="Izohlar">
                    <MessageCircle size={23} />
                  </button>
                  <span>{formatCompactNumber(reel.commentsCount)}</span>
                </div>
                <div className="reel-action">
                  <button type="button" className="icon-btn" onClick={() => void share(reel)} aria-label="Ulashish">
                    <Send size={21} />
                  </button>
                  <span>Ulashish</span>
                </div>
                {!isEmbed ? (
                  <div className="reel-action">
                    <button
                      type="button"
                      className={`icon-btn ${muted ? '' : 'active'}`}
                      onClick={() => setMuted(!muted)}
                      aria-label={muted ? 'Ovozni yoqish' : "Ovozni o'chirish"}
                    >
                      {muted ? <VolumeX size={21} /> : <Volume2 size={21} />}
                    </button>
                    <span>Ovoz</span>
                  </div>
                ) : null}
                <div className="reel-action">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => toast(`🎵 ${reel.music ?? 'Original sound'}`)}
                    aria-label="Musiqa"
                  >
                    <Music2 size={21} />
                  </button>
                  <span>Musiqa</span>
                </div>
              </div>

              <div className="reel-info">
                {isEmbed && reel.pageUrl ? (
                  <a className="reel-user" href={reel.pageUrl} target="_blank" rel="noreferrer">
                    <Avatar src={author?.avatarUrl} name={authorName} size="sm" />
                    @{handle}
                    <ExternalLink size={11} />
                  </a>
                ) : (
                  <button
                    type="button"
                    className="reel-user"
                    onClick={() => navigate(`/u/${reel.userId}`)}
                  >
                    <Avatar src={author?.avatarUrl} name={authorName} size="sm" />
                    @{handle}
                  </button>
                )}
                <p>{reel.caption}</p>
                <div className="reel-meta">
                  <span><Music2 size={13} /> {reel.music ?? 'Original sound'}</span>
                  <span>{formatCompactNumber(reel.viewsCount)} ko'rish</span>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      <div className="reels-hint">
        <strong style={{ display: 'block', marginBottom: 6 }}>Trend Reels</strong>
        Ochiq platformalar va 50gram videolari aralash, har safar boshqacha tartibda.
        Pastga o'taverganida yangilari qo'shiladi.
      </div>

      <div className="reel-nav">
        <IconButton label="Oldingi reel" onClick={() => goTo(activeIndex - 1)} disabled={activeIndex === 0}>
          <ChevronUp size={19} />
        </IconButton>
        <span className="tiny muted" style={{ padding: '0 6px' }}>
          {activeIndex + 1}/{reels.length}
        </span>
        <IconButton label="Keyingi reel" onClick={() => goTo(activeIndex + 1)}>
          <ChevronDown size={19} />
        </IconButton>
        <IconButton label="Yangi random tartib" onClick={() => void refresh()} disabled={refreshing}>
          <RefreshCw size={18} className={refreshing ? 'spin' : ''} />
        </IconButton>
        <IconButton label="Yangi reel yaratish" onClick={() => setCreateOpen(true)}>
          <Plus size={19} />
        </IconButton>
      </div>
      {loadingMore ? <div className="reel-loading">Yangi reellar yuklanmoqda…</div> : null}

      <CommentDrawer
        open={commentsId !== null}
        onClose={() => setCommentsId(null)}
        entityId={commentsId}
        kind="reel"
        title="Reel izohlari"
      />

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Yangi reel"
        description="Video 50gram serverida saqlanadi va trendlarga aralashadi"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setCreateOpen(false)}>Bekor qilish</button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void submitReel()}
              disabled={!caption.trim() || !videoFile || saving}
            >
              {saving ? 'Saqlanmoqda…' : 'Nashr qilish'}
            </button>
          </>
        }
      >
        <div className="stack">
          <div className="field">
            <label className="field-label" htmlFor="reel-file">Video fayl</label>
            <input
              id="reel-file"
              className="input"
              type="file"
              accept="video/*"
              onChange={(event) => setVideoFile(event.target.files?.[0] ?? null)}
            />
            <span className="tiny muted">MP4/WebM · 50MB gacha · 50gram R2 serverida saqlanadi</span>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="reel-caption">Tavsif</label>
            <textarea id="reel-caption" className="textarea" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Reel haqida yozing..." maxLength={500} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="reel-music">Musiqa (ixtiyoriy)</label>
            <input id="reel-music" className="input" value={music} onChange={(e) => setMusic(e.target.value)} placeholder="Masalan: Original sound" />
          </div>
        </div>
      </Modal>
    </div>
  );
}
