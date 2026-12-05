/**
 * MediaGrid signal-relay sessiyasi.
 *
 * P2P (WebRTC) ishlamay qolsa — qarama-qarshi NAT, bloklangan UDP yoki
 * serverlarning beqarorligi — qo'ng'iroq o'lmaydi: ovoz to'g'ridan-to'g'ri
 * signaling WebSocket oqimi orqali "chunk" kanalida uzatiladi. Server
 * payloadni o'qimaydi, faqat marshrutlaydi; chunklar MediaRecorder
 * (webm/opus yoki mp4) bo'laklari bo'lib, qabul qilib oluvchi tomon
 * MediaSource orqali real vaqtda ijro etiladi.
 *
 * Uzluksizlik qoidalari:
 *  - ilk bo'lakda mime keladi → qabul qilib oluvchi SourceBuffer ochadi;
 *  - kutish buferi 350 ms atrofida, 1.2 s dan oshsa currentTime suriladi;
 *  - har 2 s ping, 8 s ma'lumot kelmasa stall xabari chiqadi;
 *  - hello/accept/deny qo'l siqishuvi ikki tomon sinxron ishlaydi.
 */
import type { Identity } from '@50gram/shared';

/** Relay o'rnatilib bo'lmaguncha kutish chegarasi. */
export const RELAY_TIMEOUT_MS = 15_000;
const RELAY_PING_MS = 2_000;
const RELAY_STALL_MS = 8_000;
const RELAY_TIMESLICE_MS = 300;
const MAX_BUFFERED_LATENCY_MS = 1_200;
const PLAYOUT_TARGET_MS = 350;
const B64_SLICE = 0x8000;

export type RelayPhase = 'idle' | 'negotiating' | 'active';

export interface ChunkPayload {
  type: 'hello' | 'accept' | 'deny' | 'data' | 'end' | 'ping';
  v?: number;
  mime?: string;
  seq?: number;
  data?: string;
  ts?: number;
  reason?: string;
}

export interface RelayDeps {
  identity: Identity;
  /** rtc.ts bog'laydi: chunk envelope yuborish (kind='chunk', target, topic). */
  send: (payload: ChunkPayload) => void;
  /** UI izohi (MEDIA_NOTE). */
  onNote: (note: string) => void;
  /** Ikki tomon relay ga o'tganda bir martta chaqiriladi. */
  onEstablished: () => void;
  /** Qarshi tomon P2P ni rad etsa (sog'lom P2P) chaqiriladi. */
  onDenied: (reason: string) => void;
  /** rtc.ts: hozirgi P2P ulanishi sog'lommi? */
  isP2pHealthy: () => boolean;
}

export function relaySupported(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof MediaSource !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    typeof document !== 'undefined'
  );
}

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

function pickMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const mime of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      continue;
    }
  }
  return null;
}

function bytesToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += B64_SLICE) {
    binary += String.fromCharCode(...bytes.subarray(i, i + B64_SLICE));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): ArrayBuffer | null {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  } catch {
    return null;
  }
}

function asChunk(value: unknown): ChunkPayload | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.type !== 'string') return null;
  const type = record.type as ChunkPayload['type'];
  if (!['hello', 'accept', 'deny', 'data', 'end', 'ping'].includes(type)) return null;
  return record as unknown as ChunkPayload;
}

export class RelaySession {
  phase: RelayPhase = 'idle';
  private readonly deps: RelayDeps;
  private recorder: MediaRecorder | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private mediaSource: MediaSource | null = null;
  private objectUrl: string | null = null;
  private sourceBuffer: SourceBuffer | null = null;
  private pendingChunks: ArrayBuffer[] = [];
  private mime: string | null = null;
  private remoteMime: string | null = null;
  private seq = 0;
  private lastDataAt = 0;
  private stalledNotified = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private stallTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  constructor(deps: RelayDeps) {
    this.deps = deps;
  }

