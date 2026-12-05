/**
 * TURN serverlarini eski Worker endpointidan oladi. Sirlar (username/credential)
 * faqat RTCIceServer ichida ishlatiladi, hech qayerga chiqarilmaydi/yozilmaydi.
 *
 * Qo'ng'iroqlar ham, jonli efir ham bir xil ICE konfiguratsiyasidan foydalanadi —
 * aks holda tor NAT orqasidagi tomoshabin efirga ulanmay qoladi.
 */
import { API_URL, getTokens, isDemoMode } from '@/lib/api';

const TURN_PATH = '/api/calls/turn';
const CACHE_TTL_MS = 30 * 60 * 1000;
/** TURN olinmasa, qisqa vaqt ichida qayta-qayta so'rov yuborilmaydi. */
const FAILURE_CACHE_MS = 15_000;
const FETCH_TIMEOUT_MS = 1_500;

export const DEFAULT_STUN = 'stun:stun.l.google.com:19302';
/**
 * Google STUN ayrim mobil operatorlarda bloklanadi. Cloudflare STUN TURN
 * provayderi bilan bir xil tarmoqda ishlaydi va ICE nomzodlarini tezroq
 * yig'ishga yordam beradi.
 */
export const CLOUDFLARE_STUN = 'stun:stun.cloudflare.com:3478';

interface CachedTurn {
  servers: RTCIceServer[];
  expiresAt: number;
}

/**
 * MediaGrid konfiguratsiyasi: relay parametrlari va HMAC ephemeral credential.
 * /api/calls/turn javobining `grid` maydonidan olinadi (TURN o'rnidagi
 * ichki zaxira kanal — UDP kerak emas).
 */
export interface GridConfig {
  version: string;
  relay: boolean;
  maxChunkBytes: number;
  timesliceMs: number;
  playoutBufferMs: number;
  kid: string;
  token: string;
  exp: number;
}

let cached: CachedTurn | null = null;
let gridConfig: GridConfig | null = null;
let pending: Promise<RTCIceServer[]> | null = null;
let failureUntil = 0;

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

function asGridConfig(value: unknown): GridConfig | null {
  const record = asRecord(value);
  if (!record) return null;
  if (
    typeof record.version !== 'string' ||
    typeof record.token !== 'string' ||
    typeof record.exp !== 'number' ||
    typeof record.kid !== 'string' ||
    typeof record.maxChunkBytes !== 'number' ||
    typeof record.timesliceMs !== 'number' ||
    typeof record.playoutBufferMs !== 'number'
  ) {
    return null;
  }
  return {
    version: record.version,
    relay: record.relay !== false,
    maxChunkBytes: record.maxChunkBytes,
    timesliceMs: record.timesliceMs,
    playoutBufferMs: record.playoutBufferMs,
    kid: record.kid,
    token: record.token,
    exp: record.exp,
  };
}

function authHeaders(): Record<string, string> {
  const token = getTokens()?.accessToken;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function timeoutSignal(): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
    ? AbortSignal.timeout(FETCH_TIMEOUT_MS)
    : undefined;
}

async function fetchTurnServers(): Promise<RTCIceServer[]> {
  const url = `${API_URL}${TURN_PATH}`;
  // TURN olinib qolsa qo'ng'iroq/efir boshlanmay qolmasligi kerak: 1.5 s dan keyin STUN.
  // Har bir urinish uchun alohida signal — fallback oldingi vaqt byudjetini meros qilib olmaydi.
  let response = await fetch(url, { method: 'GET', headers: authHeaders(), signal: timeoutSignal() });
  if (response.status === 404 || response.status === 405) {
    response = await fetch(url, {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: '{}',
      signal: timeoutSignal(),
    });
  }
  if (!response.ok) throw new Error('TURN ma\'lumotlari olinmadi');
  const data = (await response.json()) as unknown;
  const record = asRecord(data);
  const raw = Array.isArray(data) ? data : record?.iceServers;
  const servers = normalizeServers(raw);
  if (!servers.length) throw new Error('TURN ro\'yxati bo\'sh');
  // MediaGrid parametrlari javobdan ajratib olinadi (bo'lmasa eski rejim).
  gridConfig = asGridConfig(record?.grid);
  return servers;
}

/** Qo'ng'iroq/efir boshlanishida chaqiriladi; muvaffaqiyatsizlikda STUN ishlatiladi. */
export async function getTurnIceServers(): Promise<RTCIceServer[]> {
  if (cached && cached.expiresAt > Date.now()) return cached.servers;
  if (failureUntil > Date.now()) return [];
  if (isDemoMode() || typeof window === 'undefined' || typeof fetch !== 'function') return [];
  if (!pending) {
    pending = fetchTurnServers()
      .then((servers) => {
        cached = { servers, expiresAt: Date.now() + CACHE_TTL_MS };
        failureUntil = 0;
        return servers;
      })
      .catch(() => {
        failureUntil = Date.now() + FAILURE_CACHE_MS;
        return [];
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

/** Umumiy ICE konfiguratsiyasi: STUN + mavjud TURN. */
export async function getIceConfiguration(): Promise<RTCConfiguration> {
  const servers: RTCIceServer[] = [{ urls: DEFAULT_STUN }, { urls: CLOUDFLARE_STUN }];
  const custom = import.meta.env.VITE_STUN_URL;
  if (typeof custom === 'string' && custom.trim()) servers.push({ urls: custom.trim() });
  servers.push(...(await getTurnIceServers()));
  return {
    iceServers: servers,
    iceCandidatePoolSize: 4,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
  };
}

/** MediaGrid relay konfiguratsiyasi (muddati o'tgan bo'lsa null). */
export function getGridConfig(): GridConfig | null {
  if (!gridConfig) return null;
  if (gridConfig.exp * 1000 < Date.now()) {
    gridConfig = null;
    // Credential muddati tugadi — fonda yangilaymiz (natijani kutmaymiz).
    void getTurnIceServers();
    return null;
  }
  return gridConfig;
}
