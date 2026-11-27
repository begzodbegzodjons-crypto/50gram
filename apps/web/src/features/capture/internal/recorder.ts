import type { MediaAttachment, P2PEngine } from '@50gram/shared';
import { CAPTURE_ERRORS } from './state';

export type RecordingKind = 'voice' | 'video-note';

const MAX_DURATION_MS: Readonly<Record<RecordingKind, number>> = {
  voice: 120_000,
  'video-note': 60_000,
};

const VOICE_MIME_CANDIDATES: readonly string[] = ['audio/webm;codecs=opus', 'audio/mp4'];
const VIDEO_MIME_CANDIDATES: readonly string[] = [
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
];
const FALLBACK_MIME: Readonly<Record<RecordingKind, string>> = {
  voice: 'audio/webm',
  'video-note': 'video/webm',
};
const NOTE_SIZE = 320;

export interface RecordingSession {
  readonly kind: RecordingKind;
  readonly done: Promise<MediaAttachment>;
  stop(): Promise<MediaAttachment>;
  cancel(): void;
  isCancelled(): boolean;
  elapsedMs(): number;
  stream(): MediaStream | null;
}

function monotonicNow(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/** Brauzer qo‘llab-quvvatlaydigan birinchi MIME turini tanlaydi. */
export function pickRecordingMime(kind: RecordingKind): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = kind === 'voice' ? VOICE_MIME_CANDIDATES : VIDEO_MIME_CANDIDATES;
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function constraintsFor(kind: RecordingKind): MediaStreamConstraints {
  if (kind === 'voice') {
    return { audio: { echoCancellation: true, noiseSuppression: true } };
  }
  return {
    video: { width: NOTE_SIZE, height: NOTE_SIZE, facingMode: 'user' },
    audio: true,
  };
}

function errorMessage(error: unknown): string {
  const denied =
    typeof DOMException !== 'undefined' &&
    error instanceof DOMException &&
    (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError');
  if (denied) return CAPTURE_ERRORS.permissionDenied;
  if (error instanceof Error && error.message) return error.message;
  return CAPTURE_ERRORS.recordingFailed;
}

export function createRecording(kind: RecordingKind, engine: P2PEngine): RecordingSession {
  let mediaStream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let startedAt: number | null = null;
  const chunks: Blob[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let cancelled = false;
  let settled = false;
  let finalized = false;

  let resolveDone!: (attachment: MediaAttachment) => void;
  let rejectDone!: (reason: Error) => void;
  const done = new Promise<MediaAttachment>((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });
  // Natijani kutmaydigan chaqiruvchilar uchun rad etishni tinchlantiradi.
  void done.catch(() => undefined);

  let markReady!: () => void;
  let failReady!: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => {
    markReady = resolve;
    failReady = reject;
  });
  void ready.catch(() => undefined);

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function stopTracks(): void {
    mediaStream?.getTracks().forEach((track) => track.stop());
  }

  async function finalize(): Promise<void> {
    if (finalized || cancelled) return;
    finalized = true;
    clearTimer();
    stopTracks();

    const mime = recorder?.mimeType || pickRecordingMime(kind) || FALLBACK_MIME[kind];
    const blob = new Blob(chunks, { type: mime });
    const extension = mime.includes('mp4') ? (kind === 'voice' ? 'm4a' : 'mp4') : 'webm';
    const name = `${kind === 'voice' ? 'ovoz' : 'video'}-${Date.now()}.${extension}`;
    const durationMs = Math.max(0, Math.min(MAX_DURATION_MS[kind], session.elapsedMs()));

    try {
      const ref = await engine.putBlob(blob, name);
      resolveDone({
        kind,
        ref,
        mime: blob.type || mime,
        name,
        durationMs: Math.round(durationMs),
        ...(kind === 'video-note' ? { width: NOTE_SIZE, height: NOTE_SIZE } : {}),
      });
    } catch {
      rejectDone(new Error(CAPTURE_ERRORS.saveFailed));
    }
  }

  const session: RecordingSession = {
    kind,
    done,
    stop(): Promise<MediaAttachment> {
      if (cancelled || settled) return done;
      settled = true;
      clearTimer();
      return ready.then(
        () => {
          if (recorder && recorder.state !== 'inactive') {
            recorder.stop();
          } else {
            void finalize();
          }
          return done;
        },
        () => done,
      );
    },
    cancel(): void {
      if (finalized) return;
      cancelled = true;
      settled = true;
      clearTimer();
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // Yozib olish allaqachon to‘xtagan.
          }
        }
      }
      stopTracks();
      markReady();
      rejectDone(new Error(CAPTURE_ERRORS.cancelled));
    },
    isCancelled: () => cancelled,
    elapsedMs(): number {
      if (startedAt === null) return 0;
      return Math.max(0, Math.min(MAX_DURATION_MS[kind], monotonicNow() - startedAt));
    },
    stream: () => mediaStream,
  };

  async function begin(): Promise<void> {
    try {
      if (
        typeof MediaRecorder === 'undefined' ||
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        throw new Error(CAPTURE_ERRORS.notSupported);
      }

      mediaStream = await navigator.mediaDevices.getUserMedia(constraintsFor(kind));
      if (cancelled || settled) {
        stopTracks();
        if (!cancelled) {
          cancelled = true;
          rejectDone(new Error(CAPTURE_ERRORS.cancelled));
        }
        markReady();
        return;
      }

      const mime = pickRecordingMime(kind);
      const options: MediaRecorderOptions | undefined = mime ? { mimeType: mime } : undefined;
      recorder = new MediaRecorder(mediaStream, options);
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        void finalize();
      };
      recorder.onerror = () => {
        if (cancelled || settled) return;
        settled = true;
        finalized = true;
        clearTimer();
        stopTracks();
        rejectDone(new Error(CAPTURE_ERRORS.recordingFailed));
      };

      startedAt = monotonicNow();
      recorder.start();
      markReady();
      timer = setTimeout(() => {
        void session.stop();
      }, MAX_DURATION_MS[kind]);
    } catch (error: unknown) {
      settled = true;
      finalized = true;
      clearTimer();
      stopTracks();
      const message = errorMessage(error);
      failReady(new Error(message));
      rejectDone(new Error(message));
    }
  }

  void begin();
  return session;
}
