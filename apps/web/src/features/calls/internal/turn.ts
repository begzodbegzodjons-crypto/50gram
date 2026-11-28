/**
 * TURN serverlarini eski Worker endpointidan oladi. Sirlar (username/credential)
 * faqat RTCIceServer ichida ishlatiladi, hech qayerga chiqarilmaydi/yozilmaydi.
 */
import { API_URL, getTokens, isDemoMode } from '@/lib/api';

const TURN_PATH = '/api/calls/turn';
const CACHE_TTL_MS = 30 * 60 * 1000;

interface CachedTurn {
  servers: RTCIceServer[];
  expiresAt: number;
}

let cached: CachedTurn | null = null;
let pending: Promise<RTCIceServer[]> | null = null;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null;
  return value as Record<string, unknown>;
}

function normalizeServers(value: unknown): RTCIceServer[] {
  if (!Array.isArray(value)) return [];
  const servers: RTCIceServer[] = [];
  for (const item of value) {
    const record = asRecord(item);
    if (!record) continue;
    const urls =
      typeof record.urls === 'string'
        ? [record.urls]
        : Array.isArray(record.urls)
          ? record.urls.filter((url): url is string => typeof url === 'string' && url.length > 0)
          : [];
    if (!urls.length) continue;
    const server: RTCIceServer = { urls };
    if (typeof record.username === 'string') server.username = record.username;
    if (typeof record.credential === 'string') server.credential = record.credential;
    servers.push(server);
  }
  return servers;
}

function authHeaders(): Record<string, string> {
  const token = getTokens()?.accessToken;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function fetchTurnServers(): Promise<RTCIceServer[]> {
  const url = `${API_URL}${TURN_PATH}`;
  // TURN olinib qolsa qo'ng'iroq boshlanmay qolmasligi kerak: 4 s dan keyin STUN.
  const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
    ? AbortSignal.timeout(4_000)
    : undefined;
  let response = await fetch(url, { method: 'GET', headers: authHeaders(), signal });
  // Migratsiya hujjatida endpoint POST sifatida tasvirlangan: ikki variantni ham qo'llaymiz.
  if (response.status === 404 || response.status === 405) {
    response = await fetch(url, {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: '{}',
      signal,
    });
  }
  if (!response.ok) throw new Error('TURN ma\'lumotlari olinmadi');
  const data = await response.json() as unknown;
  const raw = Array.isArray(data) ? data : asRecord(data)?.iceServers;
  const servers = normalizeServers(raw);
  if (!servers.length) throw new Error('TURN ro\'yxati bo\'sh');
  return servers;
}

/** Qo'ng'iroq boshlanishida chaqiriladi; muvaffaqiyatsizlikda STUN ishlatiladi. */
export async function getTurnIceServers(): Promise<RTCIceServer[]> {
  if (cached && cached.expiresAt > Date.now()) return cached.servers;
  if (isDemoMode() || typeof window === 'undefined' || typeof fetch !== 'function') return [];
  if (!pending) {
    pending = fetchTurnServers()
      .then((servers) => {
        cached = { servers, expiresAt: Date.now() + CACHE_TTL_MS };
        return servers;
      })
      .catch(() => [])
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}
