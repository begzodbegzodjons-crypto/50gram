/**
 * SignalRoom — mustaqil Durable Object (RealtimeRoom bilan aloqasi yo'q).
 * Faqat marshrutlash ma'lumotlari va opaque konvertlar bilan ishlaydi.
 */
import type { ID, SignalEnvelope } from '@50gram/shared';
import { isBlockedEither } from '../../blocks';
import { db } from '../../db';
import { notifyCallInvite } from '../../push';
import type { Env } from '../../types';
import {
  internalSecret,
  isValidDeviceId,
  isValidId,
  isValidTopic,
  MAX_ENVELOPE_BYTES,
  MAX_RELAYS_PER_TOPIC,
  MAX_TOPICS_PER_SOCKET,
  MIN_ALARM_DELAY_MS,
  parseSignalEnvelope,
  readRelayId,
  RELAY_PREFIX,
  relayExpiresAt,
  relayKey,
  relayPrefix,
} from './protocol';

interface SignalAttachment {
  userId: ID;
  deviceId: string;
  topics: string[];
}

interface StoredRelay {
  id: string;
  topic: string;
  from: string;
  ownerUserId: ID;
  createdAt: number;
  expiresAt: number;
  /** Opaque qiymat: faqat string sifatida saqlanadi, tarkibi o'qilmaydi. */
  payload: string;
  to?: string;
}

/** Qo'ng'iroq muzokarasi xabarlari: kechikkan qurilma ham ularni oladi. */
interface StoredSignal {
  id: string;
  topic: string;
  from: string;
  to?: string;
  kind: 'offer' | 'answer' | 'ice';
  payload: string;
  createdAt: number;
  expiresAt: number;
}

const CALL_BUFFER_PREFIX = 'signal:';
const CALL_BUFFER_TTL_MS = 10 * 60 * 1000;
/** Faqat so'nggi daqiqadagi takliflar qayta ulangan qurilmaga yetkaziladi. */
const SIGNAL_REPLAY_WINDOW_MS = 60_000;
const MAX_SIGNALS_PER_TOPIC = 60;
/** ICE nomzodlari soni ko'p: ularni saqlamaymiz, offer/answer qayta o'ynash yetarli. */
const BUFFERED_KINDS = new Set<string>(['offer', 'answer']);

function signalKey(envelope: SignalEnvelope): string {
  return `${CALL_BUFFER_PREFIX}${envelope.topic}:${envelope.from}:${envelope.id}`;
}

function asStoredSignal(value: unknown): StoredSignal | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Partial<StoredSignal>;
  if (
    !isValidId(record.id) ||
    !isValidTopic(record.topic) ||
    !isValidId(record.from) ||
    (record.kind !== 'offer' && record.kind !== 'answer' && record.kind !== 'ice') ||
    typeof record.payload !== 'string' ||
    typeof record.createdAt !== 'number' ||
    typeof record.expiresAt !== 'number'
  ) {
    return null;
  }
  return {
    id: record.id!,
    topic: record.topic!,
    from: record.from!,
    kind: record.kind,
    payload: record.payload,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    ...(typeof record.to === 'string' ? { to: record.to } : {}),
  };
}

interface RouteOptions {
  excludeDeviceId?: string;
  excludeUserId?: ID;
  ownerUserId?: ID;
  internal?: boolean;
}

type ClientCommand =
  | { type: 'hello'; userId: unknown; deviceId: unknown }
  | { type: 'join' | 'leave'; topic: unknown };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function attachmentOf(ws: WebSocket): SignalAttachment | null {
  try {
    const value = ws.deserializeAttachment() as Partial<SignalAttachment> | null;
    if (
      value &&
      typeof value.userId === 'string' &&
      typeof value.deviceId === 'string' &&
      Array.isArray(value.topics)
    ) {
      return {
        userId: value.userId,
        deviceId: value.deviceId,
        topics: value.topics.filter((topic): topic is string => isValidTopic(topic)).slice(0, MAX_TOPICS_PER_SOCKET),
      };
    }
  } catch {
    // eski ulanishlarda attachment bo'lmasligi mumkin
  }
  return null;
}

function saveAttachment(ws: WebSocket, attachment: SignalAttachment): void {
  try {
    ws.serializeAttachment(attachment);
  } catch {
    // yopilayotgan socketda attachment yozilmaydi
  }
}

function clearAttachment(ws: WebSocket): void {
  try {
    ws.serializeAttachment(null);
  } catch {
    // allaqachon yopilgan
  }
}

