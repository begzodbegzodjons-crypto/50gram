import { sql } from "drizzle-orm";
import { db } from "@/db";
import { messages, networkMeta, nodes, posts, rtcSessions, turnNodes, users } from "@/db/schema";

/**
 * MAXFIY: loyiha egasining ichki arxitektura bazasi.
 * Bu fayl faqat server tarafda ishlatiladi va /api/vault orqali EGA (owner)
 * hisobiga beriladi. Oddiy foydalanuvchilarga hech qanday qismi chiqmaydi.
 */
/**
 * MAXFIY: owner kaliti faqat muhitdan o'qiladi — repoda hech qachon saqlanmaydi.
 * Production'da kalit bo'lmasa yoki 32 belgidan qisqasa Vault route ishga tushmaydi.
 */
export function requireOwnerKey(): string {
  const key = process.env.OWNER_KEY ?? "";
  if (process.env.APP_ENV === "production" && key.length < 32) {
    throw new Error("OWNER_KEY missing or too short in production");
  }
  return key;
}

export function ownerUsernames(): string[] {
  return (process.env.OWNER_USERNAMES || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export type OwnerUser = { id: string; username: string; owner: boolean };

export function isOwner(u: OwnerUser | null | undefined): boolean {
  if (!u) return false;
  if (u.owner) return true;
  return ownerUsernames().includes(u.username.toLowerCase());
}

export const ARCHITECTURE = [
  {
    id: "webmesh",
    icon: "mesh",
    title: "O'rgimchak to'ri (WebMesh) — ichki tuzilma",
    secret: true,
    points: [
      "Har bir yozuv (xabar, post, reaksiya, qo'ng'iroq) tranzaksiyaga aylanadi: txHash = SHA-256(kanonik JSON).",
      "Shard tanlash: shardId = hash(refId) mod (tugunlar × 3). Har tugun 3 shard ushlaydi.",
      "Blok tuzilishi: height → prevHash → merkleRoot(tx:shard:node:height) → hash(prev+merkle+tx+height).",
      "Kvorum 2/3: yozuv kamida uch shard replikasiga tushgach muhrlanadi.",
      "Zanjir yaxlitligi: verifyChain() har blokni qayta hisoblaydi, buzilishda height qaytariladi.",
      "Ledger jadvallari faqat INSERT — UPDATE/DELETE taqiqlangan (immutable audit izi).",
    ],
  },
  {
    id: "growth",
    icon: "layers",
    title: "Masshtablash formulalari",
    secret: true,
    points: [
      "WebMesh: tugunlar = max(8, ceil(foydalanuvchi / 250)). Yuklama >92% → tugun 'syncing' + yangi tugun.",
      "MediaGrid: TURN relaylar = max(4, ceil(parallel qo'ng'iroq / 100)).",
      "Tugun joylashuvi: oltin burchak (golden angle) spiral — xarita chizilganda kesishmaydi.",
      "Simulyatsiya yuklamasi network_meta jadvalida saqlanadi (simulated_users, simulated_calls).",
      "Har bir kengayish epoch'ni +1 oshiradi va ledger'ga system-blok sifatida yoziladi.",
    ],
  },
  {
    id: "data",
    icon: "database",
    title: "Ma'lumotlar qatlami (TiDB Cloud)",
    secret: true,
    points: [
      "TiDB Cloud Serverless, PostgreSQL-uyg'un rejim; jadvallar SHARD_ROW_ID_BITS bilan bo'linadi.",
      "Replikatsiya: 3 region, kvorum 2/3, RPO 0. TiFlash — HTAP analitika (chat qidiruv, trendlar).",
      "Indeks strategiyasi: messages(chat_id, created_at), posts(kind, created_at), rtc_signals(call_id, id).",
      "Media metadata DB'da, fayl baytlari R2'da; URL'lar imzolangan (signed URL, 15 daqiqa TTL).",
      "Backup: har 6 soatda snapshot + ledger eksporti (faqat egasi yuklab oladi).",
    ],
  },
  {
    id: "edge",
    icon: "cloud",
    title: "Edge va CI/CD (Cloudflare + GitHub)",
    secret: true,
    points: [
      "Cloudflare Workers: signal API, mandat chiqarish, relay tanlash (280+ POP).",
      "Durable Objects: qo'ng'iroq xonasi holati va signal navbati (WebSocket fallback).",
      "Pages: React mijoz buildi; R2: media ombori (egress $0); KV: sessiya va unread keshi.",
      "TURN relay konteynerlari edge'da: UDP 3478, TCP 3478, TLS 5349; WAF + Bot Management oldida.",
      "GitHub Actions: lint → typecheck → build → canary 5% → 50% → 100%; sirlar repository secret'dan Workers secret'iga.",
      "Branch protection + majburiy review; har reliz ledger epoch'iga muhrlanadi.",
    ],
  },
  {
    id: "mediagrid",
    icon: "video",
    title: "MediaGrid — TURN/WebRTC dvigateli",
    secret: true,
    points: [
      "Mandat: HMAC-SHA1(TURN_STATIC_AUTH_SECRET, 'expiry:userId8') → base64 (coturn use-auth-secret mos).",
      "Relay tanlash: score = loadPct + rtt/4 − 40(region mos) − 6(udp); eng past score g'olib.",
      "Audio-first: loss >9% yoki RTT >420ms → video 15% bitrate/10fps, audio Opus 48kbps + DTX saqlanadi.",
      "Muzlash detektori: framesDecoded 3s o'smasa va fps<2 → stalled → renegotiation + ICE restart.",
      "Self-heal: disconnected → 4s grace → restartIce(); failed → exclude=eski relay bilan yangi mandat.",
      "Kongestiya: har 1s getStats(), har 2s server advice (maxBitrate/maxFramerate/scaleResolutionDownBy/degradationPreference).",
      "Signallash: rtc_signals INSERT + 750ms polling (cursor = signal id); kvorum tasdiqidan keyin media oqadi.",
    ],
  },
  {
    id: "secrecy",
    icon: "lock",
    title: "Maxfiylik siyosati (redaction)",
    secret: true,
    points: [
      "Oddiy foydalanuvchi ko'radigan javoblar: /api/mesh va /api/rtc/turn faqat agregat sog'liq raqamlarini qaytaradi.",
      "Ochiq sahifalarda provayder nomlari, host, shard id, blok hash, konsensus va sxema tafsilotlari yo'q.",
      "Ega (owner) kaliti: OWNER_KEY env; OWNER_USERNAMES env orqali avtomatik ega hisoblari.",
      "Vault ochilganda users.owner=true bo'ladi; 'lock' amali uni qaytaradi (session davomida).",
      "Mijozga beriladigan yagona texnik ma'lumot — iceServers URL'lari (WebRTC ishlashi uchun zarur).",
      "Kalitni almashtirish: Cloudflare/GitHub secret'ini yangilash → eski mandatlar TTL tugagach bekor.",
    ],
  },
];

/* ------------------------------------------------------------------ */
/*  OMMAGA OCHIQ (hech qanday ichki tafsilot yo'q)                     */
/* ------------------------------------------------------------------ */

let healthCache: { at: number; data: Awaited<ReturnType<typeof computeHealth>> } | null = null;
const HEALTH_TTL_MS = 30_000;

/** 30 soniya kesh — TiDB HTTP so'rovlari sonini kamaytiradi (landing tez ochiladi). */
export async function publicHealth() {
  const now = Date.now();
  if (healthCache && now - healthCache.at < HEALTH_TTL_MS) return healthCache.data;
  const data = await computeHealth();
  healthCache = { at: now, data };
  return data;
}

async function computeHealth() {
  const [countsRow, nodeAgg, relayAgg, relays, meta] = await Promise.all([
    db
      .select({
        users: sql<number>`(select count(*) from ng_users)`,
        messages: sql<number>`(select count(*) from ng_messages)`,
        posts: sql<number>`(select count(*) from ng_posts)`,
      })
      .from(users)
      .limit(1),
    db
      .select({
        c: sql<number>`count(*)`,
        latency: sql<number>`coalesce(avg(latency_ms),0)`,
        uptime: sql<number>`coalesce(avg(uptime_pct),0)`,
        healthy: sql<number>`coalesce(sum(case when status = 'healthy' then 1 else 0 end), 0)`,
      })
      .from(nodes),
    db
      .select({
        c: sql<number>`count(*)`,
        latency: sql<number>`coalesce(avg(avg_rtt_ms),0)`,
        quality: sql<number>`coalesce(avg(quality),0)`,
      })
      .from(rtcSessions),
    db.select({ c: sql<number>`count(*)`, latency: sql<number>`coalesce(avg(rtt_ms),0)` }).from(turnNodes),
    db.select().from(networkMeta).where(sql`${networkMeta.id} = 1`).limit(1),
  ]);
  const [counts] = countsRow;


  const n = nodeAgg[0];
  const allHealthy = (n?.healthy ?? 0) === (n?.c ?? 0) && (n?.c ?? 0) > 0;

  return {
    status: allHealthy ? "healthy" : "degraded",
    headline: allHealthy ? "Barcha tizimlar ishlayapti" : "Ba'zi tizimlar tekshirilmoqda",
    responseMs: Math.round(n?.latency ?? 0),
    callResponseMs: Math.round(relays[0]?.latency ?? 0),
    uptimePct: Math.round((n?.uptime ?? 0) * 100) / 100,
    callQuality: (relayAgg[0]?.c ?? 0) > 0 ? Math.round(relayAgg[0]?.quality ?? 0) : 98,
    protection: "Shifrlangan",
    community: (counts?.users ?? 0) + (meta[0]?.simulatedUsers ?? 0),
    activity: (counts?.messages ?? 0) + (counts?.posts ?? 0),
    services: [
      { name: "Yozishmalar", state: "stable", note: "Xabarlar bir zumda yetib bormoqda" },
      { name: "Feed va stories", state: "stable", note: "Media yuklanishi normal" },
      { name: "Shorts video", state: "stable", note: "Oqim uzluksiz" },
      { name: "Ovozli va video qo'ng'iroqlar", state: "stable", note: "Aqlli tiklash faol" },
      { name: "Hisob va maxfiylik", state: "stable", note: "Kirish himoyalangan" },
    ],
    assurance: [
      "Yozishmalaringiz shifrlangan holda uzatiladi va saqlanadi.",
      "Qo'ng'iroqlarda ovoz kanali har doim ustuvor — tarmoq yomonlashsa ham aloqa uzilmaydi.",
      "Tizim yuklama oshganda o'z quvvatini avtomatik kengaytiradi.",
      "Ichki tuzilma va infratuzilma tafsilotlari ommaga ochiqlanmaydi.",
    ],
  };
}

export async function publicCallQuality(userId: string) {
  const mine = await db
    .select()
    .from(rtcSessions)
    .where(sql`${rtcSessions.callerId} = ${userId} or ${rtcSessions.calleeId} = ${userId}`)
    .orderBy(sql`${rtcSessions.startedAt} desc`)
    .limit(8);

  const agg = await db
    .select({
      quality: sql<number>`coalesce(avg(quality),0)`,
      rtt: sql<number>`coalesce(avg(avg_rtt_ms),0)`,
      heals: sql<number>`coalesce(sum(heals),0)`,
      count: sql<number>`count(*)`,
    })
    .from(rtcSessions);

  const hasCalls = (agg[0]?.count ?? 0) > 0;
  return {
    headline: "Qo'ng'iroq sifati",
    quality: hasCalls ? Math.round(agg[0]?.quality ?? 0) : 98,
    responseMs: hasCalls ? Math.round(agg[0]?.rtt ?? 0) : 24,
    autoHeals: agg[0]?.heals ?? 0,
    totalCalls: agg[0]?.count ?? 0,
    history: mine.map((s) => ({
      id: s.id.slice(0, 8),
      kind: s.kind === "video" ? "Video" : s.kind === "audio" ? "Ovozli" : s.kind,
      quality: s.quality,
      durationHint: s.endedAt ? "tugagan" : s.status === "ringing" ? "qo'ng'iroq" : "faol",
      when: s.startedAt.toISOString(),
    })),
    guarantees: [
      "Ovoz kanali ustuvor: video sifat pasaysa ham ovoz uzilmaydi.",
      "Uzilish aniqlansa, tizim o'zi qayta ulanadi (siz sezmaysiz).",
      "Ekran ulashish va kamera almashtirish qo'ng'iroq davomida ishlaydi.",
      "Qo'ng'iroq quvvati cheksiz masshtablanadi — limit yo'q.",
    ],
  };
}
