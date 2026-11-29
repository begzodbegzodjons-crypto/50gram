/**
 * Qo'ng'iroq WebRTC hayotiy tsikli.
 *
 * Eski ilovaning v325/v326 tuzatishlari to'liq port qilingan:
 *  - barcha ontrack treklari BITTA barqaror MediaStream ga yig'iladi;
 *  - mahalliy media yo'q bo'lsa recvonly transceiver qo'yiladi, keyin
 *    replaceTrack bilan to'ldirilib qayta muzokara qilinadi;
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
import { getTurnIceServers } from './turn';

const DEFAULT_STUN = 'stun:stun.l.google.com:19302';
const RING_TIMEOUT_MS = 25_000;
/** Signal buferidan qaytib kelgan eski takliflar yangi qo'ng'iroqni "band" qilib qo'ymasligi uchun. */
const SIGNAL_FRESH_MS = 60_000;
const OFFER_RESEND_MS = 6_000;
const CREATE_OFFER_RETRY_MS = 800;
const WATCH_INTERVAL_MS = 2_500;
const WATCH_THRESHOLD = 3;
const FIX_BUDGET = 2;
const RESTART_BUDGET = 3;
const DISCONNECT_GRACE_MS = 6_000;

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
  const servers: RTCIceServer[] = [{ urls: DEFAULT_STUN }];
  const custom = import.meta.env.VITE_STUN_URL;
  if (typeof custom === 'string' && custom.trim()) servers.push({ urls: custom.trim() });
  servers.push(...(await getTurnIceServers()));
  return { iceServers: servers };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null;
  return value as Record<string, unknown>;
}

