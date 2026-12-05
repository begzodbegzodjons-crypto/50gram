/**
 * Qo'ng'iroq WebRTC hayotiy tsikli.
 *
 * Eski ilovaning v325/v326 tuzatishlari to'liq port qilingan:
 *  - barcha ontrack treklari BITTA barqaror MediaStream ga yig'iladi;
 *  - mahalliy media yo'q bo'lsa ham sendrecv transceiver qo'yiladi, keyin
 *    replaceTrack bilan track qo'yiladi — javob hech qachon inactive bo'lmaydi;
 *  - kiruvchi ovoz baytlari va SDP yo'nalishlari kuzatiladi, muammo bo'lsa
 *    ikki martagacha qayta muzokara/ICE restart qilinadi;
 *  - offer qayta yuboriladi, createOffer qayta uriniladi, glare rollback qilinadi.
 */
import type {
  CallKind,
  CallState,
  ID,
  Identity,
  SignalEnvelope,
  SignalKind,
  SignalingClient,
} from '@50gram/shared';
import { SIGNAL_TOPIC } from '@50gram/shared';
import type { CallAction } from './reducer';
import { RELAY_TIMEOUT_MS, RelaySession, relaySupported, type ChunkPayload, type RelayDeps } from './relay';
import { getGridConfig, getIceConfiguration } from './turn';
/** Qo'ng'iroq sifati: 720p/30 fps va aniq ovoz. */
const VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30, max: 30 },
  facingMode: 'user',
};
const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48_000 },
};
/**
 * 720p/30 uchun 1.5 Mbps juda kam — harakatda tasvir xiralashadi. Bu faqat
 * yuqori chegara: tarmoq imkoni bo'lmasa brauzer o'zi pasaytiradi.
 */
const VIDEO_MAX_BITRATE = 2_500_000;
/** Opus 64 kbps gapiradi, lekin 96 kbps shovqinli muhitda aniqroq eshitiladi. */
const AUDIO_MAX_BITRATE = 96_000;
const RING_TIMEOUT_MS = 25_000;
/** Signal buferidan qaytib kelgan eski takliflar yangi qo'ng'iroqni "band" qilib qo'ymasligi uchun. */
const SIGNAL_FRESH_MS = 60_000;
const OFFER_RESEND_MS = 6_000;
const CREATE_OFFER_RETRY_MS = 800;
const CONNECT_TIMEOUT_MS = 30_000;
const WATCH_INTERVAL_MS = 1_500;
const WATCH_THRESHOLD = 2;
/**
 * Ulanish o'rnashgandan keyingi dastlabki soniyalarda audio/video baytlar hali
 * kelmasligi mumkin. Bu vaqt ichida tiklanish qilinsa, sog'lom qo'ng'iroq
 * sun'iy ravishda qayta muzokara qilinadi va video bir zumda muzlaydi.
 */
const CONNECT_MEDIA_GRACE_MS = 5_000;
const FIX_BUDGET = 2;
const RESTART_BUDGET = 3;
/** Qayta muzokaralar bir-birining ustiga chiqmasligi uchun. */
const RECOVERY_COOLDOWN_MS = 5_000;
const DISCONNECT_GRACE_MS = 6_000;
/** MediaGrid relay urinishlari orasidagi tanaffus (spam oldini olish). */
const RELAY_RETRY_MS = 20_000;

export interface CallControllerDeps {
  signaling: SignalingClient;
  identity: Identity;
  getState: () => CallState;
  dispatch: (action: CallAction) => void;
}

export interface CallController {
  startCall(peerId: ID, kind: CallKind, peerName?: string): Promise<void>;
  answerCall(accept: boolean): Promise<void>;
  endCall(): void;
  toggleMute(): void;
  toggleCamera(): void;
  handleEnvelope(envelope: SignalEnvelope): void;
  dispose(): void;
}

interface PendingOffer {
  peerId: ID;
  peerUserId: ID | null;
  peerDevice: string | null;
  peerName: string;
  kind: CallKind;
  sdp: RTCSessionDescriptionInit;
  replyTopic: string;
}

interface MediaFlags {
  audio: boolean;
  video: boolean;
}

function envelopeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

async function iceServerConfig(): Promise<RTCConfiguration> {
  // Dastlabki ICE nomzodlari oldindan tayyorlanadi — ulanish tezlashadi.
  return getIceConfiguration();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null;
  return value as Record<string, unknown>;
}

function isForSelf(to: string | undefined, identity: Identity): boolean {
  return to === identity.userId || to === identity.deviceId;
}

function readKind(value: unknown): CallKind {
  return value === 'video' ? 'video' : 'audio';
}

function parseSdp(value: unknown, type: 'offer' | 'answer'): RTCSessionDescriptionInit | null {
  if (typeof value === 'string') return { type, sdp: value };
  const record = asRecord(value);
  if (!record || record.type !== type || typeof record.sdp !== 'string') return null;
  return { type, sdp: record.sdp };
}

function parseOffer(payload: unknown): {
  sdp: RTCSessionDescriptionInit;
  kind: CallKind;
  fromName: string;
  fromUserId: string | null;
} | null {
  const record = asRecord(payload);
  if (!record) return null;
  const sdp = parseSdp(record.sdp, 'offer');
  if (!sdp) return null;
  return {
    sdp,
    // Eski takliflarda `callKind` yo'q bo'lishi mumkin: SDP dagi video m-line
    // ham video qo'ng'iroq belgisidir.
    kind:
      readKind(record.callKind) === 'video' || (typeof sdp.sdp === 'string' && /\bm=video\b/.test(sdp.sdp))
        ? 'video'
        : 'audio',
    fromName: typeof record.fromName === 'string' ? record.fromName : '',
    fromUserId: typeof record.fromUserId === 'string' ? record.fromUserId : null,
  };
}

function parseAnswer(payload: unknown): RTCSessionDescriptionInit | null {
  const record = asRecord(payload);
  if (!record) return null;
  return parseSdp(record.sdp, 'answer');
}

function parseMediaFlags(payload: unknown): MediaFlags | null {
  const record = asRecord(payload);
  if (!record) return null;
  if (typeof record.audio !== 'boolean' || typeof record.video !== 'boolean') return null;
  return { audio: record.audio, video: record.video };
}

function parseCandidate(payload: unknown): RTCIceCandidateInit | null {
  const record = asRecord(payload);
  if (!record) return null;
  const nested = asRecord(record.candidate) ?? record;
  if (typeof nested.candidate !== 'string') return null;
  return {
    candidate: nested.candidate,
    sdpMid: typeof nested.sdpMid === 'string' ? nested.sdpMid : null,
    sdpMLineIndex: typeof nested.sdpMLineIndex === 'number' ? nested.sdpMLineIndex : null,
    usernameFragment: typeof nested.usernameFragment === 'string' ? nested.usernameFragment : null,
  };
}

/**
 * SDP yo'nalishi har doim SDP egasining nuqtai nazaridan yoziladi.
 * `send`: "bu tomon yuboradimi?" (masofaviy SDP uchun to'g'ri).
 * `receive`: "bu tomon oladimi?" (eski chaqiruvlar uchun saqlangan).
 */
