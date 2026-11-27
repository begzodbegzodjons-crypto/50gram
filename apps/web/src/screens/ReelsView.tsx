import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronUp,
  Heart,
  MessageCircle,
  Music2,
  PlayCircle,
  Plus,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ID } from '@50gram/shared';
import { useApp } from '@/store/AppContext';
import { formatCompactNumber } from '@/lib/format';
import { SAMPLE_VIDEOS } from '@/lib/media';
import { Avatar, EmptyState, IconButton, Modal, Spinner } from '@/components/common';
import { CommentDrawer } from '@/components/CommentDrawer';

export function ReelsView() {
  const { reels, users, loading, toggleReelLike, createReel, toast } = useApp();
  const navigate = useNavigate();
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef<Array<HTMLVideoElement | null>>([]);
  const lastWheel = useRef(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [commentsId, setCommentsId] = useState<ID | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [videoUrl, setVideoUrl] = useState(SAMPLE_VIDEOS[0]!);
  const [caption, setCaption] = useState('');
  const [music, setMusic] = useState('');
  const [saving, setSaving] = useState(false);

  const goTo = useCallback(
    (index: number) => {
      const stage = stageRef.current;
      if (!stage || index < 0 || index >= reels.length) return;
      stage.scrollTo({ top: index * stage.clientHeight, behavior: 'smooth' });
      setActiveIndex(index);
    },
    [reels.length],
  );

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < 8) return;
      event.preventDefault();
      const now = Date.now();
      if (now - lastWheel.current < 480) return;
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

  const share = async (reelId: string) => {
    const url = `${window.location.origin}/reels?reel=${reelId}`;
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
    if (!videoUrl || !caption.trim() || saving) return;
    setSaving(true);
    try {
      await createReel({ videoUrl, caption: caption.trim(), music: music.trim() || undefined });
      setCaption('');
      setMusic('');
      setCreateOpen(false);
      setActiveIndex(0);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Reel nashr qilinmadi', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !reels.length) return <Spinner large label="Reels yuklanmoqda" />;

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
          setActiveIndex(Math.round(stage.scrollTop / stage.clientHeight));
        }}
      >
        {reels.map((reel, index) => {
          const author = reel.user ?? users[reel.userId];
          return (
            <section className="reel-card" key={reel.id} aria-label={reel.caption}>
              <video
                ref={(element) => { videoRefs.current[index] = element; }}
                src={reel.videoUrl}
                autoPlay={index === 0}
                muted={muted}
                loop
                playsInline
                preload="metadata"
              />
              <div className="reel-shade" />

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
                  <button type="button" className="icon-btn" onClick={() => void share(reel.id)} aria-label="Ulashish">
                    <Send size={21} />
                  </button>
                  <span>Ulashish</span>
                </div>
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
                <button type="button" className="reel-user" onClick={() => navigate(`/u/${reel.userId}`)}>
                  <Avatar src={author?.avatarUrl} name={author?.displayName ?? 'Foydalanuvchi'} size="sm" />
                  @{author?.username ?? 'user'}
                </button>
                <p>{reel.caption}</p>
                <div className="reel-music"><Music2 size={13} /> {reel.music ?? 'Original sound'}</div>
              </div>
            </section>
          );
        })}
      </div>

      <div className="reels-hint">
        <strong style={{ display: 'block', marginBottom: 6 }}>Reels</strong>
        Yuqoriga / pastga o'tish uchun g'ildirak yoki ↑ ↓ tugmalari.
      </div>

      <div className="reel-nav">
        <IconButton label="Oldingi reel" onClick={() => goTo(activeIndex - 1)} disabled={activeIndex === 0}>
          <ChevronUp size={19} />
        </IconButton>
        <span className="tiny muted" style={{ padding: '0 6px' }}>{activeIndex + 1}/{reels.length}</span>
        <IconButton label="Keyingi reel" onClick={() => goTo(activeIndex + 1)} disabled={activeIndex >= reels.length - 1}>
          <ChevronDown size={19} />
        </IconButton>
        <IconButton label="Yangi reel yaratish" onClick={() => setCreateOpen(true)}>
          <Plus size={19} />
        </IconButton>
      </div>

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
        description="Qisqa video va tavsif qo'shing"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setCreateOpen(false)}>Bekor qilish</button>
            <button type="button" className="btn btn-primary" onClick={submitReel} disabled={!caption.trim() || saving}>
              Nashr qilish
            </button>
          </>
        }
      >
        <div className="stack">
          <div className="field">
            <span className="field-label">Video tanlang</span>
            <div className="stack-sm">
              {SAMPLE_VIDEOS.slice(0, 4).map((url) => (
                <button
                  type="button"
                  key={url}
                  className={`chip ${videoUrl === url ? 'active' : ''}`}
                  onClick={() => setVideoUrl(url)}
                  style={{ justifyContent: 'flex-start' }}
                >
                  <PlayCircle size={14} /> Video {SAMPLE_VIDEOS.indexOf(url) + 1}
                </button>
              ))}
            </div>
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
