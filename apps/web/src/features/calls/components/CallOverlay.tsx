import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
import type { CallState, CallStatus, CallsFeature } from '@50gram/shared';

const STATUS_LABEL: Record<CallStatus, string> = {
  idle: '',
  ringing: 'Sizga qo‘ng‘iroq qilyapti',
  connecting: 'Ulanilyapti…',
  active: 'Qo‘ng‘iroq davom etyapti',
  ended: 'Qo‘ng‘iroq tugadi',
  declined: 'Qo‘ng‘iroq rad etildi',
  busy: 'Abonent band',
};

const CALL_CSS = `
.g50-call-root {
  position: fixed; inset: 0; z-index: 10000; display: grid; place-items: center;
  padding: 20px; color: #f7f8ff; font-family: inherit;
}
.g50-call-backdrop {
  position: absolute; inset: 0;
  background:
    radial-gradient(900px 620px at 18% 12%, rgba(99, 102, 241, .38), transparent 62%),
    radial-gradient(760px 560px at 84% 78%, rgba(236, 72, 153, .28), transparent 60%),
    linear-gradient(155deg, rgba(8, 11, 26, .92), rgba(16, 18, 42, .86));
  backdrop-filter: blur(24px) saturate(145%);
  -webkit-backdrop-filter: blur(24px) saturate(145%);
  animation: g50-call-fade .25s ease both;
}
.g50-call-backdrop::after {
  content: ''; position: absolute; inset: 0; opacity: .35;
  background-image: radial-gradient(rgba(255,255,255,.18) 1px, transparent 1px);
  background-size: 36px 36px;
  mask-image: linear-gradient(to bottom, transparent, black 40%, transparent);
}
.g50-call-card {
  position: relative; width: min(520px, 100%); padding: 20px;
  border-radius: 34px; overflow: hidden;
  background: linear-gradient(160deg, rgba(255,255,255,.14), rgba(255,255,255,.045) 55%, rgba(255,255,255,.09));
  border: 1px solid rgba(255,255,255,.2);
  box-shadow: 0 34px 100px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.28);
  backdrop-filter: blur(30px) saturate(150%);
  -webkit-backdrop-filter: blur(30px) saturate(150%);
  animation: g50-call-rise .3s cubic-bezier(.2,.8,.2,1) both;
}
.g50-call-card::before {
  content: ''; position: absolute; top: -120px; left: 15%; width: 70%; height: 200px;
  background: radial-gradient(ellipse, rgba(129,140,248,.45), transparent 70%); filter: blur(12px); pointer-events: none;
}
.g50-call-top { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
.g50-call-badge {
  display: inline-flex; align-items: center; gap: 8px; padding: 7px 13px;
  border-radius: 999px; font-size: 12px; font-weight: 600; letter-spacing: .02em;
  background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.16);
}
.g50-call-dot { width: 7px; height: 7px; border-radius: 50%; background: #6ee7b7; box-shadow: 0 0 12px #6ee7b7; }
.g50-call-timer { font-variant-numeric: tabular-nums; font-size: 13px; opacity: .8; }
.g50-call-stage {
  position: relative; display: grid; place-items: center; min-height: 260px;
  border-radius: 26px; overflow: hidden;
  background: linear-gradient(145deg, rgba(30,34,66,.85), rgba(10,12,30,.9));
  border: 1px solid rgba(255,255,255,.12);
}
.g50-call-remote { width: 100%; height: 300px; object-fit: cover; display: block; }
.g50-call-remote.audio-only { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.g50-call-video-wait {
  position: absolute; inset: 0; z-index: 1; display: grid; place-items: center;
  padding: 24px; text-align: center; font-size: 13px; color: rgba(226,232,255,.78);
  pointer-events: none;
}
.g50-call-play {
  position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%);
  z-index: 2; border: 0; border-radius: 999px; padding: 10px 18px;
  background: rgba(255,255,255,.94); color: #11132a; font-weight: 700; cursor: pointer;
}
.g50-call-audio-stage { display: grid; place-items: center; width: 100%; height: 300px; }
.g50-call-halo { position: relative; display: grid; place-items: center; }
.g50-call-halo::before, .g50-call-halo::after {
  content: ''; position: absolute; width: 168px; height: 168px; border-radius: 50%;
  border: 1px solid rgba(165,180,252,.4); animation: g50-call-pulse 2.6s ease-out infinite;
}
.g50-call-halo::after { animation-delay: 1.3s; }
.g50-call-avatar {
  display: grid; place-items: center; width: 112px; height: 112px; border-radius: 50%;
  font-size: 42px; font-weight: 700;
  background: linear-gradient(145deg, rgba(129,140,248,.95), rgba(236,72,153,.85));
  box-shadow: 0 18px 50px rgba(99,102,241,.45), inset 0 1px 0 rgba(255,255,255,.45);
}
.g50-call-avatar.small { width: 38px; height: 38px; font-size: 16px; }
.g50-call-local {
  position: absolute; right: 14px; bottom: 14px; width: 104px; height: 138px;
  border-radius: 18px; overflow: hidden; border: 1px solid rgba(255,255,255,.28);
  background: rgba(12,14,32,.8); box-shadow: 0 12px 32px rgba(0,0,0,.5);
}
.g50-call-local video { width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); }
.g50-call-info { position: relative; text-align: center; padding: 20px 8px 16px; }
.g50-call-note { margin: 6px 0 0; font-size: 12px; line-height: 1.4; opacity: .8; color: #a5b4fc; }
.g50-call-identity { display: flex; align-items: center; justify-content: center; gap: 12px; }
.g50-call-name { margin: 0; font-size: 23px; font-weight: 700; letter-spacing: -.02em; }
.g50-call-status { margin: 8px 0 0; font-size: 14px; color: rgba(240,242,255,.78); }
.g50-call-status.error { color: #fda4af; }
.g50-call-controls { display: flex; align-items: center; justify-content: center; gap: 14px; }
.g50-call-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 9px;
  width: 58px; height: 58px; border-radius: 50%; cursor: pointer;
  color: #fff; font-size: 14px; font-weight: 600;
  background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.2);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.24); transition: transform .18s ease, background .18s ease, opacity .18s ease;
}
.g50-call-btn:hover:not(:disabled) { transform: translateY(-3px); background: rgba(255,255,255,.2); }
.g50-call-btn:active:not(:disabled) { transform: translateY(0) scale(.96); }
.g50-call-btn:focus-visible { outline: 2px solid #a5b4fc; outline-offset: 3px; }
.g50-call-btn:disabled { opacity: .4; cursor: not-allowed; }
.g50-call-btn.muted { background: rgba(244,63,94,.42); border-color: rgba(253,164,175,.5); }
.g50-call-btn.accept { width: auto; padding: 0 22px; border-radius: 999px; background: linear-gradient(140deg, #34d399, #059669); border-color: rgba(167,243,208,.5); }
.g50-call-btn.decline { width: auto; padding: 0 22px; border-radius: 999px; background: linear-gradient(140deg, #fb7185, #be123c); border-color: rgba(253,164,175,.5); }
.g50-call-btn.end { width: auto; padding: 0 22px; border-radius: 999px; background: linear-gradient(140deg, #f43f5e, #9f1239); border-color: rgba(253,164,175,.45); }
@keyframes g50-call-pulse { 0% { transform: scale(.7); opacity: .8; } 100% { transform: scale(1.45); opacity: 0; } }
@keyframes g50-call-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes g50-call-rise { from { opacity: 0; transform: translateY(18px) scale(.98); } to { opacity: 1; transform: none; } }
@media (max-width: 420px) { .g50-call-card { padding: 14px; border-radius: 26px; } .g50-call-btn { width: 52px; height: 52px; } }
`;

