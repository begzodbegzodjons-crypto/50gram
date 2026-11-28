/**
 * Signaling transport. Faqat marshrutlash va shifrlangan konvertlar.
 * Hech qanday ochiq kontent bu yerdan o'tmaydi.
 */
import type { ID, SignalEnvelope, SignalingClient, Unsubscribe } from '@50gram/shared';
import { API_URL, getTokens, isDemoMode } from '@/lib/api';

const CONNECT_TIMEOUT_MS = 8000;
const RELAY_KEY = '50gram-relay-v1';

interface LocalRelayItem {
  envelope: SignalEnvelope;
  expiresAt: number;
}

function newEnvelopeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function createLocalSignaling(): SignalingClient {
  const handlers = new Set<(envelope: SignalEnvelope) => void>();
  const topics = new Set<string>();
  let selfDevice = '';
  let closed = false;

  const createChannel = (): BroadcastChannel => {
    const next = new BroadcastChannel('50gram-signal-v1');
    next.onmessage = (event: MessageEvent<SignalEnvelope>) => {
      const envelope = event.data;
      if (!envelope || typeof envelope !== 'object' || !envelope.kind) return;
      if (envelope.from === selfDevice) return;
      if (!topics.has(envelope.topic) && envelope.kind !== 'presence') return;
      for (const handler of [...handlers]) {
        try {
          handler(envelope);
        } catch (error) {
          console.error('[signal] handler failed', error);
        }
      }
    };
    return next;
  };

  let channel = createChannel();

  const readRelay = (): LocalRelayItem[] => {
    try {
      const raw = localStorage.getItem(RELAY_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as LocalRelayItem[]) : [];
    } catch {
      return [];
    }
  };

  const writeRelay = (items: LocalRelayItem[]): void => {
    try {
      localStorage.setItem(RELAY_KEY, JSON.stringify(items.filter((item) => item.expiresAt > Date.now())));
    } catch {
      /* kvota to'lganda eski konvertlar tashlab yuboriladi */
    }
  };

  const flushRelay = (): void => {
    for (const item of readRelay()) {
      if (!topics.has(item.envelope.topic)) continue;
      channel.postMessage(item.envelope);
      for (const handler of [...handlers]) {
        try {
          handler(item.envelope);
        } catch {
          /* ignore */
        }
      }
    }
  };

  return {
    async connect(_userId: ID, deviceId: string): Promise<void> {
      selfDevice = deviceId;
      if (closed) channel = createChannel();
      closed = false;
      flushRelay();
    },
    join(topic: string): void {
      if (!topic || closed) return;
      topics.add(topic);
      flushRelay();
    },
    leave(topic: string): void {
      topics.delete(topic);
    },
    async send(envelope: SignalEnvelope): Promise<void> {
      if (closed) return;
      channel.postMessage(envelope);
      if (envelope.kind === 'relay') {
        const items = readRelay();
        items.push({
          envelope,
          expiresAt: Date.now() + Math.min(Math.max(envelope.ttlMs ?? 86_400_000, 60_000), 7 * 86_400_000),
        });
        writeRelay(items.slice(-400));
      }
      if (envelope.kind === 'ack' && typeof envelope.payload === 'object' && envelope.payload !== null) {
        const ackId = (envelope.payload as { relayId?: string }).relayId;
        if (ackId) writeRelay(readRelay().filter((item) => item.envelope.id !== ackId));
      }
    },
    on(handler: (envelope: SignalEnvelope) => void): Unsubscribe {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    close(): void {
      closed = true;
      topics.clear();
      handlers.clear();
      channel.close();
    },
    isConnected(): boolean {
      return !closed;
    },
  };
}

function createRemoteSignaling(): SignalingClient {
  const handlers = new Set<(envelope: SignalEnvelope) => void>();
  const topics = new Set<string>();
  const pending: unknown[] = [];
  let socket: WebSocket | null = null;
  let closed = false;
  let retry = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let userId: ID = '';
  let deviceId = '';

  const url = (): string => {
    const token = getTokens()?.accessToken ?? '';
    // Ishlab chiqarishda SPA va Worker bir domenda: VITE_API_URL bo'sh bo'lsa ham
    // signal same-origin ga ulanadi (ilgari noto'g'rilikcha local BroadcastChannel ishlatilardi).
    const origin = API_URL || (typeof location !== 'undefined' ? `${location.protocol}//${location.host}` : '');
    return `${origin.replace(/^http/, 'ws')}/signal?token=${encodeURIComponent(token)}&deviceId=${encodeURIComponent(deviceId)}`;
  };

  const deliver = (envelope: SignalEnvelope): void => {
    if (envelope.from === deviceId) return;
    for (const handler of [...handlers]) {
      try {
        handler(envelope);
      } catch (error) {
        console.error('[signal] handler failed', error);
      }
    }
  };

  const open = (): Promise<void> =>
    new Promise((resolve, reject) => {
      if (closed) {
        reject(new Error('closed'));
        return;
      }
      const ws = new WebSocket(url());
      socket = ws;
      const timer = setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) ws.close();
        reject(new Error('Signal ulanishi vaqti tugadi'));
      }, CONNECT_TIMEOUT_MS);
      ws.onopen = () => {
        clearTimeout(timer);
        retry = 0;
        ws.send(JSON.stringify({ type: 'hello', userId, deviceId }));
        for (const topic of topics) ws.send(JSON.stringify({ type: 'join', topic }));
        for (const message of pending.splice(0)) ws.send(JSON.stringify(message));
        resolve();
      };
      ws.onmessage = (event: MessageEvent<string>) => {
        try {
          const parsed: unknown = JSON.parse(event.data);
          if (!parsed || typeof parsed !== 'object') return;
          const value = parsed as Record<string, unknown>;
          if (typeof value.kind === 'string' && typeof value.topic === 'string') {
            deliver(value as unknown as SignalEnvelope);
          } else if (Array.isArray(value.envelopes)) {
            for (const envelope of value.envelopes as SignalEnvelope[]) deliver(envelope);
          }
        } catch {
          /* noto'g'ri paket e'tiborga olinmaydi */
        }
      };
      ws.onclose = () => {
        clearTimeout(timer);
        if (socket === ws) socket = null;
        if (closed) return;
        retry += 1;
        const wait = Math.min(1000 * 2 ** Math.min(retry, 5), 30_000);
        reconnectTimer = setTimeout(() => void open().catch(() => undefined), wait);
      };
      ws.onerror = () => ws.close();
    });

  return {
    async connect(uid: ID, did: string): Promise<void> {
      userId = uid;
      deviceId = did;
      closed = false;
      if (socket?.readyState === WebSocket.OPEN) return;
      await open();
    },
    join(topic: string): void {
      if (!topic || topics.has(topic)) return;
      topics.add(topic);
      const message = JSON.stringify({ type: 'join', topic });
      if (socket?.readyState === WebSocket.OPEN) socket.send(message);
      else pending.push(message);
    },
    leave(topic: string): void {
      topics.delete(topic);
      const message = JSON.stringify({ type: 'leave', topic });
      if (socket?.readyState === WebSocket.OPEN) socket.send(message);
    },
    async send(envelope: SignalEnvelope): Promise<void> {
      const message = JSON.stringify(envelope);
      if (socket?.readyState === WebSocket.OPEN) socket.send(message);
      else pending.push(message);
    },
    on(handler: (envelope: SignalEnvelope) => void): Unsubscribe {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    close(): void {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socket?.close();
      socket = null;
      topics.clear();
      handlers.clear();
      pending.length = 0;
    },
    isConnected(): boolean {
      return socket?.readyState === WebSocket.OPEN;
    },
  };
}

export function createSignalingClient(): SignalingClient {
  // Demo faqat mahalliy ishlab chiqish rejimida; bo'sh VITE_API_URL production'da
  // same-origin Worker'ga ulanadi.
  return isDemoMode() ? createLocalSignaling() : createRemoteSignaling();
}

export { newEnvelopeId };
