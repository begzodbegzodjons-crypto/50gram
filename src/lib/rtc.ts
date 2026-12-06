import { createHash, createHmac } from "node:crypto";
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { networkMeta, rtcSessions, rtcSignals, turnNodes, users } from "@/db/schema";
import { sha256 } from "@/lib/crypto";
import { retry, withTimeout } from "@/lib/timeout";

/* ================================================================== */
/*  MediaGrid 2.5 — TURN/WebRTC boshqaruv tekisligi                    */
/*  Har bir qism izolyatsiyada: mandat, relay tanlash, admission,      */
/*  failover, telemetriya (EWMA), policy state-machine, xona holati.   */
/* ================================================================== */

export const ENGINE_VERSION = "MediaGrid/2.5";
export const SESSIONS_PER_RELAY = 100;
export const MIN_RELAYS = 4;
export const CREDENTIAL_TTL = 43200;
export const SIGNAL_TTL_MIN = 15;
export const RING_TIMEOUT_MS = 45000;
export const ICE_TIMEOUT_MS = 25000;

export type IceServer = { urls: string[]; username?: string; credential?: string };

export type RelayRole = "media" | "display-only";

/**
 * TURN_CITIES'dagi provayderlar orasida faqat Cloudflare haqiqiy TURN beradi.
 * github/tidb yozuvlari — to'r vizualizatsiyasi uchun (display-only): agar ular
 * ICE ro'yxatiga kirsa, gathering mavjud bo'lmagan hostda qotib qoladi.
 */
export function relayRole(provider: string): RelayRole {
  return provider === "cloudflare" ? "media" : "display-only";
}

export type Relay = {
  id: string;
  name: string;
  host: string;
  port: number;
  transport: string;
  protocol: string;
  region: string;
  city: string;
  country: string;
  zone: string;
  provider: string;
  status: string;
  score: number;
  failures: number;
  loadPct: number;
  capacityConcurrent: number;
  activeSessions: number;
  softLimit: number;
  hardLimit: number;
  peakSessions: number;
  bitrateKbps: number;
  rttMs: number;
  lossPct: number;
  ewmaRttMs: number;
  ewmaLossPct: number;
  priority: number;
  role: RelayRole;
  x: number;
  y: number;
};

const TURN_CITIES: { city: string; region: string; country: string; provider: string; zone: string; rtt: number; role: RelayRole }[] = [
  { city: "Toshkent", region: "Central Asia", country: "UZ", provider: "cloudflare", zone: "uz-east", rtt: 9, role: "media" },
  { city: "Samarqand", region: "Central Asia", country: "UZ", provider: "cloudflare", zone: "uz-central", rtt: 14, role: "media" },
  { city: "Nukus", region: "Karakalpakstan", country: "UZ", provider: "github", zone: "uz-west", rtt: 26, role: "display-only" },
  { city: "Farg'ona", region: "Fergana Valley", country: "UZ", provider: "tidb", zone: "uz-east", rtt: 21, role: "display-only" },
  { city: "Olmaota", region: "Kazakhstan", country: "KZ", provider: "cloudflare", zone: "kz-south", rtt: 33, role: "media" },
  { city: "Frankfurt", region: "EU-Central", country: "DE", provider: "cloudflare", zone: "eu-central", rtt: 58, role: "media" },
  { city: "Dubay", region: "MENA", country: "AE", provider: "github", zone: "mena", rtt: 71, role: "display-only" },
  { city: "Singapur", region: "APAC-Southeast", country: "SG", provider: "tidb", zone: "apac-se", rtt: 96, role: "display-only" },
  { city: "Istanbul", region: "TR-West", country: "TR", provider: "cloudflare", zone: "tr-west", rtt: 62, role: "media" },
  { city: "Seul", region: "APAC-North", country: "KR", provider: "tidb", zone: "apac-ne", rtt: 88, role: "display-only" },
  { city: "London", region: "EU-West", country: "GB", provider: "cloudflare", zone: "eu-west", rtt: 66, role: "media" },
  { city: "Nyu-York", region: "US-East", country: "US", provider: "github", zone: "us-east", rtt: 118, role: "display-only" },
];

/* ------------------------------------------------------------------ */
/*  1. MAXFIY MANDATLAR (coturn use-auth-secret mos, SHA1 + SHA256)    */
/* ------------------------------------------------------------------ */

/**
 * TURN HMAC siri — faqat muitdan. Production'da 24+ belgi majburiy:
 * dev-fallback kaliti bilan hamma ochiq tarmoqda TURN mandat chiqara olardi.
 */
export function turnSecret(nodeSecretRef = "MEDIAGRID_TURN_SECRET"): string {
  const secret = process.env.TURN_STATIC_AUTH_SECRET ?? process.env[nodeSecretRef];
  if (secret && secret.length >= 24) return secret;
  if (process.env.APP_ENV === "production") {
    throw new Error("TURN_STATIC_AUTH_SECRET is required in production (min 24 chars)");
  }
  return "dev-only-insecure-secret-do-not-ship";
}

export function secretConfigured(): boolean {
  return Boolean(process.env.TURN_STATIC_AUTH_SECRET);
}

export type EphemeralCredential = {
  username: string;
  credential: string;
  credentialType: "password";
  algorithm: "HMAC-SHA1" | "HMAC-SHA256";
  urls: string[];
  expires: number;
  ttlSec: number;
  relayId: string;
};