function formatDuration(ms: number): string {
  const total = Math.floor(ms / 1000);
  const minutes = Math.floor(total / 60).toString().padStart(2, '0');
  const seconds = (total % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

export interface CallOverlayProps {
  feature: CallsFeature;
}

export function CallOverlay({ feature }: CallOverlayProps) {
  const [state, setState] = useState<CallState>(() => feature.getState());
  const [now, setNow] = useState(() => Date.now());
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteMediaRef = useRef<HTMLVideoElement | null>(null);
  const unlockRef = useRef<(() => void) | null>(null);

  useEffect(() => feature.onState(setState), [feature]);

  /**
   * Audio qo'ng'iroqda ham masofaviy media elementi bo'lishi shart: aks holda
   * kelayotgan audio track hech qaerda ijro etilmaydi.
   *
   * Avval ovoz bilan ijro etishga urinamiz (desktop va allaqachon ruxsat
   * berilgan brauzerlarda darhol ishlaydi). Mobil brauzer avtomatik ovozni
   * bloklasa, muted rejimda ijro etib, "Ovozni yoqish" tugmasini ko'rsatamiz.
   * Muhimi: `playing` hodisasi muted rejimda ham keladi, shuning uchun uni
   * "ovoz ishlayapti" deb hisoblamaymiz.
   */
  useEffect(() => {
    const element = remoteMediaRef.current;
    if (!element || !state.remoteStream) return;
    let disposed = false;
    let mutedFallback = false;

    if (element.srcObject !== state.remoteStream) {
      element.srcObject = state.remoteStream;
      feature.setRemotePlaying(false);
    }
    element.volume = 1;

    const markPlaying = () => {
      if (disposed) return;
      element.muted = false;
      feature.setRemotePlaying(true);
      unlockRef.current = null;
    };

    const tryUnmuted = async (): Promise<boolean> => {
      if (disposed) return false;
      element.muted = false;
      try {
        await element.play();
      } catch {
        return false;
      }
      if (!disposed) markPlaying();
      return true;
    };

    const fallbackMuted = async (): Promise<void> => {
      if (disposed) return;
      mutedFallback = true;
      element.muted = true;
      try {
        await element.play();
      } catch {
        // Foydalanuvchi ishorasini kutamiz.
      }
      if (!disposed) feature.setRemotePlaying(false);
    };

    const unlock = (): void => {
      void tryUnmuted().then((ok) => {
        if (!ok && !disposed) void fallbackMuted();
      });
    };
    unlockRef.current = unlock;

    const onPlaying = () => {
      if (!mutedFallback && !disposed) markPlaying();
    };
    const onReady = () => {
      if (disposed || mutedFallback) return;
      void tryUnmuted().then((ok) => {
        if (!ok && !disposed) void fallbackMuted();
      });
    };

    element.addEventListener('playing', onPlaying);
    element.addEventListener('loadedmetadata', onReady);
    element.addEventListener('canplay', onReady);
    void tryUnmuted().then((ok) => {
      if (!ok && !disposed) void fallbackMuted();
    });

    return () => {
      disposed = true;
      element.removeEventListener('playing', onPlaying);
      element.removeEventListener('loadedmetadata', onReady);
      element.removeEventListener('canplay', onReady);
      if (unlockRef.current === unlock) unlockRef.current = null;
    };
  }, [state.remoteStream, feature]);

  useEffect(() => {
    if (state.status !== 'active' || state.startedAt === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [state.status, state.startedAt]);

  const bindLocal = useCallback(
    (node: HTMLVideoElement | null) => {
      localVideoRef.current = node;
      if (node) node.srcObject = state.localStream;
    },
    [state.localStream],
  );

  const bindRemote = useCallback((node: HTMLVideoElement | null) => {
    remoteMediaRef.current = node;
  }, []);

  if (state.status === 'idle') return null;

  const ringing = state.status === 'ringing';
  const hasRemoteMedia = state.remoteStream !== null;
  const hasRemoteVideo = !!state.remoteStream?.getVideoTracks().length;
  const hasLocalVideo = state.kind === 'video' && !!state.localStream?.getVideoTracks().length;
  const name = state.peerName.trim() || 'Foydalanuvchi';
  const initial = name.slice(0, 1).toUpperCase();
  const elapsed =
    state.startedAt !== null && (state.status === 'active' || state.status === 'connecting')
      ? Math.max(0, now - state.startedAt)
      : 0;

  return (
    <div className="g50-call-root" role="dialog" aria-modal="true" aria-label="Qo‘ng‘iroq">
      <style>{CALL_CSS}</style>
      <div className="g50-call-backdrop" aria-hidden="true" />

      <div className="g50-call-card">
        <div className="g50-call-top">
          <span className="g50-call-badge">
            <span className="g50-call-dot" />
            {state.kind === 'video' ? 'Video qo‘ng‘iroq' : 'Audio qo‘ng‘iroq'}
          </span>
          <span className="g50-call-timer">{elapsed > 0 ? formatDuration(elapsed) : ''}</span>
        </div>

        <div className="g50-call-stage">
          {state.kind !== 'video' && (
            <div className="g50-call-audio-stage">
              <div className="g50-call-halo">
                <div className="g50-call-avatar">{initial}</div>
              </div>
            </div>
          )}
          {hasRemoteMedia && (
            <video
              ref={bindRemote}
              className={state.kind === 'video' ? 'g50-call-remote' : 'g50-call-remote audio-only'}
              autoPlay
              playsInline
            />
          )}
          {state.kind === 'video' && !hasRemoteVideo && (
            <div className="g50-call-video-wait">Kamera tasviri ulanishini kutyapti…</div>
          )}
          {hasRemoteMedia && !state.remotePlaying && (
            <button
              type="button"
              className="g50-call-play"
              onClick={() => unlockRef.current?.()}
            >
              Ovozni yoqish uchun bosing
            </button>
          )}
          {hasLocalVideo && (
            <div className="g50-call-local">
              <video ref={bindLocal} autoPlay muted playsInline />
            </div>
          )}
        </div>

        <div className="g50-call-info">
          <div className="g50-call-identity">
            <div className="g50-call-avatar small">{initial}</div>
            <h2 className="g50-call-name">{name}</h2>
          </div>
          <p className={state.error ? 'g50-call-status error' : 'g50-call-status'}>
            {state.error ?? STATUS_LABEL[state.status]}
          </p>
          {!state.error && state.mediaNote && (
            <p className="g50-call-note">{state.mediaNote}</p>
          )}
          {!state.error && state.peerMedia && (!state.peerMedia.audio || (!state.peerMedia.video && state.kind === 'video')) && (
            <p className="g50-call-note">
              {!state.peerMedia.audio
                ? 'Qarama-qarshi tomon mikrofoni o‘chiq, ovoz avtomatik qaytadi'
                : 'Qarama-qarshi tomon kamerasi o‘chiq'}
            </p>
          )}
        </div>

        <div className="g50-call-controls">
          {ringing ? (
            <>
              <button
                type="button"
                className="g50-call-btn decline"
                aria-label="Rad etish"
                onClick={() => void feature.answerCall(false)}
              >
                <PhoneOff size={21} /> Rad etish
              </button>
              <button
                type="button"
                className="g50-call-btn accept"
                aria-label="Qabul qilish"
                onClick={() => void feature.answerCall(true)}
              >
                <Phone size={21} /> Qabul qilish
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={state.muted ? 'g50-call-btn muted' : 'g50-call-btn'}
                aria-label={state.muted ? 'Ovochni yoqish' : 'Ovochni o‘chirish'}
                aria-pressed={state.muted}
                onClick={() => feature.toggleMute()}
              >
                {state.muted ? <MicOff size={21} /> : <Mic size={21} />}
              </button>
              <button
                type="button"
                className={state.cameraOff ? 'g50-call-btn muted' : 'g50-call-btn'}
                aria-label={state.cameraOff ? 'Kamerani yoqish' : 'Kamerani o‘chirish'}
                aria-pressed={state.cameraOff}
                disabled={state.kind !== 'video'}
                onClick={() => feature.toggleCamera()}
              >
                {state.cameraOff ? <VideoOff size={21} /> : <Video size={21} />}
              </button>
              <button
                type="button"
                className="g50-call-btn end"
                aria-label={state.status === 'ended' || state.status === 'declined' || state.status === 'busy' ? 'Yopish' : 'Tugatish'}
                onClick={() => feature.endCall()}
              >
                <PhoneOff size={21} />
                {state.status === 'ended' || state.status === 'declined' || state.status === 'busy' ? 'Yopish' : 'Tugatish'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