function parseCommand(value: unknown): ClientCommand | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record['type'] === 'hello') {
    return { type: 'hello', userId: record['userId'], deviceId: record['deviceId'] };
  }
  if (record['type'] === 'join' || record['type'] === 'leave') {
    return { type: record['type'], topic: record['topic'] };
  }
  return null;
}

function asStoredRelay(value: unknown): StoredRelay | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Partial<StoredRelay>;
  if (
    !isValidId(record.id) ||
    !isValidTopic(record.topic) ||
    !isValidId(record.from) ||
    typeof record.createdAt !== 'number' ||
    typeof record.expiresAt !== 'number' ||
    typeof record.payload !== 'string'
  ) {
    return null;
  }
  return {
    id: record.id,
    topic: record.topic,
    from: record.from,
    ownerUserId: typeof record.ownerUserId === 'string' ? record.ownerUserId : '',
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    payload: record.payload,
    ...(typeof record.to === 'string' ? { to: record.to } : {}),
  };
}

/** Payload tarkibiga qaralmaydi: faqat opaque qiymatni stringga aylantiradi. */
function opaquePayload(payload: unknown): string {
  try {
    return typeof payload === 'string' ? payload : JSON.stringify(payload);
  } catch {
    return '';
  }
}

export class SignalRoom {
  private readonly state: DurableObjectState;
  private readonly env: Env;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/connect') {
      if (request.method !== 'GET') return jsonResponse({ error: 'Method not allowed' }, 405);
      const userId = url.searchParams.get('userId');
      const deviceId = url.searchParams.get('deviceId');
      if (!isValidId(userId) || !isValidDeviceId(deviceId)) {
        return jsonResponse({ error: 'userId and deviceId required' }, 400);
      }

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      // Hibernation teglari o'zgarmas: mavzular attachment da saqlanadi.
      this.state.acceptWebSocket(server, [userId, deviceId]);
      server.serializeAttachment({ userId, deviceId, topics: [] } satisfies SignalAttachment);