/** Vaqtinchalik mandat: username = "<expiry>:<userId8>:<relayId>", credential = base64(HMAC(secret, username)). */
export function ephemeralCredentials(
  node: { id: string; host: string; port: number; transport: string; protocol: string },
  userId: string,
  ttlSec = CREDENTIAL_TTL,
  algorithm: "HMAC-SHA1" | "HMAC-SHA256" = "HMAC-SHA1",
): EphemeralCredential {
  const expires = Math.floor(Date.now() / 1000) + ttlSec;
  const username = `${expires}:${userId.slice(0, 8)}:${node.id}`;
  const credential = createHmac(algorithm === "HMAC-SHA256" ? "sha256" : "sha1", turnSecret())
    .update(username)
    .digest("base64");
  const hostPort = `${node.host}:${node.port}`;
  const urls =
    node.transport === "turns"
      ? [`turns:${hostPort}?transport=${node.protocol}`]
      : [`turn:${hostPort}?transport=udp`, `turn:${hostPort}?transport=tcp`];
  return { username, credential, credentialType: "password", algorithm, urls, expires, ttlSec, relayId: node.id };
}

/** Mandatni server tarafda tekshirish (relay'ga ulanishdan oldin).
 *  Ikkala tomon ham SHA-256'ga hashlanadi — uzunlik solishtiruvi vaqt o'tkizuvchi
 *  ma'lumot sizishini (timing leak) beradi, shuning uchun doimiy uzunlikda taqqoslanadi. */
export function verifyCredential(username: string, credential: string, algorithm: "HMAC-SHA1" | "HMAC-SHA256" = "HMAC-SHA1") {
  const parts = username.split(":");
  const expires = Number(parts[0]);
  if (!Number.isFinite(expires) || expires * 1000 < Date.now()) {
    return { valid: false as const, reason: "expired" as const };
  }
  const expected = createHmac(algorithm === "HMAC-SHA256" ? "sha256" : "sha1", turnSecret())
    .update(username)
    .digest("base64");
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(credential ?? "").digest();
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0
    ? { valid: true as const, reason: null as null, expires, relayId: parts[2] ?? null }
    : { valid: false as const, reason: "mismatch" as const };
}

/** Haqiqiy public STUN'lar (soxta hostlar ICE gathering'ni qotirib qo'yardi). */
export const PUBLIC_STUN: IceServer = {
  urls: [
    "stun:stun.cloudflare.com:3478",
    "stun:stun.cloudflare.com:443",
    "stun:stun.l.google.com:19302",
    "stun:stun1.l.google.com:19302",
  ],
};

let turnCache: { at: number; servers: IceServer[] } | null = null;

/**
 * Cloudflare Calls TURN — HAQIQIY relay (turn.cloudflare.com).
 * Kalit server tarafda (CF_TURN_KEY_ID / CF_TURN_KEY_TOKEN); mijozga faqat
 * vaqtinchalik credential beriladi. 60 daqiqa keshlanadi.
 */
export async function cloudflareTurnServers(ttlSec = 86400): Promise<IceServer[] | null> {
  const id = process.env.CF_TURN_KEY_ID;
  const token = process.env.CF_TURN_KEY_TOKEN;
  if (!id || !token) return null;
  if (turnCache && Date.now() - turnCache.at < 3_600_000) return turnCache.servers;
  try {
    const res = await withTimeout(
      retry(() => fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: ttlSec }),
      }), { attempts: 2, baseMs: 150, label: "turn-credentials" }),
      3000,
      "turn-credentials",
    );
    if (!res.ok) return null;
    const d = (await res.json()) as { iceServers?: IceServer[] };
    if (!d.iceServers?.length) return null;
    turnCache = { at: Date.now(), servers: d.iceServers };
    return d.iceServers;
  } catch {
    return null;
  }
}

/**
 * ICE ro'yxati — FAQAT haqiqiy, yetib boradigan hostlardan:
 *  1. Cloudflare Realtime TURN (turn.cloudflare.com) — asosiy;
 *  2. self-hosted coturn (TURN_HOST/TURN_PORT, deploy/turn konteyneri) — agar sozlangan;
 *  3. public STUN.
 * TURN_CITIES'dagi display-only yozuvlar (github/tidb) ICE'ga HECH QACHON kirmaydi —
 * ular faqat mesh vizualizatsiyasi uchun. Production'da TURN umuman sozlanmaganda
 * qo'ng'iroq jim qotib qolmasligi uchun qat'iy xato beriladi.
 */
export async function iceServersFor(userId: string, opts: { relayOnly?: boolean } = {}) {
  const turn = await cloudflareTurnServers();
  if (!turn || turn.length === 0) {
    // Self-hosted coturn (deploy/turn) — haqiqiy media relay
    const host = process.env.TURN_HOST;
    if (host) {
      const node = { id: "coturn-self", host, port: Number(process.env.TURN_PORT ?? 3478), transport: "turn", protocol: "udp" };
      const c = ephemeralCredentials(node, userId);
      const server: IceServer = { urls: c.urls, username: c.username, credential: c.credential };
      const servers = opts.relayOnly ? [server] : [PUBLIC_STUN, server];
      return { iceServers: servers, credential: { provider: "coturn-self", username: c.username }, relayOnly: Boolean(opts.relayOnly), hasTurn: true };
    }
    if (process.env.APP_ENV === "production") {
      throw new Error("No TURN configured: set CF_TURN_KEY_ID and CF_TURN_KEY_TOKEN");
    }
    return { iceServers: [PUBLIC_STUN], credential: null, relayOnly: false, hasTurn: false };
  }
  const iceServers = opts.relayOnly
    ? turn.filter((s) => s.urls.some((u: string) => u.startsWith("turn")))
    : [PUBLIC_STUN, ...turn];
  return { iceServers, credential: { provider: "cloudflare-turn", username: turn[1]?.username ?? null }, relayOnly: Boolean(opts.relayOnly), hasTurn: true };
}