function isForSelf(to: string | undefined, identity: Identity): boolean {
  return !to || to === identity.userId || to === identity.deviceId;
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

function parseOffer(payload: unknown): { sdp: RTCSessionDescriptionInit; kind: CallKind; fromName: string } | null {
  const record = asRecord(payload);
  if (!record) return null;
  const sdp = parseSdp(record.sdp, 'offer');
  if (!sdp) return null;
  return {
    sdp,
    kind: readKind(record.callKind),
    fromName: typeof record.fromName === 'string' ? record.fromName : '',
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

/** SDP dagi m-line yo'nalishlari (RFC 3264: ko'rsatilmasa sendrecv). */
export function parseSdpDirections(sdp: string | undefined | null): MediaFlags {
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
    const receive = direction[1] === 'sendrecv' || direction[1] === 'recvonly';
    if (current === 'audio') result.audio = receive;
    else result.video = receive;
  }
  // RFC 3264: m-line da yo'nalish ko'rsatilmasa sendrecv hisoblanadi.
  if (!declared.audio) result.audio = true;
  if (!declared.video && /\bm=video\b/.test(sdp)) result.video = true;
  return result;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}

function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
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
  private pending: PendingOffer | null = null;
  private queuedCandidates: RTCIceCandidateInit[] = [];
  private ringTimer: ReturnType<typeof setTimeout> | null = null;
  private offerTimer: ReturnType<typeof setTimeout> | null = null;
  private watchTimer: ReturnType<typeof setInterval> | null = null;
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private generation = 0;
  private disposed = false;
  private isCaller = false;
  private lastOffer: RTCSessionDescriptionInit | null = null;
  private answerDirs: MediaFlags | null = null;
  private peerMediaAt: number | null = null;
  private peerMediaFlags: MediaFlags | null = null;
  private zeroAudioWindows = 0;
  private contradictionWindows = 0;
  private fixBudget = FIX_BUDGET;
  private restartBudget = RESTART_BUDGET;

  constructor(deps: CallControllerDeps) {
    this.signaling = deps.signaling;
    this.identity = deps.identity;
    this.getState = deps.getState;
    this.dispatchAction = deps.dispatch;
  }

  private dispatch(action: CallAction): void {
    if (!this.disposed) this.dispatchAction(action);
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
    const envelope: SignalEnvelope = {
      id: envelopeId(),
      topic,
      from: this.identity.deviceId,
      to,
      kind,
      payload,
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

  private clearRingTimer(): void {
    this.clearTimer(this.ringTimer);
    this.ringTimer = null;
  }

  private clearRecoveryTimers(): void {
    this.clearRingTimer();
    this.clearTimer(this.offerTimer);
    this.offerTimer = null;
    this.clearTimer(this.disconnectTimer);
    this.disconnectTimer = null;
    if (this.watchTimer !== null) clearInterval(this.watchTimer);
    this.watchTimer = null;
  }

  private closeConnection(): void {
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
    stopStream(this.localStream);
    this.localStream = null;
    this.remoteMerged = null;
    this.queuedCandidates = [];
    this.pending = null;
    this.target = null;
    this.targetTopic = null;
    this.lastOffer = null;
    this.answerDirs = null;
    this.peerMediaAt = null;
    this.peerMediaFlags = null;
    this.zeroAudioWindows = 0;
    this.contradictionWindows = 0;
    this.fixBudget = FIX_BUDGET;
    this.restartBudget = RESTART_BUDGET;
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
      // Asosiy tuzatish: audio va video alohida ontrack larda, turli stream
      // obyektlari bilan kelsa ham BITTA stream saqlanadi.
      const stream =
        event.streams[0] ??
        this.remoteMerged ??
        (typeof MediaStream !== 'undefined' ? new MediaStream() : null);
      if (!stream) return;
      let changed = this.remoteMerged !== stream;
      if (this.remoteMerged && this.remoteMerged !== stream) {
        // Birinchi treck streams[0] bilan kelgan bo'lsa, keyingi treklarni
        // shu stream ga qo'shib, bitta obyekt saqlaymiz.
        for (const existing of this.remoteMerged.getTracks()) {
          if (!stream.getTracks().includes(existing) && typeof stream.addTrack === 'function') {
            stream.addTrack(existing);
            changed = true;
          }
        }
      }
      if (!stream.getTracks().includes(track) && typeof stream.addTrack === 'function') {
        stream.addTrack(track);
        changed = true;
      }
      this.remoteMerged = stream;
      if (changed || this.getState().status !== 'active') {
        this.dispatch({ type: 'ACTIVE', remoteStream: stream });
      }
    };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'connected') {
        this.clearTimer(this.disconnectTimer);
        this.disconnectTimer = null;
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
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await devices.getUserMedia({ audio: true, video: kind === 'video' });
      } catch (error) {
        if (attempt === 2) {
          this.dispatch({
            type: 'MEDIA_NOTE',
            note: errorMessage(error, 'Kamera/mikrofon ochilmadi, faqat tinglaysiz'),
          });
          return null;
        }
        await new Promise<void>((resolve) => this.later(resolve, 1200));
      }
    }
    return null;
  }

  private attachTracks(pc: RTCPeerConnection, stream: MediaStream | null, kind: CallKind): void {
    if (stream) {
      for (const track of stream.getTracks()) pc.addTrack(track, stream);
      return;
    }
    // Mahalliy media yo'q: m-line larni saqlab qolish uchun recvonly qo'yamiz.
    const addTransceiver = (pc as unknown as {
      addTransceiver?: (kind: 'audio' | 'video', init: { direction: 'recvonly' }) => unknown;
    }).addTransceiver;
    if (typeof addTransceiver !== 'function') return;
    addTransceiver.call(pc, 'audio', { direction: 'recvonly' });
    if (kind === 'video') addTransceiver.call(pc, 'video', { direction: 'recvonly' });
  }

  /** Kech kelgan mediani mavjud recvonly transceiver ga joylaydi. */
  private addLocalTracks(stream: MediaStream): boolean {
    const pc = this.pc;
    if (!pc) return false;
    let dirty = false;
    const getTransceivers = (pc as unknown as { getTransceivers?: () => RTCRtpTransceiver[] }).getTransceivers;
    if (typeof getTransceivers === 'function') {
      for (const track of stream.getTracks()) {
        const transceiver = getTransceivers.call(pc).find(
          (item) => item.receiver?.track?.kind === track.kind && (item.direction === 'recvonly' || item.direction === 'inactive'),
        );
        if (transceiver && typeof transceiver.sender?.replaceTrack === 'function') {
          void transceiver.sender.replaceTrack(track);
          transceiver.direction = 'sendrecv';
          dirty = true;
        } else {
          pc.addTrack(track, stream);
          dirty = true;
        }
      }
    } else {
      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
        dirty = true;
      }
    }
    return dirty;
  }

  private async flushCandidates(pc: RTCPeerConnection): Promise<void> {
    const queued = this.queuedCandidates.splice(0);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        /* eskirgan nomzodlar e'tiborga olinmaydi */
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
        callKind: this.getState().kind,
        fromName: this.identity.displayName,
      });
      this.armOfferWatch();
    }, OFFER_RESEND_MS);
  }

  private async createOfferWithRetry(pc: RTCPeerConnection): Promise<RTCSessionDescriptionInit> {
    try {
      return await pc.createOffer();
    } catch (error) {
      if (this.disposed || this.pc !== pc) throw error;
      await new Promise<void>((resolve) => this.later(resolve, CREATE_OFFER_RETRY_MS));
      return pc.createOffer();
    }
  }

  private async sendOffer(pc: RTCPeerConnection, token: number): Promise<void> {
    if (this.disposed || token !== this.generation || this.pc !== pc || !this.target || !this.targetTopic) return;
    let offer: RTCSessionDescriptionInit;
    try {
      offer = await this.createOfferWithRetry(pc);
    } catch {
      return;
    }
    if (this.disposed || token !== this.generation || this.pc !== pc) return;
    await pc.setLocalDescription(offer);
    this.lastOffer = pc.localDescription ?? offer;
    this.send('offer', this.targetTopic, this.target, {
      sdp: this.lastOffer,
      callKind: this.getState().kind,
      fromName: this.identity.displayName,
    });
    this.armOfferWatch();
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
    if (this.answerDirs && !this.answerDirs[kind]) return false;
    return kind !== 'video' || this.getState().kind === 'video';
  }

  /** Ovoz baytlari kelmayotgan bo'lsa, cheklangan sonli qayta muzokara. */
  private async recoverMedia(reason: string): Promise<void> {
    const pc = this.pc;
    if (!pc || !this.target || !this.targetTopic || this.fixBudget <= 0) {
      if (this.fixBudget <= 0) this.dispatch({ type: 'MEDIA_NOTE', note: reason });
      return;
    }
    if (this.restartBudget > 0) {
      this.restartBudget -= 1;
      const restartIce = (pc as unknown as { restartIce?: () => void }).restartIce;
      if (typeof restartIce === 'function') restartIce.call(pc);
    }
    this.dispatch({ type: 'MEDIA_NOTE', note: 'Ovoz qayta yo\'lga solinyapti…' });
    if (this.isCaller) {
      await this.sendOffer(pc, this.generation);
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
      if (!pc || pc.connectionState !== 'connected' || this.fixBudget <= 0) return;
      void getStats.call(pc).then((report) => {
        if (this.pc !== pc || pc.connectionState !== 'connected') return;
        let audioBytes = -1;
        report?.forEach?.((stat: { type?: string; kind?: string; bytesReceived?: number }) => {
          if (stat.type === 'inbound-rtp' && (stat.kind === 'audio' || stat.kind === undefined) && typeof stat.bytesReceived === 'number') {
            audioBytes = Math.max(audioBytes, stat.bytesReceived);
          }
        });
        // Ma'lumot yo'qligi ham "ovoz yo'q" hisoblanadi (v326 tuzatishi).
        const shouldWatch = this.shouldReceiveKind('audio');
        if (shouldWatch && audioBytes <= 0) this.zeroAudioWindows += 1;
        else this.zeroAudioWindows = 0;

        if (this.zeroAudioWindows >= WATCH_THRESHOLD) {
          this.zeroAudioWindows = 0;
          this.fixBudget -= 1;
          void this.recoverMedia('Ovoz kelmayapti');
        }

        // SDP yo'nalishi bilan foydalanuvchi xabarining ziddiyati (v326 T3).
        const flags = this.peerMediaFlags;
        if (
          flags &&
          this.peerMediaAt !== null &&
          Date.now() - this.peerMediaAt > 3_000 &&
          ((flags.audio && this.answerDirs?.audio === false) || (flags.video && this.answerDirs?.video === false) ||
            (!flags.audio && this.answerDirs?.audio === true && this.shouldReceiveKind('audio')))
        ) {
          this.contradictionWindows += 1;
          if (this.contradictionWindows >= WATCH_THRESHOLD) {
            this.contradictionWindows = 0;
            this.fixBudget -= 1;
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
      // Maxsus istisno: media olinmasa ham qo'ng'iroq boshlanadi (faqat recvonly).
      const stream = await this.acquireStream(kind);
      if (this.disposed || token !== this.generation) {
        stopStream(stream);
        return;
      }
      const pc = await this.createPeer();
      this.attachTracks(pc, stream, kind);
      this.localStream = stream;
      this.target = peerId;
      this.targetTopic = SIGNAL_TOPIC.call(peerId);

      await this.sendOffer(pc, token);
      if (this.disposed || token !== this.generation) return;

      this.dispatch({ type: 'START', peerId, kind, peerName, localStream: stream });
      this.notifyPeerMedia();
      this.armWatchdog();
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
      const stream = await this.acquireStream(pending.kind);
      if (this.disposed || token !== this.generation) {
        stopStream(stream);
        return;
      }
      const pc = await this.createPeer();
      this.attachTracks(pc, stream, pending.kind);
      this.localStream = stream;
      this.target = pending.peerId;
      this.targetTopic = pending.replyTopic;

      await pc.setRemoteDescription(pending.sdp);
      if (this.disposed || token !== this.generation) return;
      await this.flushCandidates(pc);
      const answer = await pc.createAnswer();
      if (this.disposed || token !== this.generation) return;
      await pc.setLocalDescription(answer);
      if (this.disposed || token !== this.generation) return;

      this.pending = null;
      this.dispatch({ type: 'CONNECTING' });
      this.send('answer', pending.replyTopic, pending.peerId, {
        sdp: pc.localDescription ?? answer,
        callKind: pending.kind,
        fromName: this.identity.displayName,
      });
      this.notifyPeerMedia();
      this.armWatchdog();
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
    } else if (this.pending) {
      this.send('leave', this.pending.replyTopic, this.pending.peerId, { ended: true });
    }
    this.closeConnection();
    this.dispatch({ type: 'RESET' });
  }

  toggleMute(): void {
    const track = this.localStream?.getAudioTracks()[0] ?? null;
    if (track) {
      track.enabled = !track.enabled;
      if (track.enabled && this.pc && this.localStream && this.addLocalTracks(this.localStream)) {
        void this.sendOffer(this.pc, this.generation);
      }
    }
    this.dispatch({ type: 'MUTE', muted: track ? !track.enabled : !this.getState().muted });
    this.notifyPeerMedia();
  }

  toggleCamera(): void {
    const track = this.localStream?.getVideoTracks()[0] ?? null;
    if (track) {
      track.enabled = !track.enabled;
      if (track.enabled && this.pc && this.localStream && this.addLocalTracks(this.localStream)) {
        void this.sendOffer(this.pc, this.generation);
      }
    }
    this.dispatch({ type: 'CAMERA', cameraOff: track ? !track.enabled : !this.getState().cameraOff });
    this.notifyPeerMedia();
  }

  handleEnvelope(envelope: SignalEnvelope): void {
    if (this.disposed) return;
    if (envelope.from === this.identity.deviceId || envelope.from === this.identity.userId) return;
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
      case 'restart':
        if (!isForSelf(envelope.to, this.identity)) return;
        if (this.isCaller && this.pc) void this.sendOffer(this.pc, this.generation);
        break;
      case 'leave':
      case 'bye':
        this.handleLeave(envelope);
        break;
      default:
        break;
    }
  }

  private handleOffer(envelope: SignalEnvelope): void {
    if (!isForSelf(envelope.to, this.identity)) return;
    const offer = parseOffer(envelope.payload);
    if (!offer) return;

    const status = this.getState().status;
    if (status === 'ringing' || status === 'connecting' || status === 'active') {
      // Bir xil qo'ng'iroq taklifining qayta yuborilishi (ICE/offer watch)
      // ikkinchi mustaqil qo'ng'iroq emas — "band" deb rad qilmaymiz.
      if (this.pending?.peerId === envelope.from || this.target === envelope.from) {
        if (status === 'ringing' && this.pending) this.pending.sdp = offer.sdp;
        return;
      }
      this.send('leave', SIGNAL_TOPIC.call(envelope.from), envelope.from, { busy: true });
      this.closeConnection();
      this.dispatch({ type: 'BUSY' });
      return;
    }

    this.closeConnection();
    const token = this.generation;
    const pending: PendingOffer = {
      peerId: envelope.from,
      peerName: offer.fromName,
      kind: offer.kind,
      sdp: offer.sdp,
      replyTopic: SIGNAL_TOPIC.call(envelope.from),
    };
    this.pending = pending;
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
    if (!this.pc || this.target === null) return;
    const answer = parseAnswer(envelope.payload);
    if (!answer) return;
    const pc = this.pc;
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
        return;
      }
    }
    if (this.disposed || token !== this.generation || this.pc !== pc) return;
    this.answerDirs = parseSdpDirections(pc.remoteDescription?.sdp ?? answer.sdp);
    this.clearTimer(this.offerTimer);
    this.offerTimer = null;
    await this.flushCandidates(pc);
  }

  private handleIce(envelope: SignalEnvelope): void {
    if (!isForSelf(envelope.to, this.identity)) return;
    const candidate = parseCandidate(envelope.payload);
    if (!candidate) return;
    const pc = this.pc;
    if (!pc || !pc.remoteDescription) {
      this.queuedCandidates.push(candidate);
      return;
    }
    void pc.addIceCandidate(candidate).catch(() => undefined);
  }

  private handleLeave(envelope: SignalEnvelope): void {
    if (!isForSelf(envelope.to, this.identity)) return;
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
