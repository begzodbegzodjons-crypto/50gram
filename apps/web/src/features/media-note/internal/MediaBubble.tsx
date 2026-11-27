import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Download, FileText, Pause, Play } from 'lucide-react';
import type { BlobRef, MediaAttachment } from '@50gram/shared';
import { formatDuration } from './format';

export interface MediaBubbleProps {
  attachment: MediaAttachment;
  resolveBlob: (ref: BlobRef) => Promise<Blob | null>;
  onDownload?: (attachment: MediaAttachment) => void;
  compact?: boolean;
}

const rootStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  maxWidth: '100%',
};

const placeholderStyle: CSSProperties = {
  padding: '10px 14px',
  borderRadius: 12,
  background: 'rgba(127, 127, 127, 0.14)',
  fontSize: 12,
};

const mediaStyle: CSSProperties = {
  display: 'block',
  borderRadius: 12,
  maxWidth: '100%',
  background: '#000',
};

const voiceStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 12px',
  borderRadius: 20,
  background: 'rgba(139, 92, 246, 0.14)',
  minWidth: 190,
};

const controlStyle: CSSProperties = {
  display: 'grid',
  placeItems: 'center',
  flex: '0 0 auto',
  width: 30,
  height: 30,
  borderRadius: '50%',
  border: 'none',
  color: '#fff',
  background: 'var(--primary)',
  cursor: 'pointer',
};

const trackStyle: CSSProperties = {
  position: 'relative',
  flex: '1 1 auto',
  height: 4,
  minWidth: 60,
  borderRadius: 4,
  overflow: 'hidden',
  background: 'rgba(255, 255, 255, 0.18)',
};

const trackFillStyle: CSSProperties = {
  height: '100%',
  borderRadius: 4,
  background: 'var(--primary)',
  transition: 'width 200ms linear',
};

const timeStyle: CSSProperties = {
  fontSize: 11,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  opacity: 0.8,
};

const ringStyle: CSSProperties = {
  position: 'relative',
  display: 'grid',
  placeItems: 'center',
  flex: '0 0 auto',
  borderRadius: '50%',
  padding: 3,
};

const innerStyle: CSSProperties = {
  position: 'relative',
  borderRadius: '50%',
  overflow: 'hidden',
  background: '#000',
};

const overlayStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'grid',
  placeItems: 'center',
  border: 'none',
  background: 'rgba(0, 0, 0, 0.2)',
  color: '#fff',
  cursor: 'pointer',
};

const chipStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  maxWidth: '100%',
  padding: '8px 12px',
  borderRadius: 12,
  border: '1px solid rgba(139, 92, 246, 0.3)',
  background: 'rgba(139, 92, 246, 0.1)',
  color: 'inherit',
  cursor: 'pointer',
};

const chipNameStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontSize: 13,
};

function progressPercent(currentMs: number, totalMs: number): number {
  return totalMs > 0 ? Math.min(100, Math.max(0, (currentMs / totalMs) * 100)) : 0;
}

interface PlayableProps {
  attachment: MediaAttachment;
  url: string;
  compact: boolean;
}