/* ------------------------------------------------------------------ */
/*  2. RELAY SALOMATLIGI: EWMA, score, admission, failover             */
/* ------------------------------------------------------------------ */

export async function activeSessionCount(): Promise<number> {
  const rows = await db
    .select({ c: sql<number>`count(*)` })
    .from(rtcSessions)
    .where(sql`${rtcSessions.status} in ('ringing','active')`);
  return rows[0]?.c ?? 0;
}

export async function simulatedCalls() {
  const rows = await db.select().from(networkMeta).where(eq(networkMeta.id, 1)).limit(1);
  return rows[0]?.simulatedCalls ?? 0;
}

export async function addSimulatedCalls(delta: number) {
  const rows = await db.select().from(networkMeta).where(eq(networkMeta.id, 1)).limit(1);
  if (!rows[0]) await db.insert(networkMeta).values({ id: 1, simulatedUsers: 0, simulatedCalls: 0 });
  const next = Math.max(0, (rows[0]?.simulatedCalls ?? 0) + delta);
  await db.update(networkMeta).set({ simulatedCalls: next, updatedAt: new Date() }).where(eq(networkMeta.id, 1));
  return next;
}

function layout(i: number) {
  const a = i * 2.39996323;
  const r = 0.12 + 0.38 * Math.sqrt((i + 1) / 16);
  return { x: Math.min(0.93, Math.max(0.07, 0.5 + Math.cos(a) * r)), y: Math.min(0.9, Math.max(0.1, 0.5 + Math.sin(a) * r * 0.9)) };
}

/** Qo'ng'iroqlar ko'paygani sari relay to'ri avtomatik kengayadi (limit yo'q). */
export async function ensureTurnCapacity(simulated?: number) {
  const live = await activeSessionCount();
  const sim = simulated ?? (await simulatedCalls());
  const load = live + sim;
  const desired = Math.max(MIN_RELAYS, Math.ceil(load / SESSIONS_PER_RELAY));
  const existing = await db.select().from(turnNodes).orderBy(asc(turnNodes.id));
  const created: string[] = [];

  for (let i = existing.length; i < desired; i++) {
    const c = TURN_CITIES[i % TURN_CITIES.length]!;
    const idx = i + 1;
    const id = `mg-turn-${idx.toString().padStart(2, "0")}`;
    const slug = c.city.toLowerCase().replace(/[^a-z]/g, "");
    const pos = layout(i);
    const seed = parseInt(sha256(id).slice(0, 8), 16);
    const transport = i % 3 === 2 ? "turns" : "turn";
    await db.insert(turnNodes).values({
      id,
      name: `${c.city} Relay ${idx.toString().padStart(2, "0")}`,
      host: `turn-${slug}.mediagrid.50gram.uz`,
      port: transport === "turns" ? 5349 : 3478,
      transport,
      protocol: i % 3 === 0 ? "udp" : i % 3 === 1 ? "tcp" : "tls",
      region: c.region,
      city: c.city,
      country: c.country,
      zone: c.zone,
      provider: c.provider,
      status: "online",
      loadPct: 6 + (seed % 24),
      capacityConcurrent: 420 + (seed % 4) * 60,
      softLimit: 320 + (seed % 4) * 40,
      hardLimit: 420 + (seed % 4) * 60,
      activeSessions: 0,
      rttMs: c.rtt + (seed % 7),
      ewmaRttMs: c.rtt + (seed % 7),
      lossPct: (seed % 9) / 10,
      ewmaLossPct: (seed % 9) / 10,
      priority: idx <= 2 ? 100 : 50 - (idx % 5) * 5,
      score: 100,
      x: pos.x,
      y: pos.y,
    });
    created.push(id);
  }

  const all = await db.select().from(turnNodes).orderBy(asc(turnNodes.id));
  const usable = all.length || 1;
  for (let i = 0; i < all.length; i++) {
    const n = all[i]!;
    const base = Math.floor(load / usable);
    const share = i === all.length - 1 ? Math.max(0, load - base * i) : base;
    const loadPct = n.capacityConcurrent ? Math.min(99, (share / n.capacityConcurrent) * 100) : 0;
    await db
      .update(turnNodes)
      .set({
        activeSessions: share,
        peakSessions: Math.max(n.peakSessions, share),
        loadPct: Math.round(loadPct * 10) / 10,
        lastPing: new Date(),
        status: n.status === "draining" ? "draining" : loadPct > 94 ? "draining" : "online",
      })
      .where(eq(turnNodes.id, n.id));
  }

  return { desired, created, load, simulated: sim, totalRelays: all.length };
}

type RelayRow = typeof turnNodes.$inferSelect;