export function parseSdpDirections(
  sdp: string | undefined | null,
  perspective: 'send' | 'receive' = 'receive',
): MediaFlags {
  if (!sdp) return { audio: true, video: true };
  const result: MediaFlags = { audio: false, video: false };
  const declared: MediaFlags = { audio: false, video: false };
  let current: 'audio' | 'video' | null = null;
  for (const line of sdp.split(/\r?\n/)) {
    const media = /^m=(audio|video)\b/.exec(line);
    if (media) {
      current = media[1] as 'audio' | 'video';
      continue;
    }
    if (!current) continue;
    const direction = /^a=(sendrecv|sendonly|recvonly|inactive)\b/.exec(line);
    if (!direction) continue;
    declared[current] = true;
    const active =
      perspective === 'send'
        ? direction[1] === 'sendrecv' || direction[1] === 'sendonly'
        : direction[1] === 'sendrecv' || direction[1] === 'recvonly';
    if (current === 'audio') result.audio = active;
    else result.video = active;
  }
  // RFC 3264: m-line da yo'nalish ko'rsatilmasa sendrecv hisoblanadi.
  if (!declared.audio) result.audio = true;
  if (!declared.video && /\bm=video\b/.test(sdp)) result.video = true;
  return result;
}

function sdpUfrag(sdp: string | undefined | null): string | null {
  if (!sdp) return null;
  const match = /^a=ice-ufrag:(\S+)/m.exec(sdp);
  return match ? match[1] : null;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}

function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

/**
 * Brauzerga trekning maqsadini aytamiz: video — harakat (kadrlar silliqligi),
 * ovoz — nutq (shovqinni bosish va kechikishni kamaytirish).
 */
function applyContentHints(stream: MediaStream | null): void {
  for (const track of stream?.getTracks() ?? []) {
    try {
      if (track.kind === 'video') track.contentHint = 'motion';
      else if (track.kind === 'audio') track.contentHint = 'speech';
    } catch {
      // Eski brauzerlarda contentHint yo'q — muhim emas.
    }
  }
}

class WebRtcCallController implements CallController {
  private readonly signaling: SignalingClient;
  private readonly identity: Identity;
  private readonly getState: () => CallState;
  private readonly dispatchAction: (action: CallAction) => void;

  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteMerged: MediaStream | null = null;
  private target: ID | null = null;
  private targetTopic: string | null = null;
  private peerUserId: ID | null = null;
  private peerDevice: string | null = null;
  private pending: PendingOffer | null = null;
  private queuedCandidates: RTCIceCandidateInit[] = [];
  private seenSignals = new Set<string>();
  private ringTimer: ReturnType<typeof setTimeout> | null = null;
  private offerTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchTimer: ReturnType<typeof setInterval> | null = null;
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private generation = 0;
  private disposed = false;
  private isCaller = false;
  private lastOffer: RTCSessionDescriptionInit | null = null;
  private lastHandledOfferSdp: string | null = null;
  private lastHandledAnswerSdp: string | null = null;
  private remoteSends: MediaFlags | null = null;
  private remoteUfrag: string | null = null;
  private localUfrag: string | null = null;
  private peerMediaAt: number | null = null;
  private peerMediaFlags: MediaFlags | null = null;
  private zeroAudioWindows = 0;
  private videoBytes = -1;
  private stalledVideoWindows = 0;
  private contradictionWindows = 0;
  private fixBudget = FIX_BUDGET;
  private restartBudget = RESTART_BUDGET;
  private lastRecoveryAt = 0;
  private offerKind: CallKind | null = null;
  private lateMediaPending = false;
  private answerInFlight = false;
  /** Ulanish o'rashgan payt: dastlabki media oynasi tiklanishdan himoyalanadi. */
  private connectedAt = 0;
  private relay: RelaySession | null = null;
  private relayTimer: ReturnType<typeof setTimeout> | null = null;
  private relayLastTryAt = 0;

  constructor(deps: CallControllerDeps) {
    this.signaling = deps.signaling;
    this.identity = deps.identity;
    this.getState = deps.getState;
    this.dispatchAction = deps.dispatch;
  }

  private dispatch(action: CallAction): void {
    if (!this.disposed) this.dispatchAction(action);
  }

  private isPeerId(from: string): boolean {
    return (
      from === this.peerDevice ||
      (this.peerUserId !== null && from === this.peerUserId) ||
      from === this.target ||
      from === this.pending?.peerDevice ||
      from === this.pending?.peerUserId
    );
  }