function VoiceNote({ attachment, url, compact }: PlayableProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [durationMs, setDurationMs] = useState(attachment.durationMs ?? 0);

  useEffect(() => {
    setPlaying(false);
    setCurrentMs(0);
    setDurationMs(attachment.durationMs ?? 0);
  }, [attachment.ref.id, attachment.durationMs]);

  const toggle = (): void => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().then(
        () => setPlaying(true),
        () => setPlaying(false),
      );
    } else {
      audio.pause();
      setPlaying(false);
    }
  };

  const total = durationMs > 0 ? durationMs : (attachment.durationMs ?? 0);
  const progress = progressPercent(currentMs, total);

  return (
    <div style={{ ...voiceStyle, minWidth: compact ? 160 : 190 }}>
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        style={{ display: 'none' }}
        onTimeUpdate={(event) => setCurrentMs(event.currentTarget.currentTime * 1000)}
        onLoadedMetadata={(event) => {
          const value = event.currentTarget.duration;
          if (Number.isFinite(value)) setDurationMs(value * 1000);
        }}
        onEnded={() => {
          setPlaying(false);
          setCurrentMs(0);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <button type="button" onClick={toggle} aria-label={playing ? 'Pauza' : 'Ijro etish'} style={controlStyle}>
        {playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <div
        style={trackStyle}
        role="progressbar"
        aria-label="Ovoz vaqti"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
      >
        <div style={{ ...trackFillStyle, width: `${progress}%` }} />
      </div>
      <span style={timeStyle}>{formatDuration(currentMs)} / {formatDuration(total)}</span>
    </div>
  );
}

function VideoNote({ attachment, url, compact }: PlayableProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [durationMs, setDurationMs] = useState(attachment.durationMs ?? 0);
  const size = compact ? 112 : 152;

  useEffect(() => {
    setPlaying(false);
    setCurrentMs(0);
    setDurationMs(attachment.durationMs ?? 0);
  }, [attachment.ref.id, attachment.durationMs]);

  const toggle = (): void => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().then(
        () => setPlaying(true),
        () => setPlaying(false),
      );
    } else {
      video.pause();
      setPlaying(false);
    }
  };

  const total = durationMs > 0 ? durationMs : (attachment.durationMs ?? 0);
  const progress = progressPercent(currentMs, total);

  return (
    <div style={rootStyle}>
      <div
        style={{
          ...ringStyle,
          width: size,
          height: size,
          background: `conic-gradient(var(--primary) ${progress}%, rgba(255, 255, 255, 0.18) 0)`,
        }}
      >
        <div style={{ ...innerStyle, width: size - 6, height: size - 6 }}>
          <video
            ref={videoRef}
            src={url}
            playsInline
            loop
            preload="metadata"
            style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }}
            onTimeUpdate={(event) => setCurrentMs(event.currentTarget.currentTime * 1000)}
            onLoadedMetadata={(event) => {
              const value = event.currentTarget.duration;
              if (Number.isFinite(value)) setDurationMs(value * 1000);
            }}
            onEnded={() => setPlaying(false)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
          />
          <button type="button" onClick={toggle} aria-label={playing ? 'Pauza' : 'Ijro etish'} style={overlayStyle}>
            {playing ? <Pause size={20} /> : <Play size={20} />}
          </button>
        </div>
      </div>
      <span style={timeStyle}>{formatDuration(currentMs)} / {formatDuration(total)}</span>
    </div>
  );
}

interface FileChipProps {
  attachment: MediaAttachment;
  url: string | null;
  compact: boolean;
  onDownload?: (attachment: MediaAttachment) => void;
}

function FileChip({ attachment, url, compact, onDownload }: FileChipProps) {
  const handleClick = (): void => {
    if (onDownload) {
      onDownload(attachment);
      return;
    }
    if (!url) return;
    const link = document.createElement('a');
    link.href = url;
    link.download = attachment.name ?? 'fayl';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={`${attachment.name ?? 'Fayl'} yuklab olish`}
      style={{ ...chipStyle, padding: compact ? '6px 10px' : '8px 12px' }}
    >
      <FileText size={compact ? 14 : 18} />
      <span style={chipNameStyle}>{attachment.name ?? 'Fayl'}</span>
      <Download size={14} />
    </button>
  );
}

export function MediaBubble({ attachment, resolveBlob, onDownload, compact = false }: MediaBubbleProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const resolveRef = useRef(resolveBlob);
  resolveRef.current = resolveBlob;

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setUrl(null);
    setFailed(false);

    void resolveRef.current(attachment.ref).then(
      (blob) => {
        if (!active) return;
        if (!blob) {
          setFailed(true);
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      },
      () => {
        if (active) setFailed(true);
      },
    );

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.ref.id]);

  if (attachment.kind === 'file') {
    return <FileChip attachment={attachment} url={url} compact={compact} onDownload={onDownload} />;
  }
  if (failed) return <div style={placeholderStyle}>Fayl yuklanmadi</div>;
  if (!url) return <div style={placeholderStyle}>Yuklanmoqda...</div>;

  switch (attachment.kind) {
    case 'image':
      return (
        <img
          src={url}
          alt={attachment.name ?? 'Rasm'}
          loading="lazy"
          style={{ ...mediaStyle, maxHeight: compact ? 160 : 320, objectFit: 'cover' }}
        />
      );
    case 'video':
      return (
        <video
          src={url}
          controls
          playsInline
          preload="metadata"
          style={{ ...mediaStyle, maxHeight: compact ? 180 : 360 }}
        />
      );
    case 'voice':
      return <VoiceNote attachment={attachment} url={url} compact={compact} />;
    case 'video-note':
      return <VideoNote attachment={attachment} url={url} compact={compact} />;
    default:
      return <div style={placeholderStyle}>Fayl yuklanmadi</div>;
  }
}