/** Relay salomatlik bali (kichik = yaxshi). EWMA + yuk + zone + nosozliklar. */
export function relayScore(n: RelayRow, opts: { zone?: string; exclude?: string[] } = {}): number {
  if (opts.exclude?.includes(n.id)) return Number.POSITIVE_INFINITY;
  if (n.status !== "online") return Number.POSITIVE_INFINITY;
  if (n.activeSessions >= n.hardLimit) return Number.POSITIVE_INFINITY;

  const ewmaRtt = n.ewmaRttMs || n.rttMs;
  const ewmaLoss = n.ewmaLossPct || n.lossPct;
  let score = n.loadPct * 1.0 + ewmaRtt / 3 + ewmaLoss * 7 + n.failures * 18 + n.rttMs / 8 - n.priority / 10;
  if (opts.zone && n.zone === opts.zone) score -= 34;
  if (n.protocol === "udp") score -= 7;
  if (n.transport === "turns") score += 4;
  if (n.activeSessions >= n.softLimit) score += 45;
  return Math.round(score * 10) / 10;
}

export type PickResult = { relay: RelayRow | null; score: number; admission: Admission; matrix: { id: string; city: string; score: number; eligible: boolean }[] };
export type Admission = { state: "open" | "soft" | "hard" | "provisioning"; headroom: number; active: number; capacity: number };

async function admissionState(nodes: RelayRow[]): Promise<Admission> {
  const active = nodes.reduce((a, n) => a + n.activeSessions, 0);
  const capacity = nodes.reduce((a, n) => a + n.hardLimit, 0);
  const headroom = Math.max(0, capacity - active);
  const allHard = nodes.length > 0 && nodes.every((n) => n.activeSessions >= n.hardLimit);
  const allSoft = nodes.length > 0 && nodes.every((n) => n.activeSessions >= n.softLimit);
  return { state: allHard ? "provisioning" : allSoft ? "hard" : headroom < capacity * 0.15 ? "soft" : "open", headroom, active, capacity };
}

/** Eng sog'lom relay'ni tanlash + admission nazorati + kerak bo'lsa darhol quvvat qo'shish. */
export async function pickRelay(opts: { exclude?: string[]; zone?: string; callId?: string } = {}): Promise<PickResult> {
  await ensureTurnCapacity().catch(() => null);
  let pool = await db.select().from(turnNodes).orderBy(asc(turnNodes.priority));
  let scored = pool.map((n) => ({ n, score: relayScore(n, opts) }));
  let eligible = scored.filter((s) => Number.isFinite(s.score)).sort((a, b) => a.score - b.score);

  // Barcha relay band → cheksiz gorizontal kengayish
  if (eligible.length === 0) {
    const load = (await activeSessionCount()) + (await simulatedCalls()) + SESSIONS_PER_RELAY;
    await ensureTurnCapacity(load).catch(() => null);
    pool = await db.select().from(turnNodes).orderBy(asc(turnNodes.priority));
    scored = pool.map((n) => ({ n, score: relayScore(n, opts) }));
    eligible = scored.filter((s) => Number.isFinite(s.score)).sort((a, b) => a.score - b.score);
  }

  const best = eligible[0] ?? null;
  if (best) {
    await db
      .update(turnNodes)
      .set({ activeSessions: sql`${turnNodes.activeSessions}`, lastPing: new Date() })
      .where(eq(turnNodes.id, best.n.id));
  }

  return {
    relay: best?.n ?? null,
    score: best?.score ?? -1,
    admission: await admissionState(pool),
    matrix: scored
      .sort((a, b) => a.score - b.score)
      .slice(0, 6)
      .map((s) => ({ id: s.n.id, city: s.n.city, score: s.score, eligible: Number.isFinite(s.score) })),
  };
}

/** Mijoz telemetriyasidan relay EWMA yangilash — tanlov vaqt o'tishi bilan aqllilashadi. */
export async function recordRelayTelemetry(relayId: string, sample: { rttMs?: number; lossPct?: number; sessions?: number; failed?: boolean }) {
  const rows = await db.select().from(turnNodes).where(eq(turnNodes.id, relayId)).limit(1);
  const n = rows[0];
  if (!n) return { ok: false as const };

  const alpha = 0.28;
  const ewmaRttMs = sample.rttMs != null ? Math.round((n.ewmaRttMs * (1 - alpha) + sample.rttMs * alpha) * 10) / 10 : n.ewmaRttMs;
  const ewmaLossPct = sample.lossPct != null ? Math.round((n.ewmaLossPct * (1 - alpha) + sample.lossPct * alpha) * 100) / 100 : n.ewmaLossPct;
  const degrade = sample.failed === true || ewmaLossPct > 22 || ewmaRttMs > 850;
  const recovered = !degrade && ewmaLossPct < 1.6 && ewmaRttMs < 130;

  const failures = degrade ? n.failures + 1 : recovered ? 0 : n.failures;
  const status = failures >= 2 ? "draining" : recovered && n.status === "draining" ? "online" : n.status;
  const score = relayScore({ ...n, ewmaRttMs, ewmaLossPct, failures, status });

  await db
    .update(turnNodes)
    .set({
      ewmaRttMs,
      ewmaLossPct,
      rttMs: sample.rttMs != null ? Math.round(sample.rttMs) : n.rttMs,
      lossPct: sample.lossPct != null ? Math.round(sample.lossPct * 10) / 10 : n.lossPct,
      failures,
      status,
      score: Number.isFinite(score) ? score : 999,
      lastPing: new Date(),
      lastFailureAt: degrade ? new Date() : n.lastFailureAt,
    })
    .where(eq(turnNodes.id, relayId));

  return { ok: true as const, ewmaRttMs, ewmaLossPct, failures, status, degraded: degrade, recovered };
}