  /** P2P o'lganda chaqiriladi: hello yuboradi va yozishni boshlaydi. */
  begin(stream: MediaStream | null): void {
    if (this.stopped || this.phase !== 'idle') return;
    this.mime = pickMimeType();
    if (!this.mime || !stream?.getAudioTracks().length) return;
    this.phase = 'negotiating';
    this.startRecorder(stream);
    this.startPings();
    this.startStallGuard();
    this.deps.send({ type: 'hello', v: 1, mime: this.mime });
  }

  /** Qarshi tomongan chunk yuborish (rtc.ts handleEnvelope dan chaqiriladi). */
  handlePayload(payload: unknown): void {
    if (this.stopped) return;
    const chunk = asChunk(payload);
    if (!chunk) return;
    switch (chunk.type) {
      case 'hello':
        if (this.phase === 'active') return;
        if (this.deps.isP2pHealthy()) {
          // Qarshi tomon o'ylayaptiki P2P sog'lom — relay shart emas.
          this.deps.send({ type: 'deny', reason: 'p2p-ok' });
          return;
        }
        if (!relaySupported()) {
          this.deps.send({ type: 'deny', reason: 'unsupported' });
          return;
        }
        this.establish('Qarshi tomon relay ga o‘tdi');
        this.deps.send({ type: 'accept' });
        break;
      case 'accept':
        if (this.phase !== 'negotiating') return;
        this.establish('MediaGrid: ovoz signal oqimi orqali uzatilmoqda');
        break;
      case 'deny':
        if (this.phase === 'idle') return;
        this.phase = 'idle';
        this.deps.onDenied(chunk.reason ?? 'denied');
        break;
      case 'data':
        this.handleData(chunk);
        break;
      case 'end':
        this.stop();
        break;
      case 'ping':
        // Keepalive: shunchaki ulanish tirikligini ko'rsatadi.
        break;
      default:
        break;
    }
  }

  private establish(note: string): void {
    if (this.phase === 'active') return;
    this.phase = 'active';
    this.lastDataAt = Date.now();
    this.deps.onEstablished();
    this.deps.onNote(note);
  }

  private handleData(chunk: ChunkPayload): void {
    if (this.stopped || !chunk.data) return;
    this.lastDataAt = Date.now();
    this.stalledNotified = false;
    if (this.phase !== 'active') {
      // Qarshi tomonning ma'lumoti accept dan ildam keldi — relay allaqachon ishlayapti.
      this.establish('MediaGrid: ovoz signal oqimi orqali uzatilmoqda');
    }
    if (chunk.mime) this.remoteMime = chunk.mime;
    const buffer = base64ToBytes(chunk.data);
    if (!buffer) return;
    this.appendChunk(buffer, this.remoteMime);
  }

  private appendChunk(buffer: ArrayBuffer, mime: string | null): void {
    if (!this.sourceBuffer) {
      this.openMediaSource(mime);
    }
    this.pendingChunks.push(buffer);
    // Bufinga sig'masa eng eskisini tashlab yuboramiz (2 ta zaxira bo'lak).
    if (this.pendingChunks.length > 4) this.pendingChunks.shift();
    this.flushPending();
  }

  private openMediaSource(mime: string | null): void {
    if (this.sourceBuffer || this.stopped) return;
    if (typeof MediaSource === 'undefined' || typeof document === 'undefined') return;
    const candidates = [mime, this.mime, 'audio/webm', 'audio/mp4'].filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
    try {
      const ms = new MediaSource();
      this.mediaSource = ms;
      this.objectUrl = URL.createObjectURL(ms);
      const el = document.createElement('audio');
      el.autoplay = true;
      el.setAttribute('playsinline', 'true');
      el.style.display = 'none';
      el.src = this.objectUrl;
      document.body?.appendChild(el);
      this.audioEl = el;
      ms.addEventListener('sourceopen', () => {
        let opened = false;
        for (const candidate of candidates) {
          try {
            const sb = ms.addSourceBuffer(candidate);
            sb.mode = 'segments';
            sb.addEventListener('updateend', () => {
              this.flushPending();
              this.trimLatency();
            });
            this.sourceBuffer = sb;
            opened = true;
            break;
          } catch {
            // Bu mime qo'llanmadi — keyingisini sinab ko'ramiz.
          }
        }
        if (!opened) {
          this.deps.onNote('MediaGrid: brauzer oqimni ijro etolmaydi');
        } else {
          void el.play().catch(() => undefined);
          this.flushPending();
        }
      });
    } catch {
      this.deps.onNote('MediaGrid: ijro oynasi ochilmadi');
    }
  }

