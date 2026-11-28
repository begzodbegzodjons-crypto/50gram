/**
 * Qo'ng'iroq WebRTC hayotiy tsikli. Signal orqali faqat SDP/ICE va
 * marshrutlash ma'lumotlari yuboriladi; ovoz/video to'g'ridan-to'g'ri tracklar
 * orqali boradi.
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

function envelopeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

async function iceServerConfig(): Promise<RTCConfiguration> {
  const servers: RTCIceServer[] = [{ urls: DEFAULT_STUN }];
  const custom = import.meta.env.VITE_STUN_URL;
  if (typeof custom === 'string' && custom.trim()) servers.push({ urls: custom.trim() });
  // TURN qo'shiladi, STUN har doim qoladi; xatolikda faqat STUN ishlatiladi.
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

function toCandidate(value: Record<string, unknown>): RTCIceCandidateInit | null {
  if (typeof value.candidate !== 'string') return null;
  return {
    candidate: value.candidate,
    sdpMid: typeof value.sdpMid === 'string' ? value.sdpMid : null,
    sdpMLineIndex: typeof value.sdpMLineIndex === 'number' ? value.sdpMLineIndex : null,
    usernameFragment: typeof value.usernameFragment === 'string' ? value.usernameFragment : null,
  };
}

function parseCandidate(payload: unknown): RTCIceCandidateInit | null {
  const record = asRecord(payload);
  if (!record) return null;
  const nested = asRecord(record.candidate);
  return nested ? toCandidate(nested) : toCandidate(record);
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
  private target: ID | null = null;
  private targetTopic: string | null = null;
  private pending: PendingOffer | null = null;
  private queuedCandidates: RTCIceCandidateInit[] = [];
  private ringTimer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private disposed = false;

  constructor(deps: CallControllerDeps) {
    this.signaling = deps.signaling;
    this.identity = deps.identity;
    this.getState = deps.getState;
    this.dispatchAction = deps.dispatch;
  }

  private dispatch(action: CallAction): void {
    if (!this.disposed) this.dispatchAction(action);
  }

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
    void this.signaling.send(envelope).catch(() => {
      this.dispatch({ type: 'ERROR', error: 'Signal xabari yuborilmadi' });
    });
  }

  private clearRingTimer(): void {
    if (this.ringTimer !== null) clearTimeout(this.ringTimer);
    this.ringTimer = null;
  }

  private closeConnection(): void {
    this.generation += 1;
    this.clearRingTimer();
    if (this.pc) {
      this.pc.onicecandidate = null;
      this.pc.ontrack = null;
      this.pc.onconnectionstatechange = null;
      this.pc.close();
      this.pc = null;
    }
    stopStream(this.localStream);
    this.localStream = null;
    this.queuedCandidates = [];
    this.pending = null;
    this.target = null;
    this.targetTopic = null;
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
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      this.dispatch({ type: 'ACTIVE', remoteStream: stream });
    };
    pc.onconnectionstatechange = () => {
      if (this.pc === pc && pc.connectionState === 'failed') {
        this.dispatch({ type: 'ERROR', error: 'Ulanish uzildi' });
      }
    };
    this.pc = pc;
    return pc;
  }

  private async acquireStream(kind: CallKind): Promise<MediaStream> {
    const devices = navigator.mediaDevices;
    if (!devices || typeof devices.getUserMedia !== 'function') {
      throw new Error('Qurilmada media kirishi mavjud emas');
    }
    return devices.getUserMedia({ audio: true, video: kind === 'video' });
  }

  private attachTracks(pc: RTCPeerConnection, stream: MediaStream): void {
    for (const track of stream.getTracks()) pc.addTrack(track, stream);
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

  async startCall(peerId: ID, kind: CallKind, peerName = ''): Promise<void> {
    const status = this.getState().status;
    if (status === 'ringing' || status === 'connecting' || status === 'active') {
      this.dispatch({ type: 'BUSY' });
      return;
    }

    this.closeConnection();
    const token = this.generation;
    try {
      const stream = await this.acquireStream(kind);
      if (this.disposed || token !== this.generation) {
        stopStream(stream);
        return;
      }
      const pc = await this.createPeer();
      this.attachTracks(pc, stream);
      this.localStream = stream;
      this.target = peerId;
      this.targetTopic = SIGNAL_TOPIC.call(peerId);

      const offer = await pc.createOffer();
      if (this.disposed || token !== this.generation) return;
      await pc.setLocalDescription(offer);
      if (this.disposed || token !== this.generation) return;

      this.dispatch({ type: 'START', peerId, kind, peerName, localStream: stream });
      this.send('offer', this.targetTopic, peerId, {
        sdp: pc.localDescription ?? offer,
        callKind: kind,
        fromName: this.identity.displayName,
      });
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
    try {
      const stream = await this.acquireStream(pending.kind);
      if (this.disposed || token !== this.generation) {
        stopStream(stream);
        return;
      }
      const pc = await this.createPeer();
      this.attachTracks(pc, stream);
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
    } catch (error) {
      if (this.disposed || token !== this.generation) return;
      this.send('leave', pending.replyTopic, pending.peerId, { failed: true });
      this.closeConnection();
      this.dispatch({ type: 'ERROR', error: errorMessage(error, 'Qo\'ng\'iroqqa javob berib bo\'lmadi') });
    }
  }

  endCall(): void {
    if (this.target && this.targetTopic) {
      this.send('leave', this.targetTopic, this.target, { ended: true });
    } else if (this.pending) {
      this.send('leave', this.pending.replyTopic, this.pending.peerId, { ended: true });
    }
    this.closeConnection();
    this.dispatch({ type: 'RESET' });
  }

  toggleMute(): void {
    const track = this.localStream?.getAudioTracks()[0] ?? null;
    if (track) track.enabled = !track.enabled;
    this.dispatch({ type: 'MUTE', muted: track ? !track.enabled : !this.getState().muted });
  }

  toggleCamera(): void {
    const track = this.localStream?.getVideoTracks()[0] ?? null;
    if (track) track.enabled = !track.enabled;
    this.dispatch({ type: 'CAMERA', cameraOff: track ? !track.enabled : !this.getState().cameraOff });
  }

  handleEnvelope(envelope: SignalEnvelope): void {
    if (this.disposed) return;
    if (envelope.from === this.identity.deviceId || envelope.from === this.identity.userId) return;

    switch (envelope.kind) {
      case 'offer':
        this.handleOffer(envelope);
        break;
      case 'answer':
        this.handleAnswer(envelope);
        break;
      case 'ice':
        this.handleIce(envelope);
        break;
      case 'leave':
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

    this.ringTimer = setTimeout(() => {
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
      if (this.disposed || token !== this.generation || this.pc !== pc) return;
      await this.flushCandidates(pc);
    } catch {
      this.dispatch({ type: 'ERROR', error: 'Ulanishni o\'rnatib bo\'lmadi' });
    }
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