/** Nosoz relay'dan barcha seanslarni sog'lom relay'ga ko'chirish. */
export async function failoverRelay(fromId: string, reason = "nosozlik") {
  const from = (await db.select().from(turnNodes).where(eq(turnNodes.id, fromId)).limit(1))[0];
  const target = await pickRelay({ exclude: [fromId] });
  const next = target.relay;

  const live = await db
    .select({ id: rtcSessions.id, relayHistory: rtcSessions.relayHistory })
    .from(rtcSessions)
    .where(and(eq(rtcSessions.relayId, fromId), sql`${rtcSessions.status} in ('ringing','active')`));

  for (const s of live) {
    await db
      .update(rtcSessions)
      .set({ relayId: next?.id ?? null, relayHistory: [...(s.relayHistory ?? []), `${fromId}->${next?.id ?? "none"}`], reconnects: sql`${rtcSessions.reconnects} + 1` })
      .where(eq(rtcSessions.id, s.id));
  }

  if (from) {
    await db
      .update(turnNodes)
      .set({ status: "draining", failures: from.failures + 1, score: 999, lastFailureAt: new Date(), activeSessions: 0 })
      .where(eq(turnNodes.id, fromId));
  }
  await ensureTurnCapacity().catch(() => null);

  return { from: fromId, to: next?.id ?? null, migrated: live.length, reason, admission: target.admission };
}

/* ------------------------------------------------------------------ */
/*  3. POLICY STATE-MACHINE (L0..L4) — gisteresis bilan                 */
/* ------------------------------------------------------------------ */

export type Metrics = {
  rttMs?: number;
  lossPct?: number;
  jitterMs?: number;
  kbps?: number;
  fps?: number;
  audioKbps?: number;
  candidateType?: string;
  iceState?: string;
  connState?: string;
  stalledFrames?: number;
  freezes?: number;
  freezeDurationMs?: number;
  framesDropped?: number;
  pliCount?: number;
  availableOutKbps?: number;
  trendLoss?: number;
  trendRtt?: number;
};

export type Advice = {
  level: PolicyLevel;
  maxVideoKbps: number;
  maxFramerate: number;
  scaleResolutionDownBy: number;
  degradationPreference: "maintain-framerate" | "maintain-resolution" | "balanced";
  audioPriority: boolean;
  audioOnly: boolean;
  iceRestart: boolean;
  relaySwitch: boolean;
  relayOnly: boolean;
  simulcastLayers: number;
  preferCodec: string;
  reason: string;
  severity: "ok" | "warn" | "critical";
  escalated: boolean;
  deescalated: boolean;
};

export type PolicyLevel = "L0" | "L1" | "L2" | "L3" | "L4";

export const POLICY_LEVELS: Record<PolicyLevel, { name: string; video: string; audio: string; action: string }> = {
  L0: { name: "Barqaror", video: "1400 kbps · 30fps · 720p", audio: "Opus 48kbps", action: "to'liq sifat" },
  L1: { name: "Yumshoq pasaytirish", video: "980 kbps · 24fps", audio: "Opus 48kbps", action: "bitrate 70%" },
  L2: { name: "Moslashuv", video: "630 kbps · 18fps · 1.5x downscale", audio: "Opus 40kbps + FEC", action: "video cheklandi" },
  L3: { name: "Ovoz ustuvor", video: "280 kbps · 12fps · 2x downscale", audio: "Opus 32kbps + FEC + DTX", action: "audio bandligi kafolatlandi" },
  L4: { name: "Faqat ovoz + tiklash", video: "o'chirilgan (40 kbps placeholder)", audio: "Opus 32kbps, ustuvor", action: "ICE restart + relay switch" },
};

const LEVEL_ORDER: PolicyLevel[] = ["L0", "L1", "L2", "L3", "L4"];
const DWELL_MS = 5000;

function targetLevel(m: Metrics): PolicyLevel {
  const rtt = m.rttMs ?? 0;
  const loss = m.lossPct ?? 0;
  const jitter = m.jitterMs ?? 0;
  const fps = m.fps ?? 30;
  const stalled = m.stalledFrames ?? 0;
  const trendLoss = m.trendLoss ?? 0;
  const trendRtt = m.trendRtt ?? 0;
  const iceFailed = m.iceState === "failed" || m.connState === "failed";

  if (iceFailed || (loss > 12 && rtt > 500) || stalled >= 6) return "L4";
  if (loss > 8 || rtt > 350 || jitter > 120 || stalled >= 4 || (trendLoss > 3 && loss > 5)) return "L3";
  if (loss > 4 || rtt > 240 || jitter > 70 || fps < 12 || (trendRtt > 120 && rtt > 180)) return "L2";
  if (loss > 1.5 || rtt > 160 || jitter > 40 || fps < 22) return "L1";
  return "L0";
}

