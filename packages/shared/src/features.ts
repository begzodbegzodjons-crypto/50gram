/**
 * 50gram feature contracts.
 * Har bir feature faqat shu ochiq kontraktlar orqali bog'lanadi.
 * Modullar ichki fayllarini boshqa modul import qila olmaydi.
 */
import type { ID } from './index';

export type Unsubscribe = () => void;

export interface Identity {
  userId: ID;
  deviceId: string;
  publicKeyJwk: JsonWebKey;
  displayName: string;
  avatarUrl?: string | null;
}

export interface PeerInfo {
  deviceId: string;
  userId: ID;
  displayName: string;
  online: boolean;
  connectedAt: number;
}

/** Wire ustidagi shifrlangan yozuv. Server bu tarkibni o'qiy olmaydi. */
export interface WireRecord {
  id: string;
  type: FeatureRecordType;
  scope: string;
  ownerId: ID;
  deviceId: string;
  lamport: number;
  createdAt: string;
  keyId: string;
  iv: string;
  ciphertext: string;
  signature: string;
}

export type FeatureRecordType =
  | 'message'
  | 'post'
  | 'story'
  | 'reel'
  | 'reaction'
  | 'notification'
  | 'key-share'
  | 'profile'
  | 'live-chat'
  | 'live-room'
  | 'file';

/** Modul ichida dekod qilingan ko'rinish. */
export interface StoredRecord<T = unknown> {
  id: string;
  type: FeatureRecordType;
  scope: string;
  ownerId: ID;
  deviceId: string;
  lamport: number;
  createdAt: string;
  payload: T;
}

export interface PutRecordInput<T = unknown> {
  type: FeatureRecordType;
  scope: string;
  payload: T;
  /** Agar xabar oluvchilar ma'lum bo'lsa, kalit ularga ham taqsimlanadi. */
  recipients?: ID[];
}

export interface RecordQuery {
  type?: FeatureRecordType;
  scope?: string;
  since?: number;
  limit?: number;
}

export interface BlobRef {
  id: string;
  keyId: string;
  mime: string;
  name?: string;
  size: number;
  chunkCount: number;
  createdAt: string;
}

export type MediaAttachmentKind = 'image' | 'video' | 'voice' | 'video-note' | 'file';

export interface MediaAttachment {
  kind: MediaAttachmentKind;
  ref: BlobRef;
  mime: string;
  name?: string;
  durationMs?: number;
  width?: number;
  height?: number;
}

export type SignalKind =
  | 'offer'
  | 'answer'
  | 'ice'
  | 'restart'
  | 'media'
  | 'chunk'
  | 'invite'
  | 'leave'
  | 'bye'
  | 'ping'
  | 'pong'
  | 'joined'
  | 'peer_left'
  | 'relay'
  | 'ack'
  | 'presence'
  | 'live-state';

/** Signal server faqat marshrutlash maydonlarini ko'radi, payload shifrlangan bo'lishi mumkin. */
export interface SignalEnvelope {
  id: string;
  topic: string;
  from: string;
  to?: string;
  kind: SignalKind;
  payload: unknown;
  ttlMs?: number;
  createdAt: number;
}

export interface SignalingClient {
  connect(userId: ID, deviceId: string): Promise<void>;
  join(topic: string): void;
  leave(topic: string): void;
  send(envelope: SignalEnvelope): Promise<void>;
  on(handler: (envelope: SignalEnvelope) => void): Unsubscribe;
  close(): void;
  isConnected(): boolean;
}

export interface P2PEngine {
  start(identity: Identity, signaling: SignalingClient): Promise<void>;
  stop(): void;
  putRecord<T>(input: PutRecordInput<T>): Promise<StoredRecord<T>>;
  listRecords<T>(query: RecordQuery): Promise<Array<StoredRecord<T>>>;
  deleteRecord(id: string): Promise<void>;
  onRecord(handler: (record: StoredRecord) => void): Unsubscribe;
  putBlob(blob: Blob, name?: string): Promise<BlobRef>;
  getBlob(ref: BlobRef | string): Promise<Blob | null>;
  ensureKey(scope: string, recipients?: ID[]): Promise<string>;
  peers(): PeerInfo[];
  onPeers(handler: (peers: PeerInfo[]) => void): Unsubscribe;
  publishRelay(topic: string, payload: unknown, ttlMs?: number): Promise<string>;
  resolvePeer(userId: ID): PeerInfo | null;
  self(): Identity;
}