      // Presence (users.online va h.k.) bu modulda umuman o'zgartirilmaydi.
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/publish') {
      if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);
      if (request.headers.get('x-internal-secret') !== internalSecret(this.env)) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      const rawText = await request.text();
      if (rawText.length > MAX_ENVELOPE_BYTES * 2) {
        return jsonResponse({ error: 'Payload too large' }, 413);
      }
      let body: unknown;
      try {
        body = JSON.parse(rawText);
      } catch {
        return jsonResponse({ error: 'Invalid JSON' }, 400);
      }
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        return jsonResponse({ error: 'Invalid body' }, 400);
      }
      const record = body as Record<string, unknown>;
      const envelope = parseSignalEnvelope(record['envelope']);
      if (!envelope) return jsonResponse({ error: 'Invalid envelope' }, 400);

      const excludeDeviceId = isValidId(record['excludeDeviceId']) ? record['excludeDeviceId'] : undefined;
      const excludeUserId = isValidId(record['excludeUserId']) ? record['excludeUserId'] : undefined;
      const ownerUserId = isValidId(record['userId']) ? record['userId'] : undefined;
      await this.routeEnvelope(envelope, null, {
        excludeDeviceId,
        excludeUserId,
        ownerUserId,
        internal: true,
      });
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  }

  private async routeEnvelope(
    envelope: SignalEnvelope,
    sender: WebSocket | null,
    options: RouteOptions = {},
  ): Promise<void> {
    const attachment = sender ? attachmentOf(sender) : null;
    if (envelope.kind === 'offer' && envelope.topic.startsWith('call:')) {
      const callerId = attachment?.userId ?? options.ownerUserId;
      const calleeId = envelope.topic.slice('call:'.length);
      if (callerId && isValidId(calleeId) && await isBlockedEither(db(this.env), callerId, calleeId)) {
        try {
          sender?.send(JSON.stringify({
            id: `${envelope.id}-blocked`,
            topic: envelope.topic,
            from: calleeId,
            to: envelope.from,
            kind: 'leave',
            payload: { blocked: true },
            createdAt: Date.now(),
          }));
        } catch {
          /* ulanish yopilgan */
        }
        return;
      }
    }
    if (envelope.kind === 'relay') {
      await this.persistRelay(envelope, attachment?.userId ?? options.ownerUserId ?? '');
    } else if (envelope.kind === 'ack') {
      await this.removeRelay(envelope, attachment, readRelayId(envelope as unknown), options.internal === true);
    } else if (BUFFERED_KINDS.has(envelope.kind) && envelope.topic.startsWith('call:')) {
      // Saqlash DO storage da bir necha bosqich; signalni avval yetkazamiz.
      this.state.waitUntil(this.persistSignal(envelope).catch(() => undefined));
      if (envelope.kind === 'offer') {
        // Signal xabarini kechiktirmaslik uchun push foneda yuboriladi.
        this.state.waitUntil(this.notifyCallOffer(envelope).catch(() => undefined));
      }
    }
    if (envelope.kind === 'ping' && sender) {
      const pong: SignalEnvelope = {
        id: `${envelope.id}-pong`,
        topic: envelope.topic,
        from: envelope.from,
        to: envelope.to,
        kind: 'pong',
        payload: { at: Date.now() },
        createdAt: Date.now(),
      };
      try {
        sender.send(JSON.stringify(pong));
      } catch {
        // ulanish yopilgan
      }
      return;
    }
    // Yuboruvchi qurilma har doim chiqarib tashlanadi (echo bo'lmasligi uchun).
    this.broadcast(envelope, options.excludeDeviceId ?? envelope.from, options.excludeUserId);
  }

  /** Bir qo'ng'iroq uchun takroriy offer lardan faqat bitta push yuboriladi. */
  private async notifyCallOffer(envelope: SignalEnvelope): Promise<void> {
    const calleeId = envelope.topic.slice('call:'.length);
    if (!isValidId(calleeId)) return;
    const key = `push:call:${envelope.topic}:${envelope.from}`;
    const now = Date.now();
    const previous = await this.state.storage.get<number>(key);
    if (previous && now - previous < 30_000) return;
    await this.state.storage.put(key, now);
    const payload = envelope.payload as { fromName?: unknown; callKind?: unknown; sdp?: unknown } | null;
    const sdpRecord = payload?.sdp as { sdp?: unknown } | null | undefined;
    const sdp = typeof payload?.sdp === 'string'
      ? payload.sdp
      : typeof sdpRecord?.sdp === 'string'
        ? sdpRecord.sdp
        : '';
    const kind = payload?.callKind === 'video' || /\bm=video\b/.test(sdp) ? 'video' : 'audio';
    await notifyCallInvite(this.env, calleeId, {
      fromName: typeof payload?.fromName === 'string' ? payload.fromName : undefined,
      kind,
    });
  }

  private async persistSignal(envelope: SignalEnvelope): Promise<void> {
    const now = Date.now();
    const prefix = `${CALL_BUFFER_PREFIX}${envelope.topic}:`;
    const entries = await this.state.storage.list<unknown>({ prefix, limit: MAX_SIGNALS_PER_TOPIC + 1 });
    const keys: string[] = [];
    for (const [key, value] of entries) {
      const stored = asStoredSignal(value);
      if (!stored || stored.expiresAt <= now) keys.push(key);
    }
    if (entries.size >= MAX_SIGNALS_PER_TOPIC) {
      const oldest = [...entries.entries()]
        .map(([key, value]) => ({ key, value: asStoredSignal(value) }))
        .filter((item): item is { key: string; value: StoredSignal } => !!item.value)
        .sort((a, b) => a.value.createdAt - b.value.createdAt)
        .slice(0, entries.size - MAX_SIGNALS_PER_TOPIC + 1)
        .map((item) => item.key);
      keys.push(...oldest);
    }
    if (keys.length) await Promise.all([...new Set(keys)].map((key) => this.state.storage.delete(key)));

    const stored: StoredSignal = {
      id: envelope.id,
      topic: envelope.topic,
      from: envelope.from,
      kind: envelope.kind as StoredSignal['kind'],
      payload: opaquePayload(envelope.payload),
      createdAt: envelope.createdAt,
      expiresAt: envelope.createdAt + CALL_BUFFER_TTL_MS,
      ...(envelope.to !== undefined ? { to: envelope.to } : {}),
    };
    await this.state.storage.put(signalKey(envelope), stored);
    await this.schedulePrune();
  }

  /** Qo'shilishda kechikkan SDP/ICE xabarlarini faqat manzil egasiga yuboradi. */
  private async flushSignals(ws: WebSocket, topic: string): Promise<void> {
    if (!topic.startsWith('call:')) return;
    const attachment = attachmentOf(ws);
    if (!attachment) return;
    const entries = await this.state.storage.list<unknown>({
      prefix: `${CALL_BUFFER_PREFIX}${topic}:`,
      limit: MAX_SIGNALS_PER_TOPIC,
    });
    const now = Date.now();
    const envelopes: SignalEnvelope[] = [];
    const expired: string[] = [];
    for (const [key, value] of entries) {
      const stored = asStoredSignal(value);
      if (!stored || stored.expiresAt <= now || now - stored.createdAt > SIGNAL_REPLAY_WINDOW_MS) {
        expired.push(key);
        continue;
      }
      if (stored.from === attachment.deviceId) continue;
      if (stored.to && stored.to !== attachment.deviceId && stored.to !== attachment.userId) continue;
      let payload: unknown = stored.payload;
      try {
        payload = JSON.parse(stored.payload);
      } catch {
        /* oddiy string payload */
      }
      envelopes.push({
        id: stored.id,
        topic: stored.topic,
        from: stored.from,
        to: stored.to,
        kind: stored.kind,
        payload,
        createdAt: stored.createdAt,
      });
    }
    if (expired.length) await Promise.all(expired.map((key) => this.state.storage.delete(key)));
    if (!envelopes.length) return;
    try {
      ws.send(JSON.stringify({ envelopes }));
    } catch {
      // ulanish yopilgan
    }
  }

  private broadcast(envelope: SignalEnvelope, excludeDeviceId?: string, excludeUserId?: ID): void {
    const message = JSON.stringify(envelope);
    for (const ws of this.state.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const attachment = attachmentOf(ws);
      if (!attachment || !attachment.topics.includes(envelope.topic)) continue;
      if (attachment.deviceId === excludeDeviceId) continue;
      if (excludeUserId && attachment.userId === excludeUserId) continue;
      if (
        envelope.to &&
        envelope.to !== attachment.deviceId &&
        envelope.to !== attachment.userId
      ) {
        continue;
      }
      try {
        ws.send(message);
      } catch {
        // yopilayotgan ulanishlar xatolik bermasligi kerak
      }
    }
  }

  private async persistRelay(envelope: SignalEnvelope, ownerUserId: ID): Promise<void> {
    const key = relayKey(envelope.topic, envelope.id);
    const entries = await this.state.storage.list<unknown>({
      prefix: relayPrefix(envelope.topic),
      limit: MAX_RELAYS_PER_TOPIC + 1,
    });
    const now = Date.now();
    const active: Array<[string, StoredRelay]> = [];
    const expiredKeys: string[] = [];
    for (const [itemKey, value] of entries) {
      const record = asStoredRelay(value);
      if (!record || record.expiresAt <= now) expiredKeys.push(itemKey);
      else active.push([itemKey, record]);
    }
    await Promise.all(expiredKeys.map((itemKey) => this.state.storage.delete(itemKey)));

    if (active.length >= MAX_RELAYS_PER_TOPIC) {
      active.sort((a, b) => a[1].createdAt - b[1].createdAt);
      const removeCount = active.length - MAX_RELAYS_PER_TOPIC + 1;
      await Promise.all(
        active.slice(0, removeCount).map(([itemKey]) => this.state.storage.delete(itemKey)),
      );
    }

    const stored: StoredRelay = {
      id: envelope.id,
      topic: envelope.topic,
      from: envelope.from,
      ownerUserId,
      createdAt: envelope.createdAt,
      expiresAt: relayExpiresAt(envelope),
      payload: opaquePayload(envelope.payload),
      ...(envelope.to !== undefined ? { to: envelope.to } : {}),
    };
    await this.state.storage.put(key, stored);
    await this.schedulePrune();
  }

  private async removeRelay(
    envelope: SignalEnvelope,
    attachment: SignalAttachment | null,
    relayId: string | null,
    internal: boolean,
  ): Promise<void> {
    const candidates: string[] = [];
    if (relayId) candidates.push(relayId);
    if (typeof envelope.to === 'string' && isValidId(envelope.to)) candidates.push(envelope.to);
    if (isValidId(envelope.id)) candidates.push(envelope.id);

    for (const id of candidates) {
      const stored = asStoredRelay(await this.state.storage.get<unknown>(relayKey(envelope.topic, id)));
      if (!stored) continue;
      if (!internal) {
        // O'chirish huquqi: relay yuborgan qurilma/egasi yoki ko'rsatilgan manzil egasi.
        if (!attachment || !attachment.topics.includes(envelope.topic)) return;
        const owner =
          stored.ownerUserId === attachment.userId || stored.from === attachment.deviceId;
        const addressed =
          stored.to !== undefined &&
          (stored.to === attachment.deviceId || stored.to === attachment.userId);
        if (!owner && !addressed) return;
      }
      await this.state.storage.delete(relayKey(envelope.topic, id));
      return;
    }
  }

  /** Qo'shilishda shu mavzudagi kutayotgan relaylarni darhol yuboradi. */
  private async flushRelays(ws: WebSocket, topic: string): Promise<void> {
    const entries = await this.state.storage.list<unknown>({
      prefix: relayPrefix(topic),
      limit: MAX_RELAYS_PER_TOPIC,
    });
    const now = Date.now();
    const envelopes: SignalEnvelope[] = [];
    const expiredKeys: string[] = [];
    for (const [key, value] of entries) {
      const stored = asStoredRelay(value);
      if (!stored || stored.topic !== topic) continue;
      if (stored.expiresAt <= now) {
        expiredKeys.push(key);
        continue;
      }
      envelopes.push({
        id: stored.id,
        topic: stored.topic,
        from: stored.from,
        kind: 'relay',
        payload: stored.payload,
        createdAt: stored.createdAt,
        ...(stored.to !== undefined ? { to: stored.to } : {}),
      });
    }
    if (expiredKeys.length > 0) await Promise.all(expiredKeys.map((key) => this.state.storage.delete(key)));
    if (envelopes.length === 0) return;
    try {
      ws.send(JSON.stringify({ envelopes }));
    } catch {
      // ulanish yopilgan
    }
  }

  private alarmTime(earliest: number): number {
    const now = Date.now();
    return Math.min(Math.max(earliest, now + MIN_ALARM_DELAY_MS), now + 7 * 24 * 60 * 60 * 1000);
  }

  private async schedulePrune(): Promise<void> {
    const now = Date.now();
    let earliest = Number.POSITIVE_INFINITY;
    for (const prefix of [RELAY_PREFIX, CALL_BUFFER_PREFIX]) {
      const entries = await this.state.storage.list<unknown>({ prefix, limit: 2000 });
      for (const value of entries.values()) {
        const stored = asStoredRelay(value) ?? asStoredSignal(value);
        if (stored && stored.expiresAt > now && stored.expiresAt < earliest) earliest = stored.expiresAt;
      }
    }
    if (Number.isFinite(earliest)) await this.state.storage.setAlarm(this.alarmTime(earliest));
  }

  /** DO storage da per-key TTL yo'qligi sababli muddati tugagan relaylar shu yerda o'chiriladi. */
  async alarm(): Promise<void> {
    const now = Date.now();
    const deleteKeys: string[] = [];
    let earliest = Number.POSITIVE_INFINITY;
    for (const prefix of [RELAY_PREFIX, CALL_BUFFER_PREFIX]) {
      const entries = await this.state.storage.list<unknown>({ prefix, limit: 2000 });
      for (const [key, value] of entries) {
        const stored = asStoredRelay(value) ?? asStoredSignal(value);
        if (!stored || stored.expiresAt <= now) {
          deleteKeys.push(key);
          continue;
        }
        if (stored.expiresAt < earliest) earliest = stored.expiresAt;
      }
    }
    if (deleteKeys.length > 0) await Promise.all(deleteKeys.map((key) => this.state.storage.delete(key)));
    if (Number.isFinite(earliest)) await this.state.storage.setAlarm(this.alarmTime(earliest));
  }

  async webSocketMessage(ws: WebSocket, data: ArrayBuffer | string): Promise<void> {
    if (typeof data !== 'string' || data.length > MAX_ENVELOPE_BYTES * 2) return;
    const attachment = attachmentOf(ws);
    if (!attachment) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      return;
    }

    const command = parseCommand(parsed);
    if (command) {
      if (command.type === 'hello') {
        // Ulanish URL dagi shaxsni tasdiqlaydi; boshqa shaxsni da'vo qilish rad etiladi.
        if (!isValidId(command.userId) || !isValidDeviceId(command.deviceId)) return;
        if (command.userId !== attachment.userId || command.deviceId !== attachment.deviceId) return;
        return;
      }
      if (!isValidTopic(command.topic)) return;
      if (command.type === 'join') {
        if (!attachment.topics.includes(command.topic)) {
          if (attachment.topics.length >= MAX_TOPICS_PER_SOCKET) return;
          attachment.topics.push(command.topic);
          saveAttachment(ws, attachment);
        }
        await this.flushRelays(ws, command.topic);
        await this.flushSignals(ws, command.topic);
        return;
      }
      const index = attachment.topics.indexOf(command.topic);
      if (index !== -1) {
        attachment.topics.splice(index, 1);
        saveAttachment(ws, attachment);
      }
      return;
    }

    const envelope = parseSignalEnvelope(parsed);
    if (!envelope) return;
    if (envelope.from !== attachment.deviceId) return;
    await this.routeEnvelope(envelope, ws);
  }

  async webSocketClose(ws: WebSocket, _code: number, _reason: string, _wasClean: boolean): Promise<void> {
    clearAttachment(ws);
  }

  async webSocketError(ws: WebSocket, _error: unknown): Promise<void> {
    clearAttachment(ws);
    try {
      ws.close(1011, 'Internal error');
    } catch {
      // allaqachon yopilgan
    }
  }
}
