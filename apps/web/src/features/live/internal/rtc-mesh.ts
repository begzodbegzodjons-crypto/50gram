/**
 * Jonli efir uchun ulanishlar boshqaruvchisi.
 * Signal orqali faqat boshqaruv xabarlari, tavsiflar va kandidatlar yuboriladi.
 */
import type {
  ID,
  Identity,
  LiveChatItem,
  LiveRole,
  LiveRoom,
  LiveState,
  P2PEngine,
  SignalEnvelope,
  SignalingClient,
  StoredRecord,
  Unsubscribe,
} from '@50gram/shared';
import { SIGNAL_TOPIC } from '@50gram/shared';
import { getIceConfiguration } from '@/lib/turn';
import { initialLiveState, liveReducer, type LiveAction } from './reducer';

const MAX_GUESTS = 6;
const MAX_VIEWERS = 30;
const SIGNAL_TTL_MS = 60_000;

const MESSAGES = {
  mediaDenied: 'Kamera yoki mikrofon ruxsati berilmadi',
  mediaUnsupported: 'Bu brauzerda kamera yoki mikrofon mavjud emas',
  roomNotFound: 'Jonli efir topilmadi',
  roomEnded: 'Bu efir allaqachon tugagan',
  emptyTitle: 'Efir sarlavhasini kiriting',
  longChat: 'Xabar juda uzun (500 belgigacha)',
  joinFailed: 'Efirga qo‘shilishda xatolik yuz berdi',
  connectFailed: 'Ulanish o‘rnatilmadi',
  guestLimit: `Mehmonlar soni ${MAX_GUESTS} tadan oshmasligi kerak`,
  viewerLimit: `Tomoshabinlar soni ${MAX_VIEWERS} tadan oshmasligi kerak`,
  hostOnly: 'Faqat efir egasi mehmon taklif qilishi mumkin',
  selfInvite: 'O‘zingizni taklif qila olmaysiz',
  noRoom: 'Avval jonli efirga qo‘shiling',
  publishFailed: 'Efir ma’lumotlari saqlanmadi',
} as const;

type JsonObject = Record<string, unknown>;

export interface LiveMeshContext {
  engine: P2PEngine;
  signaling: SignalingClient;
}

/** LiveFeature ning tarmoqqa bog‘liq qismi. */
export interface LiveMesh {
  getState(): LiveState;
  onState(handler: (state: LiveState) => void): Unsubscribe;
  createRoom(input: { id?: string; title: string; channelId?: string; withCamera: boolean; withMic: boolean }): Promise<LiveRoom>;
  /** `roomHint` serverdagi efir ma'lumoti — mahalliy nusxa bo'lmasa ham qo'shilishga imkon beradi. */
  joinRoom(roomId: string, role?: LiveRole, roomHint?: LiveRoom): Promise<void>;
  inviteGuest(peerId: ID): Promise<void>;
  sendChat(text: string): Promise<void>;
  leaveRoom(): void;
  dispose(): void;
}

interface PeerLink {
  deviceId: string;
  userId: ID;
  name: string;
  role: LiveRole;
  pc: RTCPeerConnection;
  iceQueue: RTCIceCandidateInit[];
  remoteStream: MediaStream | null;
}

function asObject(value: unknown): JsonObject | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as JsonObject;
}