function exitOk(level: PolicyLevel, m: Metrics): boolean {
  const rtt = m.rttMs ?? 0;
  const loss = m.lossPct ?? 0;
  const jitter = m.jitterMs ?? 0;
  const fps = m.fps ?? 30;
  const stalled = m.stalledFrames ?? 0;
  const healthy = m.iceState !== "failed" && m.connState !== "failed";
  switch (level) {
    case "L1":
      return healthy && loss < 1 && rtt < 130 && jitter < 30 && fps >= 24 && stalled === 0;
    case "L2":
      return healthy && loss < 2.6 && rtt < 190 && jitter < 55 && fps >= 18;
    case "L3":
      return healthy && loss < 5.5 && rtt < 280 && jitter < 95 && stalled < 3;
    case "L4":
      return healthy && loss < 9 && rtt < 420 && stalled < 3 && (m.iceState === "connected" || m.connState === "connected");
    default:
      return true;
  }
}

export type PolicyState = { level: PolicyLevel; since: number; goodStreak: number; at: number };

function adviceFor(level: PolicyLevel, m: Metrics, escalated: boolean, deescalated: boolean): Advice {
  const base: Omit<Advice, "level" | "reason" | "severity" | "escalated" | "deescalated"> = {
    maxVideoKbps: 1400,
    maxFramerate: 30,
    scaleResolutionDownBy: 1,
    degradationPreference: "balanced",
    audioPriority: true,
    audioOnly: false,
    iceRestart: false,
    relaySwitch: false,
    relayOnly: false,
    simulcastLayers: 3,
    preferCodec: "VP8;opus",
  };

  switch (level) {
    case "L1":
      return { ...base, level, maxVideoKbps: 980, maxFramerate: 24, simulcastLayers: 2, reason: `RTT ${Math.round(m.rttMs ?? 0)}ms / loss ${(m.lossPct ?? 0).toFixed(1)}% — yumshoq pasaytirish`, severity: "warn", escalated, deescalated };
    case "L2":
      return { ...base, level, maxVideoKbps: 630, maxFramerate: 18, scaleResolutionDownBy: 1.5, degradationPreference: "maintain-framerate", preferCodec: "VP8;opus+fec", reason: `loss ${(m.lossPct ?? 0).toFixed(1)}% / jitter ${Math.round(m.jitterMs ?? 0)}ms — video cheklandi, audio FEC yoqildi`, severity: "warn", escalated, deescalated };
    case "L3":
      return { ...base, level, maxVideoKbps: 280, maxFramerate: 12, scaleResolutionDownBy: 2, degradationPreference: "maintain-framerate", preferCodec: "opus+fec+dtx", reason: `Ovoz ustuvor: loss ${(m.lossPct ?? 0).toFixed(1)}% / RTT ${Math.round(m.rttMs ?? 0)}ms — video 280kbps, audio bandligi kafolatlangan`, severity: "critical", escalated, deescalated };
    case "L4":
      return { ...base, level, maxVideoKbps: 0, maxFramerate: 0, scaleResolutionDownBy: 2, audioOnly: true, iceRestart: true, relaySwitch: true, simulcastLayers: 1, preferCodec: "opus+dtx", reason: `ICE ${m.iceState ?? "?"}/${m.connState ?? "?"} · stalled ${m.stalledFrames ?? 0} → faqat ovoz, ICE restart va relay almashtirish`, severity: "critical", escalated, deescalated };
    default:
      return { ...base, level: "L0", reason: "Kanal barqaror — to'liq sifat", severity: "ok", escalated, deescalated };
  }
}

/**
 * Policy qadami: gisteresis (DWELL_MS) bilan — tez-tez tebranish (oscillation) bo'lmaydi.
 * Yuqoriga (yomonlashganda) darhol, pastga (yaxshilanganda) faqat barqaror seriyadan keyin.
 */
export function policyStep(prev: PolicyState | null, m: Metrics, now = Date.now()): { state: PolicyState; advice: Advice } {
  const state: PolicyState = prev ?? { level: "L0", since: now, goodStreak: 0, at: now };
  const target = targetLevel(m);
  const curIdx = LEVEL_ORDER.indexOf(state.level);
  const tgtIdx = LEVEL_ORDER.indexOf(target);

  let next = state.level;
  let escalated = false;
  let deescalated = false;
  let goodStreak = state.goodStreak;

  if (tgtIdx > curIdx) {
    next = target; // darhol eskalatsiya
    escalated = true;
    goodStreak = 0;
  } else if (tgtIdx < curIdx) {
    const canExit = exitOk(state.level, m);
    goodStreak = canExit ? goodStreak + 1 : 0;
    const dwellPassed = now - state.since >= DWELL_MS;
    if (canExit && goodStreak >= 3 && dwellPassed) {
      next = LEVEL_ORDER[Math.max(0, curIdx - 1)]!; // bir pog'ona pastga
      deescalated = true;
      goodStreak = 0;
    }
  } else {
    goodStreak = exitOk(state.level, m) ? goodStreak + 1 : 0;
  }

  const nextState: PolicyState = {
    level: next,
    since: next !== state.level ? now : state.since,
    goodStreak,
    at: now,
  };
  return { state: nextState, advice: adviceFor(next, m, escalated, deescalated) };
}

/** Eski API bilan moslik: bir martalik tavsiya (holat saqlanmasdan). */
export function advise(m: Metrics): Advice {
  return policyStep({ level: "L0", since: Date.now(), goodStreak: 0, at: Date.now() }, m).advice;
}

export function qualityScore(m: Metrics): number {
  const rtt = Math.max(0, 100 - (m.rttMs ?? 0) / 5);
  const loss = Math.max(0, 100 - (m.lossPct ?? 0) * 11);
  const jitter = Math.max(0, 100 - (m.jitterMs ?? 0) * 1.1);
  const fps = Math.min(100, ((m.fps ?? 30) / 30) * 100);
  const freeze = Math.max(0, 100 - (m.freezes ?? 0) * 12);
  return Math.round(rtt * 0.26 + loss * 0.28 + jitter * 0.16 + fps * 0.18 + freeze * 0.12);
}

