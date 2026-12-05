/** WebRTC DataChannel mesh. Signal orqali faqat SDP/ICE marshrutlash ma'lumoti yuboriladi. */

import {
  SIGNAL_TOPIC,
  type ID,
  type Identity,
  type PeerInfo,
  type SignalEnvelope,
  type SignalKind,
  type SignalingClient,
  type Unsubscribe,
  type WireRecord,
} from '@50gram/shared';
import { randomId, toEcPublicJwk } from './crypto';
import { isStoredChunk, isWireRecord, type StoredChunk } from './db';

const CHANNEL_NAME = '50gram';
const MAX_PEERS = 8;
const MAX_SYNC_CHUNKS = 256;
const SIGNAL_KINDS = new Set<SignalKind>([
  'offer',
  'answer',
  'ice',
  'invite',
  'leave',
  'relay',
  'ack',
  'presence',
  'live-state',
]);

export interface MeshOptions {
  identity: () => Identity;
  getSummaries: () => Promise<Array<{ id: string; lamport: number }>>;
  getWires: (ids: string[]) => Promise<WireRecord[]>;
  acceptWire: (wire: WireRecord) => Promise<void>;
  getAllChunks: () => Promise<StoredChunk[]>;
  acceptChunk: (chunk: StoredChunk) => Promise<void>;
  deleteWire: (id: string) => Promise<void>;
  rememberIdentity: (identity: Identity) => Promise<void>;
  requestKey?: (scope: string, keyId: string, fromUserId: ID) => Promise<void>;
}

export interface MeshController {
  start(signaling: SignalingClient): void;
  stop(): void;
  peers(): PeerInfo[];
  onPeers(handler: (peers: PeerInfo[]) => void): Unsubscribe;
  sendWire(wire: WireRecord): void;
  sendChunk(chunk: StoredChunk): void;
  broadcastDelete(ids: string[]): void;
  requestKey(scope: string, keyId: string): void;
}

type MeshMessage =
  | { type: 'hello'; identity: Identity }
  | { type: 'summary'; items: Array<{ id: string; lamport: number }> }
  | { type: 'record'; wire: WireRecord }
  | { type: 'chunk'; chunk: StoredChunk }
  | { type: 'delete'; ids: string[] }
  | { type: 'key-request'; scope: string; keyId: string };

interface Session {
  deviceId: string;
  connection: RTCPeerConnection;
  channel: RTCDataChannel | null;
  userId: ID;
  displayName: string;
  connectedAt: number;
  online: boolean;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isIdentity(value: unknown): value is Identity {
  if (!isObject(value)) return false;
  return (
    typeof value.userId === 'string' &&
    typeof value.deviceId === 'string' &&
    typeof value.displayName === 'string' &&
    toEcPublicJwk(value.publicKeyJwk as JsonWebKey | undefined) !== null
  );
}

function isEnvelope(value: unknown): value is SignalEnvelope {
  if (!isObject(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.topic === 'string' &&
    typeof value.from === 'string' &&
    typeof value.createdAt === 'number' &&
    typeof value.kind === 'string' &&
    SIGNAL_KINDS.has(value.kind as SignalKind) &&
    isObject(value.payload)
  );
}

function isSdpPayload(value: unknown): value is { sdp: RTCSessionDescriptionInit } {
  if (!isObject(value) || !isObject(value.sdp)) return false;
  return (
    (value.sdp.type === 'offer' || value.sdp.type === 'answer') &&
    typeof value.sdp.sdp === 'string'
  );
}

function isIcePayload(value: unknown): value is { candidate: RTCIceCandidateInit | null } {
  if (!isObject(value)) return false;
  if (value.candidate === null) return true;
  return isObject(value.candidate) && typeof value.candidate.candidate === 'string';
}

function isSummaryPayload(value: unknown): value is Array<{ id: string; lamport: number }> {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        isObject(item) && typeof item.id === 'string' && typeof item.lamport === 'number' && Number.isFinite(item.lamport),
    )
  );
}

function parseMessage(raw: unknown): MeshMessage | null {
  if (typeof raw !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(parsed)) return null;
  if (parsed.type === 'hello' && isIdentity(parsed.identity)) return { type: 'hello', identity: parsed.identity };
  if (parsed.type === 'summary' && isSummaryPayload(parsed.items)) return { type: 'summary', items: parsed.items };
  if (parsed.type === 'record' && isWireRecord(parsed.wire)) return { type: 'record', wire: parsed.wire };
  if (parsed.type === 'chunk' && isStoredChunk(parsed.chunk)) return { type: 'chunk', chunk: parsed.chunk };
  if (parsed.type === 'delete' && Array.isArray(parsed.ids) && parsed.ids.every((id) => typeof id === 'string')) {
    return { type: 'delete', ids: parsed.ids as string[] };
  }
  if (parsed.type === 'key-request' && typeof parsed.scope === 'string' && typeof parsed.keyId === 'string') {
    return { type: 'key-request', scope: parsed.scope, keyId: parsed.keyId };
  }
  return null;
}