  private flushPending(): void {
    const sb = this.sourceBuffer;
    if (!sb || sb.updating || !this.pendingChunks.length) return;
    const next = this.pendingChunks.shift();
    if (!next) return;
    try {
      sb.appendBuffer(next);
    } catch {
      // Dekod xatosi — keyingi bo'lak bilan davom etamiz.
    }
  }

  private trimLatency(): void {
    const el = this.audioEl;
    if (!el) return;
    try {
      const buffered = el.buffered;
      if (!buffered.length) return;
      const end = buffered.end(buffered.length - 1);
      if (end - el.currentTime > MAX_BUFFERED_LATENCY_MS) {
        el.currentTime = Math.max(0, end - PLAYOUT_TARGET_MS / 1000);
      }
      if (el.paused && this.phase === 'active') void el.play().catch(() => undefined);
    } catch {
      /* ijro holatini o'qib bo'lmadi */
    }
  }

  private startRecorder(stream: MediaStream): void {
    try {
      const recorder = new MediaRecorder(stream, {
        mimeType: this.mime as string,
        audioBitsPerSecond: 32_000,
      });
      recorder.ondataavailable = (event: BlobEvent) => {
        if (this.stopped || this.phase !== 'active') return;
        const blob = event.data;
        if (!blob || !blob.size || blob.size > 48_000) return;
        void blob
          .arrayBuffer()
          .then((buffer) => {
            if (this.stopped || this.phase !== 'active') return;
            this.deps.send({
              type: 'data',
              seq: (this.seq += 1),
              mime: this.mime ?? undefined,
              data: bytesToBase64(buffer),
              ts: Date.now(),
            });
          })
          .catch(() => undefined);
      };
      recorder.start(RELAY_TIMESLICE_MS);
      this.recorder = recorder;
    } catch {
      this.deps.onNote('MediaGrid: ovoz yozib bo‘lmadi');
    }
  }

  private startPings(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (this.stopped || this.phase === 'idle') return;
      this.deps.send({ type: 'ping', ts: Date.now() });
    }, RELAY_PING_MS);
  }

  private startStallGuard(): void {
    if (this.stallTimer !== null) clearInterval(this.stallTimer);
    this.stallTimer = setInterval(() => {
      if (this.stopped || this.phase !== 'active' || !this.lastDataAt) return;
      if (Date.now() - this.lastDataAt > RELAY_STALL_MS && !this.stalledNotified) {
        this.stalledNotified = true;
        this.deps.onNote('MediaGrid: ovoz uzildi, qayta yo‘lga solinmoqda');
      }
    }, 3_000);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.phase = 'idle';
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.pingTimer = null;
    if (this.stallTimer !== null) clearInterval(this.stallTimer);
    this.stallTimer = null;
    try {
      if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {
      /* allaqachon to'xtagan */
    }
    this.recorder = null;
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.src = '';
        this.audioEl.remove();
      } catch {
        /* element allaqachon o'chirilgan */
      }
      this.audioEl = null;
    }
    if (this.objectUrl) {
      try {
        URL.revokeObjectURL(this.objectUrl);
      } catch {
        /* url allaqachon bo'shatilgan */
      }
      this.objectUrl = null;
    }
    this.sourceBuffer = null;
    this.mediaSource = null;
    this.pendingChunks = [];
  }
}
