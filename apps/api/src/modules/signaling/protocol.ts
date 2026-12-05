/**
 * Signaling protokoli uchun umumiy cheklovlar va tekshiruvlar.
 * `payload` opaque (shifrlangan bo'lishi mumkin) qiymat sifatida qaraladi:
 * u hech qachon o'qilmaydi, tahlil qilinmaydi yoki logga chiqarilmaydi.
 */
import type { SignalEnvelope } from '@50gram/shared';
import type { Env } from '../../types';

export const MAX_ENVELOPE_BYTES = 64 * 1024;
export const MAX_ID_LENGTH = 128;
export const MAX_TOPIC_LENGTH = 160;
export const MAX_TOPICS_PER_SOCKET = 64;
export const MAX_RELAYS_PER_TOPIC = 400;
export const DEFAULT_RELAY_TTL_MS = 24 * 60 * 60 * 1000;
export const MIN_RELAY_TTL_MS = 60 * 1000;
export const MAX_RELAY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const RELAY_PREFIX = 'relay:';
/** DO storage da per-key TTL yo'q, shuning uchun alarm eng ertaroq muddatga qo'yiladi. */
export const MIN_ALARM_DELAY_MS = 30 * 1000;

const TOPIC_PREFIXES = ['mesh:', 'call:', 'live:'] as const;
const SIGNAL_KINDS = new Set<string>([
  'offer',
  'answer',
  'ice',
  'restart',
  'media',
  'chunk',
  'invite',
  'leave',
  'bye',
  'ping',
  'pong',
  'joined',
  'peer_left',
  'relay',
  'ack',
  'presence',
  'live-state',
]);
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const TOPIC_CHARS = /^[A-Za-z0-9_.:-]+$/;
const encoder = new TextEncoder();

export function internalSecret(env: Env): string {
  return env.INTERNAL_SECRET || env.JWT_SECRET;
}

export function isValidId(value: unknown, maxLength = MAX_ID_LENGTH): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxLength &&
    !CONTROL_CHARS.test(value)
  );
}

export function isValidDeviceId(value: unknown): value is string {
  return isValidId(value);
}

/** Faqat mesh:, call: va live: mavzulari ruxsat etiladi. */
export function isValidTopic(value: unknown): value is string {
  if (!isValidId(value, MAX_TOPIC_LENGTH)) return false;
  if (!TOPIC_PREFIXES.some((prefix) => value.startsWith(prefix))) return false;
  const suffix = value.slice(value.indexOf(':') + 1);
  return suffix.length > 0 && TOPIC_CHARS.test(value);
}

/** Konvert hajmini hisoblaydi; stringga aylantirib bo'lmasa -1 qaytaradi. */
export function encodedSize(value: unknown): number {
  try {
    return encoder.encode(JSON.stringify(value)).byteLength;
  } catch {
    return -1;
  }
}

/**
 * Faqat marshrutlash maydonlarini tekshiradi. `payload` tarkibiga qaramaydi.
 */
export function parseSignalEnvelope(value: unknown): SignalEnvelope | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!isValidId(record['id'])) return null;
  if (!isValidTopic(record['topic'])) return null;
  if (!isValidId(record['from'])) return null;
  if (record['to'] !== undefined && !isValidId(record['to'])) return null;
  if (typeof record['kind'] !== 'string' || !SIGNAL_KINDS.has(record['kind'])) return null;
  if (typeof record['createdAt'] !== 'number' || !Number.isFinite(record['createdAt'])) return null;
  if (
    record['ttlMs'] !== undefined &&
    (typeof record['ttlMs'] !== 'number' || !Number.isFinite(record['ttlMs']) || record['ttlMs'] < 0)
  ) {
    return null;
  }
  if (!('payload' in record)) return null;
  const size = encodedSize(value);
  if (size < 0 || size > MAX_ENVELOPE_BYTES) return null;
  return value as SignalEnvelope;
}

export function relayPrefix(topic: string): string {
  return `${RELAY_PREFIX}${topic}:`;
}

export function relayKey(topic: string, id: string): string {
  return `${relayPrefix(topic)}${id}`;
}

/** 1 daqiqa ... 7 kun oralig'ida, sukut bo'yicha 24 soat. */
export function relayExpiresAt(envelope: SignalEnvelope): number {
  const requested = typeof envelope.ttlMs === 'number' ? envelope.ttlMs : DEFAULT_RELAY_TTL_MS;
  const ttl = Math.min(Math.max(requested, MIN_RELAY_TTL_MS), MAX_RELAY_TTL_MS);
  return Date.now() + ttl;
}

/** Ack ichidagi relay id faqat marshrutlash maydonlaridan o'qiladi. */
export function readRelayId(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const relayId = record['relayId'];
  return isValidId(relayId) ? relayId : null;
}