function stunUrl(): string {
  const configured = import.meta.env.VITE_STUN_URL;
  return typeof configured === 'string' && configured.trim() ? configured.trim() : 'stun:stun.l.google.com:19302';
}

/** Ikkala tomon bir vaqtda offer yubormasligi uchun deterministik tanlov. */
function shouldInitiate(localDeviceId: string, remoteDeviceId: string): boolean {
  return localDeviceId < remoteDeviceId;
}

export function createMeshController(options: MeshOptions): MeshController {
  const sessions = new Map<string, Session>();
  const peerHandlers = new Set<(peers: PeerInfo[]) => void>();
  let signaling: SignalingClient | null = null;
  let unsubscribe: Unsubscribe | null = null;
  let stopped = false;

  function emitPeers(): void {
    const list = peers();
    for (const handler of [...peerHandlers]) {
      try {
        handler(list);
      } catch {
        /* obunachi xatosi mesh ishiga ta'sir qilmaydi */
      }
    }
  }

  function peers(): PeerInfo[] {
    return [...sessions.values()]
      .sort((a, b) => (a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : 0))
      .map((session) => ({
        deviceId: session.deviceId,
        userId: session.userId,
        displayName: session.displayName || session.deviceId,
        online: session.online,
        connectedAt: session.connectedAt,
      }));
  }

  function sendSignal(kind: SignalKind, payload: Record<string, unknown>): void {
    const client = signaling;
    if (!client || stopped) return;
    const envelope: SignalEnvelope = {
      id: randomId(),
      topic: SIGNAL_TOPIC.mesh(options.identity().userId),
      from: options.identity().deviceId,
      kind,
      payload,
      createdAt: Date.now(),
    };
    void client.send(envelope).catch(() => undefined);
  }

  function send(session: Session, message: MeshMessage): void {
    if (session.channel?.readyState !== 'open' || stopped) return;
    try {
      session.channel.send(JSON.stringify(message));
    } catch {
      /* kanal yopilgan bo'lsa keyingi sinxronizatsiyada yuboriladi */
    }
  }

  function broadcast(message: MeshMessage): void {
    for (const session of sessions.values()) send(session, message);
  }

  function dropSession(deviceId: string): void {
    const session = sessions.get(deviceId);
    if (!session) return;
    sessions.delete(deviceId);
    try {
      session.channel?.close();
      session.connection.close();
    } catch {
      /* allaqachon yopilgan */
    }
    emitPeers();
  }

  function makeSession(deviceId: string, remote: Identity | null): Session | null {
    const existing = sessions.get(deviceId);
    if (existing) return existing;
    if (sessions.size >= MAX_PEERS) return null;
    const connection = new RTCPeerConnection({ iceServers: [{ urls: stunUrl() }] });
    const session: Session = {
      deviceId,
      connection,
      channel: null,
      userId: remote?.userId ?? '',
      displayName: remote?.displayName ?? '',
      connectedAt: Date.now(),
      online: false,
    };
    sessions.set(deviceId, session);
    connection.onicecandidate = (event) => {
      if (event.candidate) sendSignal('ice', { candidate: event.candidate.toJSON() });
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'failed' || connection.connectionState === 'closed') dropSession(deviceId);
      else emitPeers();
    };
    connection.ondatachannel = (event) => attachChannel(session, event.channel);
    emitPeers();
    return session;
  }

  function attachChannel(session: Session, channel: RTCDataChannel): void {
    session.channel = channel;
    channel.onopen = () => {
      session.online = true;
      session.connectedAt = Date.now();
      emitPeers();
      send(session, { type: 'hello', identity: options.identity() });
      void sendSummary(session);
    };
    channel.onclose = () => dropSession(session.deviceId);
    channel.onerror = () => dropSession(session.deviceId);
    channel.onmessage = (event: MessageEvent<unknown>) => {
      void handleMessage(session, event.data);
    };
  }

  async function sendSummary(session: Session): Promise<void> {
    try {
      const items = await options.getSummaries();
      send(session, { type: 'summary', items });
      const chunks = await options.getAllChunks();
      for (const chunk of chunks.slice(0, MAX_SYNC_CHUNKS)) send(session, { type: 'chunk', chunk });
    } catch {
      /* sinxronizatsiya keyingi ochilishda qaytadan boshlanadi */
    }
  }

  async function handleMessage(session: Session, raw: unknown): Promise<void> {
    const message = parseMessage(raw);
    if (!message) return;
    try {
      switch (message.type) {
        case 'hello':
          session.userId = message.identity.userId;
          session.displayName = message.identity.displayName;
          await options.rememberIdentity(message.identity);
          emitPeers();
          break;
        case 'summary': {
          const local = new Map((await options.getSummaries()).map((item) => [item.id, item.lamport]));
          const missing = message.items
            .filter((item) => (local.get(item.id) ?? -1) < item.lamport)
            .map((item) => item.id);
          const wires = await options.getWires(missing);
          for (const wire of wires) send(session, { type: 'record', wire });
          break;
        }
        case 'record':
          await options.acceptWire(message.wire);
          break;
        case 'chunk':
          await options.acceptChunk(message.chunk);
          break;
        case 'delete':
          for (const id of message.ids) await options.deleteWire(id);
          break;
        case 'key-request':
          await options.requestKey?.(message.scope, message.keyId, session.userId);
          break;
      }
    } catch {
      /* noto'g'ri yoki eskirgan xabar e'tiborga olinmaydi */
    }
  }

  async function initiate(deviceId: string, remote: Identity | null): Promise<void> {
    const session = makeSession(deviceId, remote);
    if (!session || session.channel) return;
    try {
      attachChannel(session, session.connection.createDataChannel(CHANNEL_NAME));
      const offer = await session.connection.createOffer();
      await session.connection.setLocalDescription(offer);
      const sdp = session.connection.localDescription?.toJSON();
      if (sdp) sendSignal('offer', { sdp });
    } catch {
      dropSession(deviceId);
    }
  }

  async function handleSignal(envelope: SignalEnvelope): Promise<void> {
    const deviceId = envelope.from;
    if (envelope.kind === 'offer') {
      if (!isSdpPayload(envelope.payload)) return;
      if (shouldInitiate(options.identity().deviceId, deviceId)) return;
      const session = makeSession(deviceId, null);
      if (!session) return;
      try {
        await session.connection.setRemoteDescription(envelope.payload.sdp);
        const answer = await session.connection.createAnswer();
        await session.connection.setLocalDescription(answer);
        const sdp = session.connection.localDescription?.toJSON();
        if (sdp) sendSignal('answer', { sdp });
      } catch {
        dropSession(deviceId);
      }
      return;
    }
    if (envelope.kind === 'answer') {
      if (!isSdpPayload(envelope.payload)) return;
      const session = sessions.get(deviceId);
      if (!session) return;
      try {
        await session.connection.setRemoteDescription(envelope.payload.sdp);
      } catch {
        /* noto'g'ri javob e'tiborga olinmaydi */
      }
      return;
    }
    if (envelope.kind === 'ice') {
      if (!isIcePayload(envelope.payload)) return;
      const session = sessions.get(deviceId);
      if (!session) return;
      try {
        await session.connection.addIceCandidate(envelope.payload.candidate);
      } catch {
        /* eskirgan ICE kandidati e'tiborga olinmaydi */
      }
    }
  }

  function handleEnvelope(envelope: SignalEnvelope): void {
    if (!isEnvelope(envelope) || stopped) return;
    const self = options.identity();
    if (envelope.from === self.deviceId) return;
    const meshTopic = SIGNAL_TOPIC.mesh(self.userId);
    if (envelope.kind === 'offer' || envelope.kind === 'answer' || envelope.kind === 'ice') {
      if (envelope.topic === meshTopic) void handleSignal(envelope);
      return;
    }
    if (envelope.kind === 'leave') {
      const payload = envelope.payload as Record<string, unknown>;
      if (typeof payload.deviceId === 'string') dropSession(payload.deviceId);
      return;
    }
    if (envelope.kind !== 'presence' || !envelope.topic.startsWith('mesh:')) return;
    const payload = envelope.payload as Record<string, unknown>;
    const remoteDeviceId = typeof payload.deviceId === 'string' ? payload.deviceId : null;
    const remoteUserId = typeof payload.userId === 'string' ? payload.userId : null;
    if (!remoteDeviceId || !remoteUserId || remoteDeviceId === self.deviceId) return;
    if (shouldInitiate(self.deviceId, remoteDeviceId) && !sessions.has(remoteDeviceId)) {
      void initiate(remoteDeviceId, null);
    }
  }

  return {
    start(client: SignalingClient): void {
      if (stopped) stopped = false;
      signaling = client;
      const topic = SIGNAL_TOPIC.mesh(options.identity().userId);
      client.join(topic);
      unsubscribe = client.on(handleEnvelope);
      sendSignal('presence', {
        deviceId: options.identity().deviceId,
        userId: options.identity().userId,
      });
    },
    stop(): void {
      stopped = true;
      unsubscribe?.();
      unsubscribe = null;
      if (signaling) signaling.leave(SIGNAL_TOPIC.mesh(options.identity().userId));
      signaling = null;
      for (const deviceId of [...sessions.keys()]) dropSession(deviceId);
    },
    peers,
    onPeers(handler: (peers: PeerInfo[]) => void): Unsubscribe {
      peerHandlers.add(handler);
      handler(peers());
      return () => peerHandlers.delete(handler);
    },
    sendWire(wire: WireRecord): void {
      if (isWireRecord(wire)) broadcast({ type: 'record', wire });
    },
    sendChunk(chunk: StoredChunk): void {
      if (isStoredChunk(chunk)) broadcast({ type: 'chunk', chunk });
    },
    broadcastDelete(ids: string[]): void {
      if (ids.length > 0) broadcast({ type: 'delete', ids: ids.filter((id) => typeof id === 'string') });
    },
    requestKey(scope: string, keyId: string): void {
      if (scope && keyId) broadcast({ type: 'key-request', scope, keyId });
    },
  };
}