/* ------------------------------------------------------------------ */
/*  4. XONA HOLATI (reconnect / resync) va signallar                   */
/* ------------------------------------------------------------------ */

export async function roomState(callId: string, viewerId: string) {
  const sessions = await db.select().from(rtcSessions).where(eq(rtcSessions.id, callId)).limit(1);
  const session = sessions[0];
  if (!session) return null;
  if (session.callerId !== viewerId && session.calleeId !== viewerId) return null;

  const ids = [session.callerId, session.calleeId].filter(Boolean) as string[];
  const people = ids.length ? await db.select().from(users).where(inArray(users.id, ids)) : [];
  const signals = await db
    .select()
    .from(rtcSignals)
    .where(eq(rtcSignals.callId, callId))
    .orderBy(desc(rtcSignals.id))
    .limit(60);
  signals.reverse();

  const relay = session.relayId ? (await db.select().from(turnNodes).where(eq(turnNodes.id, session.relayId)).limit(1))[0] : null;
  const age = Date.now() - session.startedAt.getTime();

  return {
    callId,
    kind: session.kind,
    status: session.status,
    policyLevel: session.policyLevel,
    relay: relay ? { id: relay.id, name: relay.name, city: relay.city, score: relay.score } : null,
    participants: people.map((p) => ({ id: p.id, name: p.name, username: p.username, avatarUrl: p.avatarUrl, role: p.id === session.callerId ? "caller" : "callee" })),
    signals: signals.map((s) => ({ id: s.id, from: s.fromUserId, kind: s.kind, payload: s.payload, at: s.createdAt.toISOString() })),
    timers: {
      ringTimeoutMs: RING_TIMEOUT_MS,
      iceTimeoutMs: ICE_TIMEOUT_MS,
      ageMs: age,
      ringExpired: session.status === "ringing" && age > RING_TIMEOUT_MS,
    },
    resync: {
      token: session.resyncToken,
      needOffer: session.status === "active" && session.callerId === viewerId,
      reconnects: session.reconnects,
      relayHistory: session.relayHistory,
    },
    metrics: {
      quality: session.quality,
      rtt: session.avgRttMs,
      loss: session.avgLossPct,
      jitter: session.avgJitterMs,
      fps: session.avgFps,
      heals: session.heals,
      restarts: session.restarts,
      freezes: session.freezes,
    },
  };
}

export async function myActiveCalls(userId: string) {
  const rows = await db
    .select()
    .from(rtcSessions)
    .where(and(sql`${rtcSessions.callerId} = ${userId} or ${rtcSessions.calleeId} = ${userId}`, sql`${rtcSessions.status} in ('ringing','active')`))
    .orderBy(desc(rtcSessions.startedAt))
    .limit(3);
  return rows.map((r) => ({ callId: r.id, kind: r.kind, status: r.status, peerId: r.callerId === userId ? r.calleeId : r.callerId, startedAt: r.startedAt.toISOString() }));
}

export async function cleanupSignals() {
  const cutoff = new Date(Date.now() - SIGNAL_TTL_MIN * 60000);
  await db.delete(rtcSignals).where(lt(rtcSignals.createdAt, cutoff)).catch(() => undefined);
}

/* ------------------------------------------------------------------ */
/*  5. DIAGNOSTIKA — MediaGrid Doktor                                  */
/* ------------------------------------------------------------------ */