  private later(fn: () => void, ms: number): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      fn();
    }, ms);
    this.timers.add(timer);
    return timer;
  }

  /** Signal yuborish muvaffaqiyatsizligi qo'ng'iroqni o'ldirmasligi kerak. */
  private send(kind: SignalKind, topic: string, to: ID, payload: unknown): void {
    const payloadWithSender =
      payload && typeof payload === 'object'
        ? { ...(payload as Record<string, unknown>), fromUserId: this.identity.userId }
        : payload;
    const envelope: SignalEnvelope = {
      id: envelopeId(),
      topic,
      from: this.identity.deviceId,
      to,
      kind,
      payload: payloadWithSender,
      ttlMs: 30_000,
      createdAt: Date.now(),
    };
    void this.signaling.send(envelope).catch(() => undefined);
  }

  private clearTimer(timer: ReturnType<typeof setTimeout> | null): void {
    if (timer === null) return;
    clearTimeout(timer);
    this.timers.delete(timer);
  }

  private isP2pHealthy(): boolean {
    const pc = this.pc;
    return (
      !!pc &&
      pc.connectionState === 'connected' &&
      this.fixBudget > 0 &&
      this.zeroAudioWindows === 0
    );
  }

  private buildRelayDeps(): RelayDeps {
    return {
      identity: this.identity,
      send: (payload: ChunkPayload) => {
        if (this.target && this.targetTopic) this.send('chunk', this.targetTopic, this.target, payload);
      },
      onNote: (note) => this.dispatch({ type: 'MEDIA_NOTE', note }),
      onEstablished: () => {
        this.clearTimer(this.relayTimer);
        this.relayTimer = null;
        // Relay ishlayapti — WebRTC yo'li yopiladi, media stream saqlanadi.
        if (this.pc) this.closePeerKeepMedia();
        const status = this.getState().status;
        if (status === 'connecting' || status === 'ringing') {
          this.dispatch({ type: 'ACTIVE', remoteStream: null });
        }
      },
      onDenied: () => {
        // Qarshi tomon P2P ni sog'lom deb hisoblaydi — relay o'chiriladi,
        // WebRTC tiklanishiga qaytamiz (PC o'chirilmagan edi).
        this.relay?.stop();
        this.relay = null;
        this.relayLastTryAt = Date.now();
      },
      isP2pHealthy: () => this.isP2pHealthy(),
    };
  }

  /**
   * MediaGrid zaxira kanali: P2P ishlamasa qo'ng'iroq o'lmaydi — ovoz
   * signaling WebSocket oqimi orqali uzatiladi (TURN kerak emas).
   * Relay qo'llanmasa eski xatolik qaytariladi.
   */
  private async tryRelay(reason: string): Promise<void> {
    if (this.disposed || !this.target || !this.targetTopic) return;
    if (this.relay && (this.relay.phase === 'active' || this.relay.phase === 'negotiating')) return;
    const config = getGridConfig();
    if (!config?.relay || !relaySupported()) {
      this.closeConnection();
      this.dispatch({ type: 'END', error: reason });
      return;
    }
    if (Date.now() - this.relayLastTryAt < RELAY_RETRY_MS) return;
    this.relayLastTryAt = Date.now();
    if (!this.localStream?.getAudioTracks().length) {
      const kind = this.getState().kind;
      const stream = await this.acquireStream(kind === 'video' ? 'video' : 'audio');
      if (this.disposed) {
        stopStream(stream);
        return;
      }
      if (stream) {
        this.localStream = stream;
        this.applyLocalPreferences(stream);
        this.dispatch({ type: 'LOCAL_STREAM', stream });
      }
    }
    if (!this.localStream?.getAudioTracks().length) {
      this.closeConnection();
      this.dispatch({ type: 'END', error: reason });
      return;
    }
    const relay = new RelaySession(this.buildRelayDeps());
    this.relay = relay;
    relay.begin(this.localStream);
    if (relay.phase !== 'negotiating') {
      relay.stop();
      this.relay = null;
      this.closeConnection();
      this.dispatch({ type: 'END', error: reason });
      return;
    }
    this.clearTimer(this.relayTimer);
    const token = this.generation;
    this.relayTimer = this.later(() => {
      if (this.disposed || token !== this.generation) return;
      if (this.relay && this.relay.phase === 'active') return;
      this.relay?.stop();
      this.relay = null;
      this.closeConnection();
      this.dispatch({ type: 'END', error: reason });
    }, RELAY_TIMEOUT_MS);
  }

  /** Qarshi tomon relay so'raganda — biz ham sessiyani ochamiz. */
  private ensureRelayForHello(): void {
    if (this.relay || this.disposed) return;
    const config = getGridConfig();
    if (!config?.relay || !relaySupported()) return;
    if (!this.localStream?.getAudioTracks().length) return;
    const relay = new RelaySession(this.buildRelayDeps());
    this.relay = relay;
    relay.begin(this.localStream);
    if (relay.phase !== 'negotiating') {
      relay.stop();
      this.relay = null;
      return;
    }
    this.clearTimer(this.relayTimer);
    const token = this.generation;
    this.relayTimer = this.later(() => {
      if (this.disposed || token !== this.generation) return;
      if (this.relay && this.relay.phase === 'active') return;
      this.relay?.stop();
      this.relay = null;
    }, RELAY_TIMEOUT_MS);
  }

  private clearRingTimer(): void {
    this.clearTimer(this.ringTimer);
    this.ringTimer = null;
  }

  private clearRecoveryTimers(): void {
    this.clearRingTimer();
    this.clearTimer(this.offerTimer);
    this.offerTimer = null;
    this.clearTimer(this.connectTimer);
    this.connectTimer = null;
    this.clearTimer(this.disconnectTimer);
    this.disconnectTimer = null;
    if (this.watchTimer !== null) clearInterval(this.watchTimer);
    this.watchTimer = null;
  }

  private armConnectTimer(token: number): void {
    this.clearTimer(this.connectTimer);
    this.connectTimer = this.later(() => {
      if (this.disposed || token !== this.generation) return;
      if (this.getState().status === 'active') return;
      // MediaGrid: P2P o'rnamasa qo'ng'iroq o'lmaydi — relay zaxira kanali.
      void this.tryRelay('Ulanish vaqti tugadi, qayta urinib ko‘ring');
    }, CONNECT_TIMEOUT_MS);
  }

  private clearConnectTimer(): void {
    this.clearTimer(this.connectTimer);
    this.connectTimer = null;
  }

  /**
   * WebRTC yo'lini yopadi, lekin media stream va relay sessiyasini saqlaydi.
   * MediaGrid relay rejimiga o'tishda ishlatiladi.
   */
  private closePeerKeepMedia(): void {
    this.generation += 1;
    this.clearRecoveryTimers();
    for (const timer of [...this.timers]) {
      clearTimeout(timer);
      this.timers.delete(timer);
    }
    if (this.pc) {
      this.pc.onicecandidate = null;
      this.pc.ontrack = null;
      this.pc.onconnectionstatechange = null;
      this.pc.close();
      this.pc = null;
    }
    this.remoteMerged = null;
    this.queuedCandidates = [];
    this.lastOffer = null;
    this.lastHandledOfferSdp = null;
    this.lastHandledAnswerSdp = null;
    this.answerInFlight = false;
    this.remoteSends = null;
    this.remoteUfrag = null;
    this.localUfrag = null;
    this.connectedAt = 0;
    this.zeroAudioWindows = 0;
    this.videoBytes = -1;
    this.stalledVideoWindows = 0;
    this.contradictionWindows = 0;
    this.fixBudget = FIX_BUDGET;
    this.restartBudget = RESTART_BUDGET;
    this.lastRecoveryAt = 0;
  }

  private closeConnection(): void {
    if (this.relay) {
      this.relay.stop();
      this.relay = null;
    }
    this.clearTimer(this.relayTimer);
    this.relayTimer = null;
    this.closePeerKeepMedia();
    stopStream(this.localStream);
    this.localStream = null;
    this.pending = null;
    this.target = null;
    this.targetTopic = null;
    this.peerUserId = null;
    this.peerDevice = null;
    this.offerKind = null;
    this.lateMediaPending = false;
    this.peerMediaAt = null;
    this.peerMediaFlags = null;
    this.relayLastTryAt = 0;
  }

  private async createPeer(): Promise<RTCPeerConnection> {
    const pc = new RTCPeerConnection(await iceServerConfig());
    pc.onicecandidate = (event) => {
      if (!event.candidate || !this.target || !this.targetTopic || this.pc !== pc) return;
      const raw = event.candidate;
      const candidate: RTCIceCandidateInit =
        typeof raw.toJSON === 'function'
          ? raw.toJSON()
          : {
              candidate: raw.candidate,
              sdpMid: raw.sdpMid,
              sdpMLineIndex: raw.sdpMLineIndex,
              usernameFragment: raw.usernameFragment,
            };
      this.send('ice', this.targetTopic, this.target, { candidate });
    };
    pc.ontrack = (event) => {
      if (this.pc !== pc) return;
      const track = event.track;
      // Audio va video turli `event.streams[0]` obyektlarida kelsa ham UI
      // faqat bitta barqaror streamni ko'rsatadi. Track identifikatori stream
      // obyektida emas, trackning o'zida saqlanadi.
      if (!this.remoteMerged) {
        this.remoteMerged =
          typeof MediaStream !== 'undefined' ? new MediaStream() : (event.streams[0] ?? null);
      }
      const stream = this.remoteMerged;
      if (!stream) return;
      let changed = false;
      if (!stream.getTracks().includes(track) && typeof stream.addTrack === 'function') {
        stream.addTrack(track);
        changed = true;
      }
      if (typeof track.addEventListener === 'function') {
        track.addEventListener('ended', () => {
          if (this.pc !== pc || !this.remoteMerged) return;
          if (typeof this.remoteMerged.removeTrack === 'function' && this.remoteMerged.getTracks().includes(track)) {
            this.remoteMerged.removeTrack(track);
          }
          this.dispatch({ type: 'ACTIVE', remoteStream: this.remoteMerged });
        });
      }
      if (changed || this.getState().status !== 'active') {
        this.clearConnectTimer();
        this.dispatch({ type: 'ACTIVE', remoteStream: stream });
      }
    };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'connected') {
        this.clearConnectTimer();
        this.clearTimer(this.disconnectTimer);
        this.disconnectTimer = null;
        this.connectedAt = Date.now();
        this.videoBytes = -1;
        this.stalledVideoWindows = 0;
        // Bitrate/framerate parametrlari yakuniy muzokaradan keyin yana
        // qo'llanadi — ba'zi brauzerlar ularni faqat ulanishda saqlaydi.
        this.tuneSenders();
        // Kamera/mikrofon yo'q bo'lsa ontrack kelmaydi — ulanish o'rnashganida
        // qo'ng'iroqni "davom etyapti" holatiga o'tkazamiz.
        if (this.getState().status === 'connecting') {
          this.dispatch({ type: 'ACTIVE', remoteStream: this.remoteMerged ?? null });
        }
      } else if (pc.connectionState === 'disconnected') {
        this.clearTimer(this.disconnectTimer);
        this.disconnectTimer = this.later(() => {
          if (this.pc === pc) void this.recoverMedia('Ulanish vaqtincha uzildi');
        }, DISCONNECT_GRACE_MS);
      } else if (pc.connectionState === 'failed') {
        void this.recoverMedia('Ulanish uzildi');
      }
    };
    this.pc = pc;
    return pc;
  }

  /**
   * Media olishga ruxsat berilmaganda qo'ng'iroq o'lmaydi: qarama-qarshi
   * tomonning media'sini recvonly orqali olamiz, keyin track qo'shamiz.
   */
  private async acquireStream(kind: CallKind): Promise<MediaStream | null> {
    const devices = navigator.mediaDevices;
    if (!devices || typeof devices.getUserMedia !== 'function') return null;
    // getUserMedia atomik: kamera ishlamasa mikrofon ham yo'qoladi.
    // Shuning uchun avval audio+video, keyin faqat audio, keyin faqat video sinab ko'ramiz.
    const attempts: MediaStreamConstraints[] =
      kind === 'video'
        ? [
            { audio: AUDIO_CONSTRAINTS, video: VIDEO_CONSTRAINTS },
            { audio: AUDIO_CONSTRAINTS },
            { video: VIDEO_CONSTRAINTS },
          ]
        : [{ audio: AUDIO_CONSTRAINTS }];
    let lastError: unknown = null;
    let fallback: MediaStream | null = null;
    const merged = typeof MediaStream !== 'undefined' ? new MediaStream() : null;
    for (const constraints of attempts) {
      try {
        const stream = await devices.getUserMedia(constraints);
        fallback ??= stream;
        for (const track of stream.getTracks()) merged?.addTrack(track);
        if (kind !== 'video' || merged?.getVideoTracks().length) break;
      } catch (error) {
        lastError = error;
      }
    }
    if (!merged) {
      if (!fallback) {
        this.dispatch({
          type: 'MEDIA_NOTE',
          note: errorMessage(lastError, 'Kamera/mikrofon ochilmadi, faqat tinglaysiz'),
        });
      }
      return fallback;
    }
    if (!merged.getTracks().length) {
      this.dispatch({
        type: 'MEDIA_NOTE',
        note: errorMessage(lastError, 'Kamera/mikrofon ochilmadi, faqat tinglaysiz'),
      });
      return null;
    }
    if (kind === 'video' && !merged.getVideoTracks().length) {
      this.dispatch({
        type: 'MEDIA_NOTE',
        note: errorMessage(lastError, 'Kamera ochilmadi, video yuborilmayapti'),
      });
    }
    return merged;
  }

  private attachTracks(pc: RTCPeerConnection, stream: MediaStream | null, kind: CallKind): void {
    if (stream) {
      for (const track of stream.getTracks()) pc.addTrack(track, stream);
    }
    // Track hali yo'q bo'lsa ham yo'nalish sendrecv bo'lishi shart: aks holda
    // javob tomoni a=inactive qaytaradi va ikki tomonlama ovoz/video yo'qoladi.
    const addPending = (mediaKind: 'audio' | 'video'): void => {
      const addTransceiver = (pc as unknown as {
        addTransceiver?: (kind: 'audio' | 'video', init: { direction: 'sendrecv' }) => unknown;
      }).addTransceiver;
      if (typeof addTransceiver === 'function') {
        addTransceiver.call(pc, mediaKind, { direction: 'sendrecv' });
      }
    };
    if (!stream?.getAudioTracks().length) addPending('audio');
    if (kind === 'video' && !stream?.getVideoTracks().length) addPending('video');
  }

  /**
   * Foydalanuvchi media ruxsati kelishidan oldin mikrofon/kamerani o'chirgan
   * bo'lishi mumkin. Yangi trekni darhol shu holatga keltiramiz — aks holda
   * UI "o'chirilgan" ko'rsatib turadi, ovoz/kamera esa yuborilaveradi.
   */
  private applyLocalPreferences(stream: MediaStream | null): void {
    if (!stream) return;
    const state = this.getState();
    for (const track of stream.getAudioTracks()) track.enabled = !state.muted;
    for (const track of stream.getVideoTracks()) track.enabled = !state.cameraOff;
    applyContentHints(stream);
  }

  /**
   * Javob berishdan oldin transceiverlarni qayta sendrecv ga qaytaramiz:
   * setRemoteDescription ularni track yo'qligi sabab recvonly ga tushirib
   * qo'yadi, natijada javob a=inactive/recvonly bo'lib ovoz va video faqat
   * bir tomonga ketadi.
   */
  private prepareAnswerDirections(pc: RTCPeerConnection, remoteSdp: string): void {
    const getTransceivers = (pc as unknown as { getTransceivers?: () => RTCRtpTransceiver[] }).getTransceivers;
    if (typeof getTransceivers !== 'function') return;
    const remoteSends = parseSdpDirections(remoteSdp, 'send');
    for (const transceiver of getTransceivers.call(pc)) {
      const kind = transceiver.receiver?.track?.kind as 'audio' | 'video' | undefined;
      if (!kind || !remoteSends[kind]) continue;
      if (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive') {
        transceiver.direction = 'sendrecv';
      }
    }
  }

  /** Kech kelgan mediani mavjud transceiver ga joylaydi; takror addTrack qilmaydi. */
  private async addLocalTracks(stream: MediaStream): Promise<boolean> {
    const pc = this.pc;
    if (!pc || pc.signalingState === 'closed') return false;
    let dirty = false;
    const senders = typeof pc.getSenders === 'function' ? pc.getSenders() : [];
    const getTransceivers = (pc as unknown as { getTransceivers?: () => RTCRtpTransceiver[] }).getTransceivers;
    const transceivers = typeof getTransceivers === 'function' ? getTransceivers.call(pc) : [];
    for (const track of stream.getTracks()) {
      if (senders.some((sender) => sender.track === track)) continue;
      const kindSender = senders.find((sender) => sender.track?.kind === track.kind);
      if (kindSender && typeof kindSender.replaceTrack === 'function') {
        await kindSender.replaceTrack(track);
        continue;
      }
      const transceiver = transceivers.find(
        (item) =>
          item.receiver?.track?.kind === track.kind &&
          (item.direction === 'recvonly' ||
            item.direction === 'inactive' ||
            // Yangi sxema: track bo'sh bo'lsa ham transceiver sendrecv.
            item.direction === 'sendrecv' ||
            // Javob bergan tomonning yo'nalishi allaqachon sendonly:
            // unga yangi taklif yuborish shart emas, faqat track almashtiriladi.
            item.direction === 'sendonly'),
      );
      if (transceiver && typeof transceiver.sender?.replaceTrack === 'function') {
        await transceiver.sender.replaceTrack(track);
        if (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive') {
          transceiver.direction = 'sendrecv';
          dirty = true;
        }
        // sendrecv bo'lsa SDP allaqachon ikki tomonlama: replaceTrack yetarli.
      } else {
        pc.addTrack(track, stream);
        dirty = true;
      }
    }
    return dirty;
  }

  /**
   * Taklif yuborgan tomon qayta muzokarani boshlaydi. Javob bergan tomon
   * faqat signal beradi — aks holda ikki tomon bir vaqtda offer yuborib,
   * video kadrlari yo'qoladi.
   */
  private async negotiateLateMedia(dirty: boolean): Promise<void> {
    if (!dirty) return;
    if (this.isCaller) {
      this.lateMediaPending = true;
      await this.maybeRenegotiate();
    } else if (this.target && this.targetTopic) {
      this.send('restart', this.targetTopic, this.target, { reason: 'media' });
    }
  }

  /** Video va ovoz uchun barqaror bitrate/framerate o'rnatamiz. */
  private tuneSenders(): void {
    const pc = this.pc;
    if (!pc || typeof pc.getSenders !== 'function') return;
    for (const sender of pc.getSenders()) {
      const kind = sender.track?.kind;
      if (!kind || typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') continue;
      try {
        const params = sender.getParameters() as RTCRtpSendParameters & {
          degradationPreference?: string;
        };
        const encodings = params.encodings as
          | Array<RTCRtpEncodingParameters & { networkPriority?: string }>
          | undefined;
        if (!Array.isArray(encodings) || !encodings.length) continue;
        params.encodings = encodings.map((encoding) => ({
          ...encoding,
          active: true,
          maxBitrate: kind === 'video' ? VIDEO_MAX_BITRATE : AUDIO_MAX_BITRATE,
          ...(kind === 'video' ? { maxFramerate: 30 } : {}),
          priority: 'high',
          // Chrome tarmoq bo'g'ozida aynan shu oqimni birinchi bo'shatadi.
          networkPriority: 'high',
        }));
        // "balanced" — tarmoq tor bo'lganda na kadr muzlaydi, na tasvir
        // butunlay xiralashadi: sifat va silliqlik o'rtasida muvozanat.
        if (kind === 'video') params.degradationPreference = 'balanced';
        void sender.setParameters(params).catch(() => undefined);
      } catch {
        // Ba'zi brauzerlar encoding parametrlarini qo'llab-quvvatlamaydi.
      }
    }
  }

  /** Kech kelgan kamera/mikrofon uchun javob kutilgach qayta muzokara qilamiz. */
  private async maybeRenegotiate(): Promise<void> {
    const pc = this.pc;
    if (!pc || !this.lateMediaPending || pc.signalingState !== 'stable') return;
    this.lateMediaPending = false;
    await this.sendOffer(pc, this.generation, false, this.getState().kind);
  }

  /**
   * Taklif avval yuboriladi; kamera ruxsati keyin kelganda mediani shu
   * transceiverlarga joylaymiz. Shuning uchun foydalanuvchi kamerani ochishga
   * ulgurmay qolsa ham qo'ng'iroq kutib turmay boshlanadi.
   */
  private async attachLateMedia(kind: CallKind, token: number): Promise<void> {
    const stream = await this.acquireStream(kind);
    if (this.disposed || token !== this.generation) {
      stopStream(stream);
      return;
    }
    const pc = this.pc;
    if (!pc || !stream) {
      stopStream(stream);
      return;
    }
    this.localStream = stream;
    this.applyLocalPreferences(stream);
    this.dispatch({ type: 'LOCAL_STREAM', stream });
    const dirty = await this.addLocalTracks(stream);
    if (this.disposed || token !== this.generation || this.pc !== pc) return;
    this.tuneSenders();
    this.notifyPeerMedia();
    await this.negotiateLateMedia(dirty);
  }

  private async flushCandidates(pc: RTCPeerConnection): Promise<void> {
    this.remoteUfrag = sdpUfrag(pc.remoteDescription?.sdp);
    this.localUfrag = sdpUfrag(pc.localDescription?.sdp);
    const queued = this.queuedCandidates.splice(0);
    for (const candidate of queued) {
      if (candidate.usernameFragment && this.remoteUfrag && candidate.usernameFragment !== this.remoteUfrag) {
        continue; // eski ICE avlodi
      }
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        /* eskirgan yoki noto'g'ri nomzod */
      }
    }
  }

  private armOfferWatch(): void {
    this.clearTimer(this.offerTimer);
    const token = this.generation;
    this.offerTimer = this.later(() => {
      const pc = this.pc;
      if (this.disposed || token !== this.generation || !pc || !this.lastOffer || !this.target || !this.targetTopic) return;
      const state = (pc as unknown as { signalingState?: string }).signalingState ?? 'stable';
      if (state !== 'have-local-offer') return;
      this.send('offer', this.targetTopic, this.target, {
        sdp: this.lastOffer,
        callKind: this.offerKind ?? this.getState().kind,
        fromName: this.identity.displayName,
      });
      this.armOfferWatch();
    }, OFFER_RESEND_MS);
  }

  private async createOfferWithRetry(
    pc: RTCPeerConnection,
    options?: RTCOfferOptions,
  ): Promise<RTCSessionDescriptionInit> {
    try {
      return await pc.createOffer(options);
    } catch (error) {
      if (this.disposed || this.pc !== pc) throw error;
      await new Promise<void>((resolve) => this.later(resolve, CREATE_OFFER_RETRY_MS));
      return pc.createOffer(options);
    }
  }

  private async sendOffer(
    pc: RTCPeerConnection,
    token: number,
    restart = false,
    kind: CallKind = this.getState().kind,
  ): Promise<void> {
    if (this.disposed || token !== this.generation || this.pc !== pc || !this.target || !this.targetTopic) return;
    try {
      if (pc.signalingState === 'have-remote-offer') {
        await pc.setRemoteDescription({ type: 'rollback' } as RTCSessionDescriptionInit);
      }
      if (pc.signalingState !== 'stable') return;
      this.offerKind = kind;
      const offer = await this.createOfferWithRetry(pc, restart ? { iceRestart: true } : undefined);
      if (this.disposed || token !== this.generation || this.pc !== pc) return;
      await pc.setLocalDescription(offer);
      this.lastOffer = pc.localDescription ?? offer;
      this.localUfrag = sdpUfrag(pc.localDescription?.sdp);
      this.tuneSenders();
      this.send('offer', this.targetTopic, this.target, {
        sdp: this.lastOffer,
        callKind: this.offerKind ?? this.getState().kind,
        fromName: this.identity.displayName,
      });
      this.armOfferWatch();
    } catch {
      this.dispatch({ type: 'MEDIA_NOTE', note: 'Taklif yuborib bo\'lmadi' });
    }
  }

  private ownMedia(stream: MediaStream | null): MediaFlags {
    return {
      audio: !!stream?.getAudioTracks().some((track) => track.enabled),
      video: !!stream?.getVideoTracks().some((track) => track.enabled),
    };
  }

  private notifyPeerMedia(): void {
    if (!this.target || !this.targetTopic) return;
    this.send('media', this.targetTopic, this.target, this.ownMedia(this.localStream));
  }

  private shouldReceiveKind(kind: 'audio' | 'video'): boolean {
    if (this.remoteSends && !this.remoteSends[kind]) return false;
    return kind !== 'video' || this.getState().kind === 'video';
  }

  /** Ovoz baytlari kelmayotgan bo'lsa, cheklangan sonli qayta muzokara. */
  private async recoverMedia(reason: string, note = 'Ovoz qayta yo‘lga solinyapti…'): Promise<void> {
    const pc = this.pc;
    if (!pc || !this.target || !this.targetTopic) return;
    if (this.fixBudget <= 0) {
      // Tiklash byudjeti tugadi — MediaGrid relay zaxira kanali (qo'ng'iroq o'lmaydi).
      void this.tryRelay(reason);
      return;
    }
    const now = Date.now();
    if (now - this.lastRecoveryAt < RECOVERY_COOLDOWN_MS) return;
    this.lastRecoveryAt = now;
    this.fixBudget -= 1;
    const restart = this.restartBudget > 0;
    if (restart) {
      this.restartBudget -= 1;
      const restartIce = (pc as unknown as { restartIce?: () => void }).restartIce;
      if (typeof restartIce === 'function') restartIce.call(pc);
    }
    this.dispatch({ type: 'MEDIA_NOTE', note });
    if (this.isCaller) {
      await this.sendOffer(pc, this.generation, restart);
    } else {
      this.send('restart', this.targetTopic, this.target, { reason });
    }
  }

  private armWatchdog(): void {
    if (this.watchTimer !== null) clearInterval(this.watchTimer);
    const getStats = (this.pc as unknown as { getStats?: () => Promise<RTCStatsReport> })?.getStats;
    if (typeof getStats !== 'function') return;
    this.watchTimer = setInterval(() => {
      const pc = this.pc;
      if (!pc || pc.connectionState !== 'connected') return;
      // Relay rejimida WebRTC statistikasi qarama-qarshi emas — kuzatuvni to'xtatamiz.
      if (this.relay && this.relay.phase !== 'idle') return;
      void getStats.call(pc).then((report) => {
        if (this.pc !== pc || pc.connectionState !== 'connected') return;
        if ((pc.signalingState ?? 'stable') !== 'stable') return; // qayta muzokara davom etyapti
        // Dastlabki media oynasida hali baytlar kelmagan bo'lishi mumkin:
        // bu yerda tiklanish qilinsa, sog'lom qo'ng'iroq buziladi.
        if (this.connectedAt === 0) this.connectedAt = Date.now();
        if (Date.now() - this.connectedAt < CONNECT_MEDIA_GRACE_MS) return;
        let audioBytes = -1;
        let videoBytes = -1;
        report?.forEach?.((stat: { type?: string; kind?: string; bytesReceived?: number }) => {
          if (stat.type !== 'inbound-rtp' || typeof stat.bytesReceived !== 'number') return;
          if (stat.kind === 'audio' || stat.kind === undefined) {
            audioBytes = Math.max(audioBytes, stat.bytesReceived);
          } else if (stat.kind === 'video') {
            videoBytes = Math.max(videoBytes, stat.bytesReceived);
          }
        });
        // Ma'lumot yo'qligi ham "ovoz yo'q" hisoblanadi (v326 tuzatishi).
        const shouldWatch = this.shouldReceiveKind('audio');
        const peerMuted = this.peerMediaFlags?.audio === false;
        if (shouldWatch && !peerMuted && audioBytes <= 0) this.zeroAudioWindows += 1;
        else this.zeroAudioWindows = 0;

        if (this.zeroAudioWindows >= WATCH_THRESHOLD) {
          this.zeroAudioWindows = 0;
          void this.recoverMedia('Ovoz kelmayapti');
        } else {
          // Video baytlari ikki kuzatuv davrida ko'paymasa, kadr muzlab qolgan.
          const videoExpected = this.shouldReceiveKind('video') && this.peerMediaFlags?.video !== false;
          if (!videoExpected) {
            this.videoBytes = -1;
            this.stalledVideoWindows = 0;
          } else if (videoBytes > this.videoBytes) {
            this.videoBytes = videoBytes;
            this.stalledVideoWindows = 0;
          } else {
            this.stalledVideoWindows += 1;
          }
          if (this.stalledVideoWindows >= WATCH_THRESHOLD) {
            this.stalledVideoWindows = 0;
            void this.recoverMedia('Video to\'xtab qoldi', 'Video qayta yo‘lga solinyapti…');
          }
        }

        // SDP yo'nalishi bilan foydalanuvchi xabarining ziddiyati (v326 T3).
        const flags = this.peerMediaFlags;
        const sends = this.remoteSends;
        if (
          flags &&
          sends &&
          this.peerMediaAt !== null &&
          Date.now() - this.peerMediaAt > 3_000 &&
          ((flags.audio && !sends.audio) ||
            (flags.video && !sends.video) ||
            (!flags.audio && sends.audio && this.shouldReceiveKind('audio')))
        ) {
          this.contradictionWindows += 1;
          if (this.contradictionWindows >= WATCH_THRESHOLD) {
            this.contradictionWindows = 0;
            void this.recoverMedia('Media yo\'nalishi mos kelmayapti');
          }
        } else {
          this.contradictionWindows = 0;
        }
      }).catch(() => undefined);
    }, WATCH_INTERVAL_MS);
  }

  async startCall(peerId: ID, kind: CallKind, peerName = ''): Promise<void> {
    const status = this.getState().status;
    if (status === 'ringing' || status === 'connecting' || status === 'active') {
      this.dispatch({ type: 'BUSY' });
      return;
    }

    this.closeConnection();
    const token = this.generation;
    this.isCaller = true;
    try {
      this.target = peerId;
      this.targetTopic = SIGNAL_TOPIC.call(peerId);
      this.peerUserId = peerId;
      this.peerDevice = null;
      // Holat darrov yangilanadi: taklifdagi `callKind` va UI bir xil bo'ladi.
      this.dispatch({ type: 'START', peerId, kind, peerName, localStream: null });

      // Kamera ruxsati kutib turilmaydi: avval sendrecv transceiverlar bilan
      // taklif yuboriladi, media keyin replaceTrack bilan ulanadi.
      const pc = await this.createPeer();
      if (this.disposed || token !== this.generation) return;
      this.attachTracks(pc, null, kind);
      await this.sendOffer(pc, token, false, kind);
      if (this.disposed || token !== this.generation) return;

      this.armWatchdog();
      this.armConnectTimer(token);
      void this.attachLateMedia(kind, token);
    } catch (error) {
      if (this.disposed || token !== this.generation) return;
      this.closeConnection();
      this.dispatch({
        type: 'ERROR',
        error: errorMessage(error, 'Qo\'ng\'iroqni boshlab bo\'lmadi'),
      });
    }
  }

  async answerCall(accept: boolean): Promise<void> {
    const pending = this.pending;
    if (!pending) return;
    this.clearRingTimer();

    if (!accept) {
      this.send('leave', pending.replyTopic, pending.peerId, { declined: true });
      this.closeConnection();
      this.dispatch({ type: 'DECLINED' });
      return;
    }

    const token = this.generation;
    this.isCaller = false;
    try {
      // Avval javob yuboriladi, kamera keyin ulanadi: qo'ng'iroq darrov
      // ulanishni boshlaydi va video keyinroq qo'shiladi.
      const pc = await this.createPeer();
      if (this.disposed || token !== this.generation) return;
      this.target = pending.peerId;
      this.targetTopic = pending.replyTopic;
      this.peerUserId = pending.peerUserId;
      this.peerDevice = pending.peerDevice ?? pending.peerId;

      // Transceiverlarni taklif yaratadi; oldindan yaratish Chrome da
      // m-line'ga bog'lanmagan qo'shimcha transceiverlar hosil qiladi va
      // javob tomonining ovoz/videosi yuborilmay qoladi.
      await pc.setRemoteDescription(pending.sdp);
      if (this.disposed || token !== this.generation) return;
      const remoteSdp = pc.remoteDescription?.sdp ?? pending.sdp.sdp ?? '';
      this.prepareAnswerDirections(pc, remoteSdp);
      this.remoteSends = parseSdpDirections(remoteSdp, 'send');
      await this.flushCandidates(pc);
      const answer = await pc.createAnswer();
      if (this.disposed || token !== this.generation) return;
      await pc.setLocalDescription(answer);
      if (this.disposed || token !== this.generation) return;
      this.tuneSenders();

      this.pending = null;
      this.dispatch({ type: 'CONNECTING' });
      this.send('answer', pending.replyTopic, pending.peerId, {
        sdp: pc.localDescription ?? answer,
        callKind: pending.kind,
        fromName: this.identity.displayName,
      });
      this.armWatchdog();
      this.armConnectTimer(token);
      void this.attachLateMedia(pending.kind, token);
    } catch (error) {
      if (this.disposed || token !== this.generation) return;
      this.send('leave', pending.replyTopic, pending.peerId, { failed: true });
      this.closeConnection();
      this.dispatch({ type: 'ERROR', error: errorMessage(error, 'Qo\'ng\'iroqqa javob berib bo\'lmadi') });
    }
  }

  endCall(): void {
    if (this.target && this.targetTopic) {
      this.send('bye', this.targetTopic, this.target, { ended: true });
      this.send('leave', this.targetTopic, this.target, { ended: true });
      // Relay rejimida ham qarshi tomonni ovoz oqimini to'xtatamiz.
      this.send('chunk', this.targetTopic, this.target, { type: 'end' });
    } else if (this.pending) {
      this.send('leave', this.pending.replyTopic, this.pending.peerId, { ended: true });
    }
    this.closeConnection();
    this.dispatch({ type: 'RESET' });
  }

  toggleMute(): void {
    const track = this.localStream?.getAudioTracks()[0] ?? null;
    // track.enabled o'zgarishi SDP talab qilmaydi; takror addTrack qilish
    // transceiverni buzadi va ovozni yo'q qiladi.
    if (track) track.enabled = !track.enabled;
    this.dispatch({ type: 'MUTE', muted: track ? !track.enabled : !this.getState().muted });
    this.notifyPeerMedia();
  }

  toggleCamera(): void {
    const track = this.localStream?.getVideoTracks()[0] ?? null;
    if (track) {
      track.enabled = !track.enabled;
      this.dispatch({ type: 'CAMERA', cameraOff: !track.enabled });
      this.notifyPeerMedia();
      return;
    }
    if (this.getState().kind !== 'video') {
      this.dispatch({ type: 'CAMERA', cameraOff: !this.getState().cameraOff });
      return;
    }
    // Video qo'ng'iroqda kamera avval ochilmagan bo'lsa, tugmani bosganda
    // qayta so'raymiz — aks holda UI "kamera o'chiq" deb yolg'on ko'rsatadi.
    this.dispatch({ type: 'CAMERA', cameraOff: false });
    this.dispatch({ type: 'MEDIA_NOTE', note: 'Kamera ochilyapti…' });
    const token = this.generation;
    void this.navigatorCamera(token);
  }

  private async navigatorCamera(token: number): Promise<void> {
    const devices = navigator.mediaDevices;
    if (!devices || typeof devices.getUserMedia !== 'function') {
      this.dispatch({ type: 'MEDIA_NOTE', note: 'Kamera ochilmadi, video yuborilmayapti' });
      return;
    }
    try {
      const video = await devices.getUserMedia({ video: true });
      if (this.disposed || token !== this.generation) {
        stopStream(video);
        return;
      }
      const local = this.localStream ?? video;
      if (local !== video) {
        for (const track of video.getVideoTracks()) {
          if (typeof local.addTrack === 'function') local.addTrack(track);
        }
      }
      this.localStream = local;
      this.applyLocalPreferences(local);
      this.dispatch({ type: 'LOCAL_STREAM', stream: local });
      this.dispatch({ type: 'MEDIA_NOTE', note: null });
      const dirty = await this.addLocalTracks(local);
      if (this.disposed || token !== this.generation) return;
      this.tuneSenders();
      this.notifyPeerMedia();
      await this.negotiateLateMedia(dirty);
    } catch {
      this.dispatch({ type: 'MEDIA_NOTE', note: 'Kamera ochilmadi, video yuborilmayapti' });
    }
  }

  handleEnvelope(envelope: SignalEnvelope): void {
    if (this.disposed) return;
    if (envelope.from === this.identity.deviceId || envelope.from === this.identity.userId) return;
    if (this.seenSignals.has(envelope.id)) return;
    this.seenSignals.add(envelope.id);
    if (this.seenSignals.size > 500) {
      const oldest = this.seenSignals.values().next().value;
      if (oldest) this.seenSignals.delete(oldest);
    }
    // Qayta ulanishda kechikkan eski SDP/ICE paketlari tirik qo'ng'iroq sifatida qabul qilinmaydi.
    if (
      (envelope.kind === 'offer' || envelope.kind === 'answer' || envelope.kind === 'ice') &&
      Date.now() - envelope.createdAt > SIGNAL_FRESH_MS
    ) {
      return;
    }

    switch (envelope.kind) {
      case 'offer':
        this.handleOffer(envelope);
        break;
      case 'answer':
        void this.handleAnswer(envelope);
        break;
      case 'ice':
        this.handleIce(envelope);
        break;
      case 'media': {
        if (!isForSelf(envelope.to, this.identity)) return;
        const flags = parseMediaFlags(envelope.payload);
        if (!flags) return;
        this.peerMediaFlags = flags;
        this.peerMediaAt = Date.now();
        this.dispatch({ type: 'PEER_MEDIA', audio: flags.audio, video: flags.video });
        break;
      }
      case 'chunk': {
        // MediaGrid relay kanali: hello/accept/deny/data/end/ping.
        if (!isForSelf(envelope.to, this.identity)) return;
        if (this.peerDevice && !this.isPeerId(envelope.from)) return;
        const chunkPayload = asRecord(envelope.payload);
        if (!chunkPayload) return;
        if (chunkPayload.type === 'hello') {
          if (this.isP2pHealthy()) {
            // Bizning P2P tirik — relay shart emas.
            if (this.target && this.targetTopic) {
              this.send('chunk', this.targetTopic, this.target, { type: 'deny', reason: 'p2p-ok' });
            }
            return;
          }
          if (!this.relay) this.ensureRelayForHello();
        }
        if (chunkPayload.type === 'end' && this.relay) {
          this.relay.stop();
          this.relay = null;
          return;
        }
        this.relay?.handlePayload(envelope.payload);
        break;
      }
      case 'restart':
        if (!isForSelf(envelope.to, this.identity)) return;
        if (this.isCaller && this.pc) {
          void this.sendOffer(this.pc, this.generation, false, this.offerKind ?? this.getState().kind);
        }
        break;
      case 'leave':
      case 'bye':
        this.handleLeave(envelope);
        break;
      default:
        break;
    }
  }

  /** Tirik ulanishdagi qayta muzokara/ICE restart taklifini qabul qiladi. */
  private async handleRenegotiationOffer(
    envelope: SignalEnvelope,
    offer: { sdp: RTCSessionDescriptionInit; kind: CallKind },
  ): Promise<void> {
    const pc = this.pc;
    if (!pc || !this.target || !this.targetTopic) return;
    if (this.peerDevice && !this.isPeerId(envelope.from)) return;
    if (offer.sdp.sdp && offer.sdp.sdp === this.lastHandledOfferSdp) return;
    const token = this.generation;
    try {
      if (pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription({ type: 'rollback' } as RTCSessionDescriptionInit);
      }
      await pc.setRemoteDescription(offer.sdp);
      if (this.disposed || token !== this.generation || this.pc !== pc) return;
      const remoteSdp = pc.remoteDescription?.sdp ?? offer.sdp.sdp ?? '';
      this.prepareAnswerDirections(pc, remoteSdp);
      // Rol o'zgarmaydi: aks holda ikki tomon ham ICE restart yubormay qoladi.
      this.lastHandledOfferSdp = offer.sdp.sdp ?? null;
      this.remoteSends = parseSdpDirections(remoteSdp, 'send');
      await this.flushCandidates(pc);
      const answer = await pc.createAnswer();
      if (this.disposed || token !== this.generation || this.pc !== pc) return;
      await pc.setLocalDescription(answer);
      this.tuneSenders();
      this.clearTimer(this.offerTimer);
      this.offerTimer = null;
      this.send('answer', this.targetTopic, this.target, {
        sdp: pc.localDescription ?? answer,
        callKind: offer.kind,
        fromName: this.identity.displayName,
      });
    } catch {
      this.dispatch({ type: 'MEDIA_NOTE', note: 'Qayta muzokara bajarilmadi' });
    }
  }

  private handleOffer(envelope: SignalEnvelope): void {
    if (!isForSelf(envelope.to, this.identity)) return;
    const offer = parseOffer(envelope.payload);
    if (!offer) return;

    const status = this.getState().status;
    const samePeer =
      this.isPeerId(envelope.from) ||
      offer.fromUserId !== null && (offer.fromUserId === this.peerUserId || offer.fromUserId === this.target);

    // Mavjud ulanishga kelgan yangi taklif — bu yangi qo'ng'iroq emas, balki
    // qayta muzokara (ICE restart / kech kelgan media). Rad qilish video va
    // ovozni muzlatib qo'yadi.
    if (this.pc?.remoteDescription) {
      void this.handleRenegotiationOffer(envelope, offer);
      return;
    }

    if (status === 'ringing' || status === 'connecting' || status === 'active') {
      if (samePeer) {
        if (status === 'ringing' && this.pending) {
          // Taklif qayta yuborilganda turi ham yangilanishi mumkin:
          // audio sifatida kelgan eski taklif video qo'ng'iroqni yopib qo'ymasin.
          if (offer.kind !== this.pending.kind) {
            this.pending.kind = offer.kind;
            this.dispatch({ type: 'SET_KIND', kind: offer.kind });
          }
          if (offer.sdp.sdp !== this.pending.sdp.sdp) this.pending.sdp = offer.sdp;
          return;
        }
        // Beginlar orasidagi glare: o'z taklifimizni rollback qilib,
        // kelgan taklifga javob beramiz.
        if (this.pc) {
          void this.handleRenegotiationOffer(envelope, offer);
          return;
        }
        return;
      }
      this.send('leave', SIGNAL_TOPIC.call(envelope.from), envelope.from, { busy: true });
      this.closeConnection();
      this.dispatch({ type: 'BUSY' });
      return;
    }

    this.closeConnection();
    const token = this.generation;
    const peerUserId = offer.fromUserId ?? null;
    const pending: PendingOffer = {
      peerId: peerUserId ?? envelope.from,
      peerUserId,
      peerDevice: envelope.from,
      peerName: offer.fromName,
      kind: offer.kind,
      sdp: offer.sdp,
      replyTopic: SIGNAL_TOPIC.call(envelope.from),
    };
    this.pending = pending;
    this.peerUserId = peerUserId;
    this.peerDevice = envelope.from;
    this.dispatch({ type: 'INCOMING', peerId: pending.peerId, kind: pending.kind, peerName: pending.peerName });

    this.ringTimer = this.later(() => {
      if (this.disposed || token !== this.generation || this.pending !== pending) return;
      this.send('leave', pending.replyTopic, pending.peerId, { timeout: true });
      this.closeConnection();
      this.dispatch({ type: 'END', error: 'Qo\'ng\'iroq vaqti tugadi' });
    }, RING_TIMEOUT_MS);
  }

  private async handleAnswer(envelope: SignalEnvelope): Promise<void> {
    if (!isForSelf(envelope.to, this.identity)) return;
    const pc = this.pc;
    if (!pc || this.target === null) return;
    if (this.peerDevice && !this.isPeerId(envelope.from)) return;
    const answer = parseAnswer(envelope.payload);
    if (!answer) return;
    if (answer.sdp && answer.sdp === this.lastHandledAnswerSdp) return;
    if (this.answerInFlight) return;
    this.answerInFlight = true;
    try {
      if (!this.peerDevice) this.peerDevice = envelope.from;
      const token = this.generation;
      try {
        await pc.setRemoteDescription(answer);
      } catch {
        // Glare: eski taklif hali ham kuchda — rollback qilib javobni qayta qo'yamiz.
        const signalingState = (pc as unknown as { signalingState?: string }).signalingState ?? '';
        if (signalingState !== 'have-local-offer') return;
        try {
          const rollback = (pc as unknown as { setRemoteDescription: (d: unknown) => Promise<void> }).setRemoteDescription;
          await rollback.call(pc, { type: 'rollback' });
          await pc.setRemoteDescription(answer);
        } catch {
          this.dispatch({ type: 'MEDIA_NOTE', note: 'Ulanish javobi qayta ishlendi' });
          await pc.setRemoteDescription({ type: 'rollback' } as RTCSessionDescriptionInit).catch(() => undefined);
          this.lastOffer = null;
          await this.sendOffer(pc, token, true, this.offerKind ?? this.getState().kind);
          return;
        }
      }
      if (this.disposed || token !== this.generation || this.pc !== pc) return;
      // Faqat muvaffaqiyatli o'rnatilgan javobni eslab qolamiz: birinchi
      // urinish xatosi keyingi qayta yuborilgan javobni o'chirib qo'ymasligi kerak.
      this.lastHandledAnswerSdp = answer.sdp ?? null;
      this.remoteSends = parseSdpDirections(pc.remoteDescription?.sdp ?? answer.sdp, 'send');
      this.clearTimer(this.offerTimer);
      this.offerTimer = null;
      await this.flushCandidates(pc);
      this.tuneSenders();
      await this.maybeRenegotiate();
    } finally {
      this.answerInFlight = false;
    }
  }

  private handleIce(envelope: SignalEnvelope): void {
    if (!isForSelf(envelope.to, this.identity)) return;
    if (this.peerDevice && !this.isPeerId(envelope.from)) return;
    const candidate = parseCandidate(envelope.payload);
    if (!candidate) return;
    const pc = this.pc;
    const ufrag = candidate.usernameFragment;
    if (
      !pc ||
      !pc.remoteDescription ||
      (ufrag && this.remoteUfrag && ufrag !== this.remoteUfrag)
    ) {
      this.queuedCandidates.push(candidate);
      return;
    }
    void pc.addIceCandidate(candidate).catch(() => {
      // Nomzod javobdan oldin keldi yoki eski avlodga tegishli.
      this.queuedCandidates.push(candidate);
    });
  }

  private handleLeave(envelope: SignalEnvelope): void {
    if (!isForSelf(envelope.to, this.identity)) return;
    // Boshqa qurilmadan kelgan eski "leave" tirik qo'ng'iroqni yopmasligi kerak.
    // peerDevice hali noma'lum bo'lsa (masalan, rad etish/busy javobi), qabul qilamiz.
    if (this.peerDevice && !this.isPeerId(envelope.from)) return;
    const payload = asRecord(envelope.payload);
    this.closeConnection();
    if (payload?.declined === true) this.dispatch({ type: 'DECLINED' });
    else if (payload?.busy === true) this.dispatch({ type: 'BUSY' });
    else {
      this.dispatch({
        type: 'END',
        error: typeof payload?.error === 'string' ? payload.error : null,
      });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.closeConnection();
  }
}

export function createCallController(deps: CallControllerDeps): CallController {
  return new WebRtcCallController(deps);
}
