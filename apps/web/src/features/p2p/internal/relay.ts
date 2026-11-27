/** Signal relay: faqat shifrlangan konvertlar, ack va best-effort qayta yuborish. */

import type {
  ID,
  PeerInfo,
  SignalEnvelope,
  SignalingClient,
  Unsubscribe,
  WireRecord,
} from '@50gram/shared';
import { decryptJson, encryptJson, randomId } from './crypto';
import { dbGet, dbPut, isStoredChunk, isWireRecord, type StoredChunk, type StoredMeta } from './db';

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const MIN_TTL_MS = 60 * 1000;
const MAX_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 30_000;
const MAX_ATTEMPTS = 8;
const PENDING_KEY = 'relay-pending';

export interface RelayOptions {
  identity: () => { userId: ID; deviceId: string };
  ensureKey(scope: string, recipients?: ID[]): Promise<string>;
  getScopeKey(scope: string): Promise<CryptoKey>;
  resolveKeyById(keyId: string): Promise<CryptoKey | null>;
  acceptWire(wire: WireRecord): Promise<boolean>;
  acceptChunk(chunk: StoredChunk): Promise<boolean>;
  peers(): PeerInfo[];
}

export interface RelayController {
  start(signaling: SignalingClient): void;
  stop(): void;
  publish(topic: string, payload: unknown, ttlMs?: number): Promise<string>;
  retryPending(): Promise<void>;
}

interface PendingRelay {
  id: string;
  topic: string;
  envelope: SignalEnvelope;
  attempts: number;
  expiresAt: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isEnvelope(value: unknown): value is SignalEnvelope {
  if (!isObject(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.topic === 'string' &&
    typeof value.from === 'string' &&
    typeof value.kind === 'string' &&
    typeof value.createdAt === 'number' &&
    isObject(value.payload)
  );
}

function isPending(value: unknown): value is PendingRelay {
  if (!isObject(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.topic === 'string' &&
    typeof value.attempts === 'number' &&
    typeof value.expiresAt === 'number' &&
    isEnvelope(value.envelope)
  );
}

function parseRelayPayload(value: unknown): { keyId: string; iv: string; ciphertext: string } | null {
  if (!isObject(value)) return null;
  if (typeof value.keyId !== 'string' || typeof value.iv !== 'string' || typeof value.ciphertext !== 'string') {
    return null;
  }
  return { keyId: value.keyId, iv: value.iv, ciphertext: value.ciphertext };
}

export function createRelayController(options: RelayOptions): RelayController {
  let signaling: SignalingClient | null = null;
  let unsubscribe: Unsubscribe | null = null;
  let retryTimer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;
  const joinedTopics = new Set<string>();

  async function loadPending(): Promise<PendingRelay[]> {
    const stored = await dbGet<StoredMeta<unknown>>('meta', PENDING_KEY);
    if (!stored || !Array.isArray(stored.value)) return [];
    return stored.value.filter(isPending);
  }

  async function savePending(items: PendingRelay[]): Promise<void> {
    await dbPut('meta', { key: PENDING_KEY, value: items } satisfies StoredMeta<PendingRelay[]>);
  }

  async function removePending(relayId: string): Promise<void> {
    const items = await loadPending();
    await savePending(items.filter((item) => item.id !== relayId));
  }

  async function handleEnvelope(envelope: SignalEnvelope): Promise<void> {
    const client = signaling;
    if (!client || stopped || envelope.from === options.identity().deviceId) return;
    if (envelope.kind === 'ack') {
      const relayId = (envelope.payload as Record<string, unknown>).relayId;
      if (typeof relayId === 'string') await removePending(relayId);
      return;
    }
    if (envelope.kind !== 'relay') return;
    const encrypted = parseRelayPayload(envelope.payload);
    if (!encrypted) return;
    const key =
      (await options.resolveKeyById(encrypted.keyId)) ?? (await options.getScopeKey(`relay:${envelope.topic}`));
    let data: unknown;
    try {
      data = await decryptJson<unknown>(key, encrypted);
    } catch {
      return;
    }
    if (isObject(data)) {
      if (isWireRecord(data.wire)) await options.acceptWire(data.wire);
      if (isStoredChunk(data.chunk)) await options.acceptChunk(data.chunk);
    }
    const ack: SignalEnvelope = {
      id: randomId(),
      topic: envelope.topic,
      from: options.identity().deviceId,
      to: envelope.from,
      kind: 'ack',
      payload: { relayId: envelope.id },
      createdAt: Date.now(),
    };
    await client.send(ack).catch(() => undefined);
  }

  async function retryPending(): Promise<void> {
    const client = signaling;
    if (!client || stopped) return;
    const now = Date.now();
    const items = await loadPending();
    if (items.length === 0) return;
    const kept: PendingRelay[] = [];
    for (const item of items) {
      if (item.expiresAt <= now || item.attempts >= MAX_ATTEMPTS) continue;
      if (!joinedTopics.has(item.topic)) {
        client.join(item.topic);
        joinedTopics.add(item.topic);
      }
      try {
        await client.send(item.envelope);
      } catch {
        /* keyingi urinishda yana yuboriladi */
      }
      item.attempts += 1;
      kept.push(item);
    }
    await savePending(kept);
  }

  return {
    start(client: SignalingClient): void {
      stopped = false;
      signaling = client;
      unsubscribe = client.on((envelope) => void handleEnvelope(envelope));
      retryTimer = setInterval(() => void retryPending(), RETRY_INTERVAL_MS);
      void retryPending();
    },
    stop(): void {
      stopped = true;
      unsubscribe?.();
      unsubscribe = null;
      if (retryTimer) clearInterval(retryTimer);
      retryTimer = null;
      for (const topic of joinedTopics) signaling?.leave(topic);
      joinedTopics.clear();
      signaling = null;
    },
    async publish(topic: string, payload: unknown, ttlMs?: number): Promise<string> {
      const client = signaling;
      if (!client || !topic) throw new Error('Relay is not started');
      const scope = `relay:${topic}`;
      const keyId = await options.ensureKey(scope, options.peers().map((peer) => peer.userId));
      const key = await options.getScopeKey(scope);
      const encrypted = await encryptJson(key, payload);
      const ttl = Math.min(Math.max(ttlMs ?? DEFAULT_TTL_MS, MIN_TTL_MS), MAX_TTL_MS);
      const envelope: SignalEnvelope = {
        id: randomId(),
        topic,
        from: options.identity().deviceId,
        kind: 'relay',
        payload: { keyId, ...encrypted },
        ttlMs: ttl,
        createdAt: Date.now(),
      };
      if (!joinedTopics.has(topic)) {
        client.join(topic);
        joinedTopics.add(topic);
      }
      await client.send(envelope);
      const pending = await loadPending();
      pending.push({
        id: envelope.id,
        topic,
        envelope,
        attempts: 1,
        expiresAt: Date.now() + ttl,
      });
      await savePending(pending.slice(-400));
      return envelope.id;
    },
    retryPending,
  };
}