export async function diagnosePath(userId: string) {
  const picked = await pickRelay();
  const all = await db.select().from(turnNodes).orderBy(asc(turnNodes.score));
  const cred = picked.relay ? ephemeralCredentials(picked.relay, userId) : null;
  const credCheck = cred ? verifyCredential(cred.username, cred.credential) : null;
  const sessions = await db
    .select()
    .from(rtcSessions)
    .orderBy(desc(rtcSessions.startedAt))
    .limit(50);

  const avgQuality = sessions.length ? Math.round(sessions.reduce((a, s) => a + s.quality, 0) / sessions.length) : 100;
  const heals = sessions.reduce((a, s) => a + s.heals + s.restarts, 0);
  const degraded = all.filter((n) => n.status !== "online");

  const issues: string[] = [];
  const fixes: string[] = [];
  if (!secretConfigured()) {
    issues.push("TURN_STATIC_AUTH_SECRET muhitda o'rnatilmagan — ishlab chiqarish uchun majburiy");
    fixes.push("Cloudflare: `wrangler pages secret put TURN_STATIC_AUTH_SECRET`");
  }
  if (degraded.length) {
    issues.push(`${degraded.length} relay draining holatida`);
    fixes.push("Nosoz relay'larni failover qiling yoki yangi relay qo'shing (admission avtomatik qiladi)");
  }
  if (picked.admission.state !== "open") {
    issues.push(`Admission holati: ${picked.admission.state} (headroom ${picked.admission.headroom})`);
    fixes.push("Relay to'rini kengaytiring — har 100 parallel qo'ng'iroqqa +1 relay");
  }
  if (avgQuality < 85) {
    issues.push(`O'rtacha sifat ${avgQuality}/100`);
    fixes.push("L2/L3 policy praglarini yumshating yoki mintaqaviy relay qo'shing");
  }
  if (credCheck && !credCheck.valid) issues.push("Mandat tekshiruvi muvaffaqiyatsiz");

  const score = Math.max(0, Math.min(100, Math.round(avgQuality * 0.5 + (100 - Math.min(100, degraded.length * 15)) * 0.2 + (picked.admission.state === "open" ? 30 : 12))));

  return {
    engine: ENGINE_VERSION,
    score,
    verdict: score > 88 ? "A'lo — muammo yo'q" : score > 70 ? "Yaxshi — kichik sozlamalar mumkin" : "Diqqat talab qiladi",
    credential: cred
      ? { valid: Boolean(credCheck?.valid), algorithm: cred.algorithm, ttlSec: cred.ttlSec, expires: cred.expires, relayId: cred.relayId, urls: cred.urls, username: cred.username, credential: cred.credential }
      : null,
    selectedRelay: picked.relay
      ? { id: picked.relay.id, name: picked.relay.name, city: picked.relay.city, zone: picked.relay.zone, score: picked.score, ewmaRttMs: picked.relay.ewmaRttMs, ewmaLossPct: picked.relay.ewmaLossPct, protocol: picked.relay.protocol, transport: picked.relay.transport }
      : null,
    admission: picked.admission,
    matrix: picked.matrix,
    relays: all.map((n) => ({
      id: n.id,
      city: n.city,
      zone: n.zone,
      status: n.status,
      score: n.score,
      failures: n.failures,
      ewmaRttMs: n.ewmaRttMs,
      ewmaLossPct: n.ewmaLossPct,
      activeSessions: n.activeSessions,
      softLimit: n.softLimit,
      hardLimit: n.hardLimit,
      peakSessions: n.peakSessions,
    })),
    policy: {
      levels: POLICY_LEVELS,
      dwellMs: DWELL_MS,
      escalation: "darhol (bir pog'ona sakrash mumkin)",
      deescalation: "3 ta yaxshi namuna + 5s dwell",
      audioFloorKbps: 32,
      videoFloorKbps: 0,
    },
    history: { sessions: sessions.length, avgQuality, heals, avgRtt: sessions.length ? Math.round(sessions.reduce((a, s) => a + s.avgRttMs, 0) / sessions.length) : 0 },
    issues,
    fixes,
    clientChecklist: [
      "getUserMedia: audio(echoCancellation, noiseSuppression, autoGainControl) + video(720p30)",
      "Perfect negotiation (polite/impolite) — glare yo'q",
      "ICE kandidatlar navbatda saqlanadi (remote SDP'dan oldin kelganlar)",
      "12s ichida ulanmasa → iceTransportPolicy: 'relay' (TURN majburiy)",
      "getStats: freezeCount, totalFreezesDuration, framesDropped, pliCount, jitterBufferDelay",
      "Policy qo'llash: ≥1.5s oraliq, faqat o'zgarganda (setParameters spami yo'q)",
      "Audio track hech qachon o'chirilmaydi — video L4'da o'chadi",
    ],
  };
}

/* ------------------------------------------------------------------ */
/*  6. SNAPSHOT (konsol uchun)                                         */
/* ------------------------------------------------------------------ */

export async function relaySnapshot() {
  const relays = await db.select().from(turnNodes).orderBy(asc(turnNodes.id));
  const sessions = await db.select().from(rtcSessions).orderBy(desc(rtcSessions.startedAt)).limit(40);

  let capacity = 0;
  let active = 0;
  let rtt = 0;
  let loss = 0;
  let score = 0;
  const byProvider: Record<string, number> = { cloudflare: 0, tidb: 0, github: 0 };
  for (const r of relays) {
    capacity += r.hardLimit;
    active += r.activeSessions;
    rtt += r.ewmaRttMs || r.rttMs;
    loss += r.ewmaLossPct || r.lossPct;
    score += r.score;
    byProvider[r.provider] = (byProvider[r.provider] ?? 0) + 1;
  }

  const n = relays.length || 1;
  return {
    relays: relays.map((r) => ({ ...r, role: relayRole(r.provider), lastPing: r.lastPing.toISOString(), createdAt: (r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString()), lastFailureAt: r.lastFailureAt?.toISOString() ?? null })) as unknown as Relay[],
    sessions: sessions.map((s) => ({
      ...s,
      startedAt: s.startedAt.toISOString(),
      answeredAt: s.answeredAt?.toISOString() ?? null,
      endedAt: s.endedAt?.toISOString() ?? null,
    })),
    summary: {
      relayCount: relays.length,
      capacity,
      active,
      avgRtt: Math.round(rtt / n),
      avgLoss: Math.round((loss / n) * 10) / 10,
      avgScore: Math.round((score / n) * 10) / 10,
      online: relays.filter((r) => r.status === "online").length,
      draining: relays.filter((r) => r.status === "draining").length,
      byProvider,
      avgQuality: sessions.length ? Math.round(sessions.reduce((a, s) => a + s.quality, 0) / sessions.length) : 100,
      totalHeals: sessions.reduce((a, s) => a + s.heals, 0),
      totalRestarts: sessions.reduce((a, s) => a + s.restarts, 0),
      totalFreezes: sessions.reduce((a, s) => a + s.freezes, 0),
    },
    admission: await admissionState(relays),
    policy: POLICY_LEVELS,
    engine: ENGINE_VERSION,
  };
}