function readString(source: JsonObject, key: string): string | null {
  const value = source[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readRole(value: unknown): LiveRole | null {
  return value === 'host' || value === 'guest' || value === 'viewer' ? value : null;
}

function parseRoom(payload: unknown): LiveRoom | null {
  const data = asObject(payload);
  if (!data) return null;
  const id = readString(data, 'id');
  const title = readString(data, 'title');
  const hostId = readString(data, 'hostId');
  const hostName = readString(data, 'hostName');
  const createdAt = readString(data, 'createdAt');
  if (!id || !title || !hostId || !hostName || !createdAt) return null;

  const rawGuests = data.guestIds;
  const guestIds = Array.isArray(rawGuests)
    ? rawGuests.filter((item): item is string => typeof item === 'string' && item.length > 0)
    : [];
  const rawCount = data.viewerCount;
  const viewerCount =
    typeof rawCount === 'number' && Number.isFinite(rawCount) ? Math.max(0, Math.floor(rawCount)) : 0;
  const channelId = readString(data, 'channelId');

  return {
    id,
    title,
    channelId,
    hostId,
    hostName,
    createdAt,
    guestIds: [...new Set(guestIds)],
    viewerCount,
    live: data.live === true,
  };
}

function parseChat(payload: unknown, id: string, roomId: string, fallbackCreatedAt: string): LiveChatItem | null {
  const data = asObject(payload);
  if (!data) return null;
  const authorId = readString(data, 'authorId');
  const authorName = readString(data, 'authorName');
  const text = readString(data, 'text');
  if (!authorId || !authorName || !text) return null;
  return {
    id,
    roomId,
    authorId,
    authorName,
    text,
    createdAt: readString(data, 'createdAt') ?? fallbackCreatedAt,
  };
}

function parseSession(value: unknown): RTCSessionDescriptionInit | null {
  const data = asObject(value);
  if (!data) return null;
  const type = readString(data, 'type');
  const sdp = readString(data, 'sdp');
  if (!sdp || (type !== 'offer' && type !== 'answer')) return null;
  return { type, sdp };
}

function parseCandidate(value: unknown): RTCIceCandidateInit | null {
  const data = asObject(value);
  if (!data) return null;
  const candidate = readString(data, 'candidate');
  if (!candidate) return null;
  const result: RTCIceCandidateInit = { candidate };
  const sdpMid = readString(data, 'sdpMid');
  if (sdpMid) result.sdpMid = sdpMid;
  const sdpMLineIndex = data.sdpMLineIndex;
  if (typeof sdpMLineIndex === 'number' && Number.isInteger(sdpMLineIndex)) result.sdpMLineIndex = sdpMLineIndex;
  const usernameFragment = readString(data, 'usernameFragment');
  if (usernameFragment) result.usernameFragment = usernameFragment;
  return result;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function roomScope(roomId: string): string {
  return SIGNAL_TOPIC.live(roomId);
}

function matchesRoom(data: JsonObject, roomId: string): boolean {
  const payloadRoomId = readString(data, 'roomId');
  return !payloadRoomId || payloadRoomId === roomId;
}

export function createLiveMesh(context: LiveMeshContext): LiveMesh {
  const { engine, signaling } = context;
  const identity: Identity = engine.self();

  let state: LiveState = initialLiveState;
  let roomId: string | null = null;
  let localStream: MediaStream | null = null;
  let selfRole: LiveRole = 'viewer';
  const handlers = new Set<(next: LiveState) => void>();
  const links = new Map<string, PeerLink>();
  const viewers = new Set<string>();

  function dispatch(action: LiveAction): void {
    state = liveReducer(state, action);
    for (const handler of [...handlers]) handler(state);
  }

  function fail(action: LiveAction | null, error: unknown, fallback: string): string {
    const message = errorMessage(error, fallback);
    if (action) dispatch(action);
    dispatch({ type: 'error', message });
    return message;
  }

  async function send(kind: SignalEnvelope['kind'], to: string | undefined, payload: JsonObject): Promise<void> {
    if (!roomId) return;
    const envelope: SignalEnvelope = {
      id: makeId(),
      topic: SIGNAL_TOPIC.live(roomId),
      from: identity.deviceId,
      ...(to ? { to } : {}),
      kind,
      payload,
      ttlMs: SIGNAL_TTL_MS,
      createdAt: Date.now(),
    };
    await signaling.send(envelope);
  }

  function addressedTo(envelope: SignalEnvelope): boolean {
    const to = envelope.to;
    return !to || to === identity.deviceId || to === identity.userId;
  }

  async function requestMedia(withCamera: boolean, withMic: boolean): Promise<MediaStream> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error(MESSAGES.mediaUnsupported);
    }
    try {
      return await navigator.mediaDevices.getUserMedia({ video: withCamera, audio: withMic });
    } catch {
      throw new Error(MESSAGES.mediaDenied);
    }
  }

  async function publishRoom(room: LiveRoom): Promise<void> {
    if (roomId !== room.id) return;
    dispatch({ type: 'room-updated', room });
    await engine.putRecord<LiveRoom>({ type: 'live-room', scope: roomScope(room.id), payload: room });
  }

  function removeLink(deviceId: string): void {
    const link = links.get(deviceId);
    if (!link) return;
    links.delete(deviceId);
    try {
      link.pc.close();
    } catch {
      /* ulanish allaqachon yopilgan */
    }
    dispatch({ type: 'remote-stream-removed', peerId: link.userId });
  }

  function attachLocalTracks(pc: RTCPeerConnection): void {
    if (!localStream) return;
    const kinds = new Set(
      pc.getSenders()
        .map((sender) => sender.track?.kind)
        .filter((kind): kind is string => Boolean(kind)),
    );
    for (const track of localStream.getTracks()) {
      if (kinds.has(track.kind)) continue;
      pc.addTrack(track, localStream);
      kinds.add(track.kind);
    }
  }

  function ensureRecvOnly(pc: RTCPeerConnection): void {
    if (pc.getTransceivers().length > 0) return;
    pc.addTransceiver('video', { direction: 'recvonly' });
    pc.addTransceiver('audio', { direction: 'recvonly' });
  }

  async function registerLink(deviceId: string, userId: ID, name: string, role: LiveRole): Promise<PeerLink> {
    const existing = links.get(deviceId);
    if (existing) return existing;

    // Qo'ng'iroqlar bilan bir xil STUN/TURN: faqat STUN bilan tor NAT ortidagi
    // tomoshabin video oqimini ololmay qolardi.
    const pc = new RTCPeerConnection(await getIceConfiguration());
    const link: PeerLink = { deviceId, userId, name, role, pc, iceQueue: [], remoteStream: null };
    links.set(deviceId, link);

    pc.onicecandidate = (event: RTCPeerConnectionIceEvent) => {
      if (!event.candidate || !roomId) return;
      const candidate: JsonObject = {
        roomId,
        peerId: identity.deviceId,
        candidate: event.candidate.toJSON(),
      };
      void send('ice', deviceId, candidate).catch(() => undefined);
    };

    pc.ontrack = (event: RTCTrackEvent) => {
      const stream = event.streams[0] ?? link.remoteStream ?? new MediaStream([event.track]);
      link.remoteStream = stream;
      dispatch({ type: 'remote-stream-added', peerId: link.userId, name: link.name, stream });
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') removeLink(deviceId);
    };

    return link;
  }

  async function flushIce(link: PeerLink): Promise<void> {
    if (!link.pc.remoteDescription) return;
    const queued = link.iceQueue.splice(0);
    for (const candidate of queued) {
      try {
        await link.pc.addIceCandidate(candidate);
      } catch {
        /* eskirgan kandidat tashlab yuboriladi */
      }
    }
  }

  async function createOfferTo(deviceId: string, userId: ID, name: string, role: LiveRole): Promise<void> {
    const currentRoomId = roomId;
    if (!currentRoomId || deviceId === identity.deviceId || links.has(deviceId)) return;
    const link = await registerLink(deviceId, userId, name, role);
    if (selfRole === 'viewer') ensureRecvOnly(link.pc);
    else attachLocalTracks(link.pc);

    const offer = await link.pc.createOffer();
    await link.pc.setLocalDescription(offer);
    const local = link.pc.localDescription;
    if (!local?.sdp) return;
    await send('offer', deviceId, {
      roomId: currentRoomId,
      peerId: identity.deviceId,
      userId: identity.userId,
      name: identity.displayName,
      sdp: { type: local.type, sdp: local.sdp },
    });
  }

  async function loadRoom(id: string): Promise<LiveRoom | null> {
    const records = await engine.listRecords<LiveRoom>({ type: 'live-room', scope: roomScope(id), limit: 20 });
    const parsed: Array<{ room: LiveRoom; lamport: number; createdAt: string }> = [];
    for (const record of records) {
      const room = parseRoom(record.payload);
      if (room && room.id === id) parsed.push({ room, lamport: record.lamport, createdAt: record.createdAt });
    }
    parsed.sort((a, b) => b.lamport - a.lamport || b.createdAt.localeCompare(a.createdAt));
    return parsed[0]?.room ?? null;
  }

  async function handleInvite(envelope: SignalEnvelope, data: JsonObject): Promise<void> {
    const currentRoomId = roomId;
    if (!currentRoomId || !matchesRoom(data, currentRoomId)) return;
    const role = readRole(data.role) ?? 'viewer';
    const peerDevice = readString(data, 'peerId') ?? envelope.from;
    const peerUserId = readString(data, 'userId') ?? peerDevice;
    const peerName = readString(data, 'name') ?? 'Foydalanuvchi';

    if (data.initiator === true) {
      const targetDevice = readString(data, 'targetDevice') ?? peerDevice;
      const targetUserId = readString(data, 'targetUserId') ?? peerUserId;
      const targetName = readString(data, 'targetName') ?? peerName;
      await createOfferTo(targetDevice, targetUserId, targetName, 'guest');
      return;
    }

    if (selfRole !== 'host' || !state.room) return;

    if (role === 'guest') {
      if (!state.room.guestIds.includes(peerUserId) && state.room.guestIds.length >= MAX_GUESTS) {
        await send('live-state', peerDevice, { roomId: currentRoomId, message: MESSAGES.guestLimit });
        dispatch({ type: 'error', message: MESSAGES.guestLimit });
        return;
      }
      if (!state.room.guestIds.includes(peerUserId)) {
        try {
          await publishRoom({ ...state.room, guestIds: [...state.room.guestIds, peerUserId] });
        } catch (error) {
          fail(null, error, MESSAGES.publishFailed);
          return;
        }
      }
    } else if (role === 'viewer') {
      const atLimit = viewers.has(peerDevice) || viewers.size >= MAX_VIEWERS || state.room.viewerCount >= MAX_VIEWERS;
      if (atLimit) {
        await send('live-state', peerDevice, { roomId: currentRoomId, message: MESSAGES.viewerLimit });
        dispatch({ type: 'error', message: MESSAGES.viewerLimit });
        return;
      }
      viewers.add(peerDevice);
      try {
        await publishRoom({
          ...state.room,
          viewerCount: Math.max(state.room.viewerCount + 1, viewers.size),
        });
      } catch (error) {
        fail(null, error, MESSAGES.publishFailed);
        return;
      }
    }

    await createOfferTo(peerDevice, peerUserId, peerName, role);

    if (role === 'guest') {
      for (const [deviceId, link] of links) {
        if (deviceId === peerDevice || link.role !== 'guest') continue;
        await send('invite', deviceId, {
          roomId: currentRoomId,
          role: 'guest',
          peerId: identity.deviceId,
          userId: identity.userId,
          name: identity.displayName,
          initiator: true,
          targetDevice: peerDevice,
          targetUserId: peerUserId,
          targetName: peerName,
        });
      }
    }
  }

  async function handleOffer(envelope: SignalEnvelope, data: JsonObject): Promise<void> {
    const currentRoomId = roomId;
    if (!currentRoomId || !matchesRoom(data, currentRoomId)) return;
    const sdp = parseSession(data.sdp);
    const peerDevice = readString(data, 'peerId') ?? envelope.from;
    if (!sdp || !peerDevice) return;

    const link = await registerLink(
      peerDevice,
      readString(data, 'userId') ?? peerDevice,
      readString(data, 'name') ?? 'Foydalanuvchi',
      selfRole,
    );
    if (link.pc.remoteDescription) return;
    if (selfRole === 'viewer') ensureRecvOnly(link.pc);
    else attachLocalTracks(link.pc);

    try {
      await link.pc.setRemoteDescription(sdp);
      await flushIce(link);
      const answer = await link.pc.createAnswer();
      await link.pc.setLocalDescription(answer);
      const local = link.pc.localDescription;
      if (local?.sdp) {
        await send('answer', peerDevice, {
          roomId: currentRoomId,
          peerId: identity.deviceId,
          userId: identity.userId,
          name: identity.displayName,
          sdp: { type: local.type, sdp: local.sdp },
        });
      }
      dispatch({ type: 'connected' });
    } catch (error) {
      fail(null, error, MESSAGES.connectFailed);
    }
  }

  async function handleAnswer(envelope: SignalEnvelope, data: JsonObject): Promise<void> {
    const currentRoomId = roomId;
    if (!currentRoomId || !matchesRoom(data, currentRoomId)) return;
    const sdp = parseSession(data.sdp);
    const peerDevice = readString(data, 'peerId') ?? envelope.from;
    const link = links.get(peerDevice);
    if (!sdp || !link || link.pc.remoteDescription) return;
    try {
      await link.pc.setRemoteDescription(sdp);
      await flushIce(link);
      dispatch({ type: 'connected' });
    } catch (error) {
      fail(null, error, MESSAGES.connectFailed);
    }
  }

  async function handleIce(envelope: SignalEnvelope, data: JsonObject): Promise<void> {
    const currentRoomId = roomId;
    if (!currentRoomId || !matchesRoom(data, currentRoomId)) return;
    const candidate = parseCandidate(data.candidate);
    const peerDevice = readString(data, 'peerId') ?? envelope.from;
    const link = links.get(peerDevice);
    if (!candidate || !link) return;
    if (!link.pc.remoteDescription) {
      link.iceQueue.push(candidate);
      return;
    }
    try {
      await link.pc.addIceCandidate(candidate);
    } catch {
      /* eskirgan kandidat tashlab yuboriladi */
    }
  }

  function handleLeave(envelope: SignalEnvelope, data: JsonObject): void {
    const currentRoomId = roomId;
    if (!currentRoomId || !matchesRoom(data, currentRoomId)) return;
    const peerDevice = readString(data, 'peerId') ?? envelope.from;
    const peerUserId = readString(data, 'userId') ?? peerDevice;
    const leavingRole = readRole(data.role);
    const link = links.get(peerDevice);
    const wasViewer = link?.role === 'viewer' || leavingRole === 'viewer';

    if (leavingRole === 'host' && selfRole !== 'host') {
      leaveRoom();
      return;
    }
    removeLink(peerDevice);
    viewers.delete(peerDevice);

    if (selfRole !== 'host' || !state.room) return;
    const guestIds = state.room.guestIds.filter((id) => id !== peerUserId);
    const viewerCount = wasViewer ? Math.max(0, state.room.viewerCount - 1) : state.room.viewerCount;
    void publishRoom({ ...state.room, guestIds, viewerCount }).catch(() => undefined);
  }

  function handleLiveState(data: JsonObject): void {
    const message = readString(data, 'message');
    if (message) dispatch({ type: 'error', message });
    const roomPayload = data.room;
    if (!roomPayload || state.room?.id !== readString(asObject(roomPayload) ?? {}, 'id')) return;
    const room = parseRoom(roomPayload);
    if (room) dispatch({ type: 'room-updated', room });
  }

  async function handleEnvelope(envelope: SignalEnvelope): Promise<void> {
    if (envelope.from === identity.deviceId || !addressedTo(envelope)) return;
    const data = asObject(envelope.payload);
    if (!data) return;

    const currentRoomId = roomId;
    if (!currentRoomId) {
      if (envelope.kind === 'invite' && readRole(data.role) === 'guest') {
        const invitedRoomId = readString(data, 'roomId');
        if (invitedRoomId) await joinRoom(invitedRoomId, 'guest');
      }
      return;
    }
    if (envelope.topic !== SIGNAL_TOPIC.live(currentRoomId) || !matchesRoom(data, currentRoomId)) return;

    switch (envelope.kind) {
      case 'invite':
        await handleInvite(envelope, data);
        break;
      case 'offer':
        await handleOffer(envelope, data);
        break;
      case 'answer':
        await handleAnswer(envelope, data);
        break;
      case 'ice':
        await handleIce(envelope, data);
        break;
      case 'leave':
        handleLeave(envelope, data);
        break;
      case 'live-state':
        handleLiveState(data);
        break;
      default:
        break;
    }
  }

  const unsubscribeSignal = signaling.on((envelope) => {
    void handleEnvelope(envelope).catch(() => undefined);
  });

  const unsubscribeRecords: Unsubscribe = engine.onRecord((record: StoredRecord) => {
    const currentRoomId = roomId;
    if (!currentRoomId || record.scope !== roomScope(currentRoomId)) return;
    if (record.type === 'live-room') {
      const room = parseRoom(record.payload);
      if (room && room.id === currentRoomId) dispatch({ type: 'room-updated', room });
      return;
    }
    if (record.type === 'live-chat') {
      const item = parseChat(record.payload, record.id, currentRoomId, record.createdAt);
      if (item) dispatch({ type: 'chat-append', item });
    }
  });

  async function createRoom(input: {
    id?: string;
    title: string;
    channelId?: string;
    withCamera: boolean;
    withMic: boolean;
  }): Promise<LiveRoom> {
    if (roomId) leaveRoom();
    const title = input.title.trim();
    if (!title) {
      const message = MESSAGES.emptyTitle;
      dispatch({ type: 'error', message });
      throw new Error(message);
    }

    let stream: MediaStream;
    try {
      stream = await requestMedia(input.withCamera, input.withMic);
    } catch (error) {
      const message = fail(null, error, MESSAGES.mediaDenied);
      throw new Error(message);
    }

    const room: LiveRoom = {
      // Serverdagi efir id'si bilan bir xil bo'lishi shart: tomoshabin shu id
      // orqali signaling kanaliga qo'shiladi va efirni topadi.
      id: input.id?.trim() || makeId(),
      title,
      channelId: input.channelId?.trim() || null,
      hostId: identity.userId,
      hostName: identity.displayName,
      createdAt: new Date().toISOString(),
      guestIds: [],
      viewerCount: 0,
      live: true,
    };

    roomId = room.id;
    localStream = stream;
    selfRole = 'host';
    signaling.join(SIGNAL_TOPIC.live(room.id));
    dispatch({ type: 'room-created', room, localStream: stream });

    try {
      await engine.putRecord<LiveRoom>({ type: 'live-room', scope: roomScope(room.id), payload: room });
    } catch (error) {
      const message = fail(null, error, MESSAGES.publishFailed);
      leaveRoom();
      throw new Error(message);
    }
    return room;
  }

  async function joinRoom(id: string, role: LiveRole = 'viewer', roomHint?: LiveRoom): Promise<void> {
    const nextRole: LiveRole = role === 'host' ? 'guest' : role;
    if (roomId === id && (state.status === 'connecting' || state.status === 'live')) return;
    dispatch({ type: 'connecting', role: nextRole });

    let room: LiveRoom | null = roomHint ?? null;
    if (!room) {
      try {
        room = await loadRoom(id);
      } catch (error) {
        fail({ type: 'status', status: 'idle' }, error, MESSAGES.joinFailed);
        return;
      }
    }
    if (!room || !room.live) {
      const message = room ? MESSAGES.roomEnded : MESSAGES.roomNotFound;
      dispatch({ type: 'status', status: 'idle' });
      dispatch({ type: 'error', message });
      throw new Error(message);
    }
    if (nextRole === 'guest' && room.guestIds.length >= MAX_GUESTS) {
      dispatch({ type: 'status', status: 'idle' });
      dispatch({ type: 'error', message: MESSAGES.guestLimit });
      throw new Error(MESSAGES.guestLimit);
    }
    if (nextRole === 'viewer' && room.viewerCount >= MAX_VIEWERS) {
      dispatch({ type: 'status', status: 'idle' });
      dispatch({ type: 'error', message: MESSAGES.viewerLimit });
      throw new Error(MESSAGES.viewerLimit);
    }

    let stream: MediaStream | null = null;
    if (nextRole === 'guest') {
      try {
        stream = await requestMedia(true, true);
      } catch (error) {
        const message = fail({ type: 'status', status: 'idle' }, error, MESSAGES.mediaDenied);
        throw new Error(message);
      }
    }

    if (roomId && roomId !== id) leaveRoom();
    roomId = id;
    localStream = stream;
    selfRole = nextRole;
    signaling.join(SIGNAL_TOPIC.live(id));
    dispatch({ type: 'room-joined', room, role: nextRole, localStream: stream });

    try {
      await send('invite', room.hostId, {
        roomId: id,
        role: nextRole,
        peerId: identity.deviceId,
        userId: identity.userId,
        name: identity.displayName,
      });
    } catch (error) {
      fail(null, error, MESSAGES.joinFailed);
    }
  }

  async function inviteGuest(peerId: ID): Promise<void> {
    const currentRoomId = roomId;
    if (!currentRoomId || !state.room || selfRole !== 'host') throw new Error(MESSAGES.hostOnly);
    if (peerId === identity.userId || peerId === identity.deviceId) throw new Error(MESSAGES.selfInvite);
    const peer = engine.resolvePeer(peerId);
    const target = peer?.deviceId ?? peerId;
    await send('invite', target, {
      roomId: currentRoomId,
      role: 'guest',
      peerId: identity.deviceId,
      userId: identity.userId,
      name: identity.displayName,
    });
  }

  async function sendChat(text: string): Promise<void> {
    const currentRoomId = roomId;
    if (!currentRoomId) throw new Error(MESSAGES.noRoom);
    const body = text.trim().slice(0, 500);
    if (!body) return;
    if (text.trim().length > 500) throw new Error(MESSAGES.longChat);
    await engine.putRecord<{ authorId: ID; authorName: string; text: string }>({
      type: 'live-chat',
      scope: roomScope(currentRoomId),
      payload: {
        authorId: identity.userId,
        authorName: identity.displayName,
        text: body,
      },
    });
  }

  function leaveRoom(): void {
    const leavingRoomId = roomId;
    const currentRoom = state.room;
    const wasHost = selfRole === 'host';

    if (leavingRoomId) {
      void send('leave', undefined, {
        roomId: leavingRoomId,
        peerId: identity.deviceId,
        userId: identity.userId,
        role: selfRole,
      }).catch(() => undefined);
    }
    for (const deviceId of [...links.keys()]) removeLink(deviceId);
    if (localStream) {
      for (const track of localStream.getTracks()) track.stop();
      localStream = null;
    }
    viewers.clear();
    roomId = null;
    selfRole = 'viewer';
    if (leavingRoomId) signaling.leave(SIGNAL_TOPIC.live(leavingRoomId));
    dispatch({ type: currentRoom ? 'left' : 'reset' });

    if (wasHost && currentRoom && leavingRoomId) {
      void engine
        .putRecord<LiveRoom>({
          type: 'live-room',
          scope: roomScope(leavingRoomId),
          payload: { ...currentRoom, live: false, guestIds: [], viewerCount: 0 },
        })
        .catch(() => undefined);
    }
  }

  return {
    getState: () => state,
    onState(handler) {
      handlers.add(handler);
      handler(state);
      return () => {
        handlers.delete(handler);
      };
    },
    createRoom,
    joinRoom,
    inviteGuest,
    sendChat,
    leaveRoom,
    dispose() {
      leaveRoom();
      unsubscribeSignal?.();
      unsubscribeRecords?.();
      if (roomId) signaling.leave(SIGNAL_TOPIC.live(roomId));
      handlers.clear();
      state = initialLiveState;
    },
  };
}