export type CallKind = 'audio' | 'video';
export type CallStatus = 'idle' | 'ringing' | 'connecting' | 'active' | 'ended' | 'declined' | 'busy';

export interface CallState {
  status: CallStatus;
  kind: CallKind;
  peerId: ID | null;
  peerName: string;
  startedAt: number | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  /** Masofaviy media elementi ijro etila boshlagan (autoplay bloklanmagan). */
  remotePlaying: boolean;
  /** Qarama-qarshi tomon yuborayotgan media turlari (SDP bo'yicha). */
  peerMedia: { audio: boolean; video: boolean } | null;
  /** Tiklanish jarayoni haqida qisqa izoh (masalan, "ovoz qayta yo'lga solinyapti"). */
  mediaNote: string | null;
  muted: boolean;
  cameraOff: boolean;
  error: string | null;
}

export interface CallsFeature {
  init(ctx: { engine: P2PEngine; signaling: SignalingClient }): void;
  startCall(peerId: ID, kind: CallKind): Promise<void>;
  answerCall(accept: boolean): Promise<void>;
  endCall(): void;
  toggleMute(): void;
  toggleCamera(): void;
  /** Masofaviy media elementi ijroga tushganda UI dan xabar berish. */
  setRemotePlaying(playing: boolean): void;
  getState(): CallState;
  onState(handler: (state: CallState) => void): Unsubscribe;
}

export type LiveRole = 'host' | 'guest' | 'viewer';

export interface LiveRoom {
  id: string;
  title: string;
  channelId: string | null;
  hostId: ID;
  hostName: string;
  createdAt: string;
  guestIds: ID[];
  viewerCount: number;
  live: boolean;
}

export interface LiveChatItem {
  id: string;
  roomId: string;
  authorId: ID;
  authorName: string;
  text: string;
  createdAt: string;
}

export interface LiveState {
  room: LiveRoom | null;
  role: LiveRole;
  status: 'idle' | 'connecting' | 'live' | 'ended';
  localStream: MediaStream | null;
  remoteStreams: Array<{ peerId: ID; stream: MediaStream; name: string }>;
  chat: LiveChatItem[];
  error: string | null;
}

export interface LiveFeature {
  init(ctx: { engine: P2PEngine; signaling: SignalingClient }): void;
  createRoom(input: { id?: string; title: string; channelId?: string; withCamera: boolean; withMic: boolean }): Promise<LiveRoom>;
  joinRoom(roomId: string, role?: LiveRole, roomHint?: LiveRoom): Promise<void>;
  inviteGuest(peerId: ID): Promise<void>;
  sendChat(text: string): Promise<void>;
  leaveRoom(): void;
  getState(): LiveState;
  onState(handler: (state: LiveState) => void): Unsubscribe;
}

export interface CaptureState {
  recording: 'voice' | 'video-note' | null;
  elapsedMs: number;
  error: string | null;
}

export interface CaptureFeature {
  init(ctx: { engine: P2PEngine }): void;
  startVoice(): Promise<MediaAttachment>;
  startVideoNote(): Promise<MediaAttachment>;
  stop(): Promise<MediaAttachment | null>;
  cancel(): void;
  pickFiles(accept?: string): Promise<MediaAttachment[]>;
  getState(): CaptureState;
  onState(handler: (state: CaptureState) => void): Unsubscribe;
}

/** Feature o'rtasidagi yagona ochiq xabar kanali. */
export interface FeatureEventMap {
  'capture:attachment': MediaAttachment;
  'chat:send-attachment': { chatId: string; attachment: MediaAttachment; caption?: string };
  'call:incoming': { peerId: ID; kind: CallKind };
  'live:room-created': LiveRoom;
  'p2p:peer-update': PeerInfo[];
  'p2p:ready': Identity;
  'toast': { message: string; tone?: 'success' | 'error' | 'info' };
}

export const SIGNAL_TOPIC = {
  mesh: (userId: ID) => `mesh:${userId}`,
  call: (userId: ID) => `call:${userId}`,
  live: (roomId: string) => `live:${roomId}`,
} as const;
