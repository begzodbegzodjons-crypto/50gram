/**
 * 50gram — Workers kirish nuqtasi: OpenNext serveri + Durable Object sinflari.
 *
 * - Eski DO sinflari (RealtimeRoom, SignalRoom, ...) SAQLANADI: eski Worker'dagi
 *   DO xotirasi (signal xonalari, blok-reestr) buzilmaydi.
 * - YANGI: CallRoom — qo'ng'iroq signallash (hibernatable WebSocket).
 *   /api/rtc/ws upgrade so'rovlari Next pipeline'iga yetib bormasdan oldin
 *   shu yerda ushlanadi (OpenNext ostida WS upgrade ishonchsiz).
 * - YANGI (2026-12-07): RTC FAST PATH — /api/rtc/* qo'ng'iroq hot-path'lari
 *   Next.js'dan chiqarildi. Free plan CPU limiti (10ms) OpenNext wrapper'i
 *   bilan uzilishlarga yetmasdi (Error 1102 "Worker exceeded resources":
 *   6 soatda 1048 ta o'ta olmagan so'rov, empirik). Bu yerda xom Worker
 *   darajasida ~2-4ms CPU bilan ishlaydi. Ishonchsiz bo'lsa — Next fallback.
 */
import nextWorker from "./.open-next/worker.js";
import { connect } from "@tidbcloud/serverless";

export { CallRoom } from "./src/do/CallRoom.ts";
export { MeshCoordinator } from "./src/do/MeshCoordinator.ts";
export { UserHub } from "./src/do/UserHub.ts";

/* ---------------- eski DO sinflari (o'chirilmaydi) ---------------- */

class RoomDO {
  constructor(state) { this.state = state; this.clients = new Map(); }
  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      const all = await this.state.storage.list();
      return Response.json({ ok: true, stored: all.size });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    const room = new URL(request.url).searchParams.get("room") || "default";
    if (!this.clients.has(room)) this.clients.set(room, new Set());
    this.clients.get(room).add(server);
    server.addEventListener("message", (ev) => {
      for (const peer of this.clients.get(room) || []) if (peer !== server) { try { peer.send(ev.data); } catch {} }
    });
    server.addEventListener("close", () => {
      const s = this.clients.get(room); if (s) { s.delete(server); if (!s.size) this.clients.delete(room); }
    });
    return new Response(null, { status: 101, webSocket: client });
  }
}

export class RealtimeRoom extends RoomDO {}

export class SignalRoom extends RoomDO {}

export class SpiderwebSignaling extends RoomDO {}

export class QalqonDO extends RoomDO {}

export class SpiderwebSignalingDO extends RoomDO {}

export class RelayRoom extends RoomDO {}

/* ---------------- signallash chiptasi (ticket) tekshiruvi ---------------- */

/**
 * ticket = "<exp>.<base64url hmac>" — RTC fast path'da chiqariladi.
 * Doimiy vaqtli solishtirish: uzunlik farqi bo'lsa ham xato kechikishi bir xil.
 */
async function verifyTicket(ticket, callId, userId, secret) {
  const [expRaw, sig] = String(ticket || "").split(".");
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${callId}:${userId}:${exp}`));
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (expected.length !== (sig || "").length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

async function signTicket(callId, userId, secret, ttlSeconds = 600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${callId}:${userId}:${exp}`));
  const sig = btoa(String.fromCharCode(...new Uint8Array(mac)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${exp}.${sig}`;
}

/* ================================================================== */
/*  RTC FAST PATH — Next.js'dan chiqarilgan qo'ng'iroq hot-path'lari   */
/*  Free plan CPU limiti (10ms): OpenNext wrapper ~10-17ms olardi.     */
/* ================================================================== */

const G = globalThis;

/* ---- Crockford base32 ULID (crypto.ts newId bilan bir xil format) ---- */
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
function newId() {
  let t = Date.now();
  let time = "";
  for (let i = 0; i < 10; i++) { time = CROCKFORD[t % 32] + time; t = Math.floor(t / 32); }
  const rnd = new Uint8Array(16);
  crypto.getRandomValues(rnd);
  let rand = "";
  for (let i = 0; i < 16; i++) rand += CROCKFORD[rnd[i] % 32];
  return time + rand;
}

/* ---- TiDB client (izolyat darajasida keshlanadi) ---- */
function tidb(env) {
  const url = env.TIDB_DATABASE_URL || "";
  if (!url) return null;
  if (!G.__g50tidbWorker || G.__g50tidbWorker.url !== url) {
    G.__g50tidbWorker = { url, client: connect({ url }) };
  }
  return G.__g50tidbWorker.client;
}

async function sqlRows(env, sql, params = []) {
  const client = tidb(env);
  if (!client) throw new Error("TIDB_DATABASE_URL is not set");
  const res = await client.execute(sql, params, { fullResult: true });
  return res.rows ?? [];
}

async function sqlExec(env, sql, params = []) {
  const client = tidb(env);
  if (!client) throw new Error("TIDB_DATABASE_URL is not set");
  return client.execute(sql, params, { fullResult: true });
}

function cookieValue(req, name) {
  const raw = req.headers.get("cookie") || "";
  const m = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/** Sessiya auth: cookie → ng_sessions JOIN ng_users (1 so'rov). */
async function requireUser(req, env) {
  const token = cookieValue(req, "gram50_session");
  if (!token) return null;
  const rows = await sqlRows(
    env,
    "SELECT u.id, u.username, u.name, u.avatar_url, u.phone_verified, u.owner, s.expires_at " +
    "FROM ng_sessions s INNER JOIN ng_users u ON u.id = s.user_id WHERE s.id = ? LIMIT 1",
    [token],
  );
  const row = rows[0];
  if (!row) return null;
  const exp = row.expires_at ? new Date(row.expires_at).getTime() : 0;
  if (exp < Date.now()) { void sqlExec(env, "DELETE FROM ng_sessions WHERE id = ?", [token]).catch(() => undefined); return null; }
  return {
    id: String(row.id), username: String(row.username), name: String(row.name),
    avatarUrl: row.avatar_url ?? null, owner: Boolean(row.owner),
  };
}

function jsonRes(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

/* ---- ICE: haqiqiy STUN + Cloudflare TURN (60 daq kesh) ---- */
const PUBLIC_STUN = {
  urls: ["stun:stun.cloudflare.com:3478", "stun:stun.cloudflare.com:443", "stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"],
};

async function turnServers(env) {
  const id = env.CF_TURN_KEY_ID, token = env.CF_TURN_KEY_TOKEN;
  if (!id || !token) return null;
  if (G.__g50turn && Date.now() - G.__g50turn.at < 3_600_000) return G.__g50turn.servers;
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 86400 }),
    });
    if (!res.ok) return null;
    const d = await res.json();
    if (!d.iceServers?.length) return null;
    G.__g50turn = { at: Date.now(), servers: d.iceServers };
    return d.iceServers;
  } catch {
    return null;
  }
}

async function iceServersFor(env, relayOnly) {
  const turn = await turnServers(env);
  if (!turn || !turn.length) return { iceServers: [PUBLIC_STUN], hasTurn: false };
  const iceServers = relayOnly
    ? turn.filter((s) => String(s.urls?.[0] ?? "").startsWith("turn"))
    : [PUBLIC_STUN, ...turn];
  return { iceServers: iceServers.length ? iceServers : turn, hasTurn: true };
}

/* ---- policy state-machine (src/lib/rtc.ts bilan bir xil mantiq) ---- */
const LEVEL_ORDER = ["L0", "L1", "L2", "L3", "L4"];
const DWELL_MS = 5000;
const POLICY_LEVELS = { L0: {}, L1: {}, L2: {}, L3: {}, L4: {} };

function targetLevel(m) {
  const rtt = m.rttMs ?? 0, loss = m.lossPct ?? 0, jitter = m.jitterMs ?? 0, fps = m.fps ?? 30;
  const stalled = m.stalledFrames ?? 0, trendLoss = m.trendLoss ?? 0, trendRtt = m.trendRtt ?? 0;
  const iceFailed = m.iceState === "failed" || m.connState === "failed";
  if (iceFailed || (loss > 12 && rtt > 500) || stalled >= 6) return "L4";
  if (loss > 8 || rtt > 350 || jitter > 120 || stalled >= 4 || (trendLoss > 3 && loss > 5)) return "L3";
  if (loss > 4 || rtt > 240 || jitter > 70 || fps < 12 || (trendRtt > 120 && rtt > 180)) return "L2";
  if (loss > 1.5 || rtt > 160 || jitter > 40 || fps < 22) return "L1";
  return "L0";
}

function exitOk(level, m) {
  const rtt = m.rttMs ?? 0, loss = m.lossPct ?? 0, jitter = m.jitterMs ?? 0, fps = m.fps ?? 30;
  const stalled = m.stalledFrames ?? 0;
  const healthy = m.iceState !== "failed" && m.connState !== "failed";
  switch (level) {
    case "L1": return healthy && loss < 1 && rtt < 130 && jitter < 30 && fps >= 24 && stalled === 0;
    case "L2": return healthy && loss < 2.6 && rtt < 190 && jitter < 55 && fps >= 18;
    case "L3": return healthy && loss < 5.5 && rtt < 280 && jitter < 95 && stalled < 3;
    case "L4": return healthy && loss < 9 && rtt < 420 && stalled < 3 && (m.iceState === "connected" || m.connState === "connected");
    default: return true;
  }
}

function adviceFor(level, m, escalated, deescalated) {
  const base = {
    maxVideoKbps: 1400, maxFramerate: 30, scaleResolutionDownBy: 1, degradationPreference: "balanced",
    audioPriority: true, audioOnly: false, iceRestart: false, relaySwitch: false, relayOnly: false,
    simulcastLayers: 3, preferCodec: "VP8;opus",
  };
  const rtt = Math.round(m.rttMs ?? 0), loss = (m.lossPct ?? 0).toFixed(1);
  switch (level) {
    case "L1": return { ...base, level, maxVideoKbps: 980, maxFramerate: 24, simulcastLayers: 2, reason: `RTT ${rtt}ms / loss ${loss}% — yumshoq pasaytirish`, severity: "warn", escalated, deescalated };
    case "L2": return { ...base, level, maxVideoKbps: 630, maxFramerate: 18, scaleResolutionDownBy: 1.5, degradationPreference: "maintain-framerate", preferCodec: "VP8;opus+fec", reason: `loss ${loss}% / jitter ${Math.round(m.jitterMs ?? 0)}ms — video cheklandi, audio FEC yoqildi`, severity: "warn", escalated, deescalated };
    case "L3": return { ...base, level, maxVideoKbps: 280, maxFramerate: 12, scaleResolutionDownBy: 2, degradationPreference: "maintain-framerate", preferCodec: "opus+fec+dtx", reason: `Ovoz ustuvor: loss ${loss}% / RTT ${rtt}ms — video 280kbps, audio bandligi kafolatlangan`, severity: "critical", escalated, deescalated };
    case "L4": return { ...base, level, maxVideoKbps: 0, maxFramerate: 0, scaleResolutionDownBy: 2, audioOnly: true, iceRestart: true, relaySwitch: true, simulcastLayers: 1, preferCodec: "opus+dtx", reason: `ICE ${m.iceState ?? "?"}/${m.connState ?? "?"} · stalled ${m.stalledFrames ?? 0} → faqat ovoz, ICE restart va relay almashtirish`, severity: "critical", escalated, deescalated };
    default: return { ...base, level: "L0", reason: "Kanal barqaror — to'liq sifat", severity: "ok", escalated, deescalated };
  }
}

function policyStep(prev, m, now = Date.now()) {
  const state = prev && prev.level ? prev : { level: "L0", since: now, goodStreak: 0, at: now };
  const target = targetLevel(m);
  const curIdx = LEVEL_ORDER.indexOf(state.level);
  const tgtIdx = LEVEL_ORDER.indexOf(target);
  let next = state.level, escalated = false, deescalated = false, goodStreak = state.goodStreak ?? 0;
  if (tgtIdx > curIdx) {
    next = target; escalated = true; goodStreak = 0;
  } else if (tgtIdx < curIdx) {
    const canExit = exitOk(state.level, m);
    goodStreak = canExit ? goodStreak + 1 : 0;
    const dwellPassed = now - (state.since ?? now) >= DWELL_MS;
    if (canExit && goodStreak >= 3 && dwellPassed) { next = LEVEL_ORDER[Math.max(0, curIdx - 1)]; deescalated = true; goodStreak = 0; }
  } else {
    goodStreak = exitOk(state.level, m) ? goodStreak + 1 : 0;
  }
  const nextState = { level: next, since: next !== state.level ? now : state.since, goodStreak, at: now };
  return { state: nextState, advice: adviceFor(next, m, escalated, deescalated) };
}

function qualityScore(m) {
  const rtt = Math.max(0, 100 - (m.rttMs ?? 0) / 5);
  const loss = Math.max(0, 100 - (m.lossPct ?? 0) * 11);
  const jitter = Math.max(0, 100 - (m.jitterMs ?? 0) * 1.1);
  const fps = Math.min(100, ((m.fps ?? 30) / 30) * 100);
  const freeze = Math.max(0, 100 - (m.freezes ?? 0) * 12);
  return Math.round(rtt * 0.26 + loss * 0.28 + jitter * 0.16 + fps * 0.18 + freeze * 0.12);
}

/* ---- push navbat orqali (waitUntil CPU'ni requestga yozmaydi) ---- */
function pushLater(env, ctx, userId, payload, opts) {
  try {
    const p = env.JOBS?.send({ kind: "rtc.push", payload: { userId, push: payload, opts } });
    if (p && ctx) ctx.waitUntil(p.catch(() => undefined));
  } catch { /* navbat bo'lmasa — jim */ }
}

/* ---- blok tekshiruvi ---- */
async function isBlockedBetween(env, a, b) {
  if (!a || !b || a === b) return false;
  const rows = await sqlRows(
    env,
    "SELECT id FROM ng_blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?) LIMIT 1",
    [a, b, b, a],
  );
  return rows.length > 0;
}

function publicUserMin(u) {
  return {
    id: String(u.id), username: String(u.username), name: String(u.name),
    avatarUrl: u.avatar_url ?? null, coverUrl: u.cover_url ?? null,
  };
}

async function readBody(req) {
  try { return await req.json(); } catch { return {}; }
}

/* ---------------- /api/rtc/session (POST) ---------------- */
async function handleSession(req, env, ctx) {
  const me = await requireUser(req, env);
  if (!me) return jsonRes({ error: "unauthorized" }, 401);
  const b = await readBody(req);
  const act = String(b.act ?? "");
  const secret = env.RTC_TICKET_SECRET || env.TURN_STATIC_AUTH_SECRET || "";

  /* ---- start ---- */
  if (act === "start") {
    const peerId = String(b.peerId ?? "");
    const kind = String(b.kind ?? "video");
    let peerRow = null;
    if (peerId && peerId !== me.id) {
      const [blocked, peer] = await Promise.all([
        isBlockedBetween(env, me.id, peerId),
        sqlRows(env, "SELECT id, username, name, avatar_url, cover_url FROM ng_users WHERE id = ? LIMIT 1", [peerId]),
      ]);
      if (blocked) return jsonRes({ error: "Bu foydalanuvchi bilan qo'ng'iroq bloklangan" }, 403);
      peerRow = peer[0] ?? null;
    }
    const callId = newId();
    const token = newId() + newId().slice(0, 12);
    await sqlExec(
      env,
      "INSERT INTO rtc_sessions (id, chat_id, kind, caller_id, callee_id, status, relay_id, ice_state, conn_state, bytes_sent, bytes_recv, avg_rtt_ms, avg_loss_pct, avg_jitter_ms, peak_kbps, avg_fps, heals, restarts, reconnects, freezes, policy_level, relay_history, resync_token, quality, started_at) " +
      "VALUES (?, NULL, ?, ?, ?, 'ringing', NULL, 'new', 'new', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 'L0', ?, ?, 100, NOW(3))",
      [callId, peerId && peerId !== me.id ? kind : "loopback", me.id, peerRow?.id ?? me.id, JSON.stringify([]), token],
    );
    await sqlExec(
      env,
      "INSERT INTO rtc_signals (call_id, user_id, to_user_id, kind, payload, created_at) VALUES (?, ?, ?, 'ring', ?, NOW(3))",
      [callId, me.id, peerRow?.id ?? me.id, JSON.stringify({ callerName: me.name, kind })],
    );
    if (peerRow?.id && peerRow.id !== me.id) {
      pushLater(env, ctx, peerRow.id, {
        type: "call", callId, callKind: kind, callerName: me.name, callerUsername: me.username,
        callerAvatar: me.avatarUrl ?? undefined, ts: Date.now(),
      }, { urgency: "very-high", ttlSec: 65 });
    }
    const { iceServers, hasTurn } = await iceServersFor(env, false);
    const ticket = secret ? await signTicket(callId, me.id, secret) : undefined;
    return jsonRes({
      callId, status: "ringing", resyncToken: token, relay: null, iceServers, hasTurn,
      credential: null, admission: { state: "open" }, policy: POLICY_LEVELS, ticket,
    });
  }

  const callId = String(b.callId ?? "");
  if (!callId) return jsonRes({ error: "callId kerak" }, 400);
  const sessRows = await sqlRows(
    env,
    "SELECT id, chat_id, kind, caller_id, callee_id, status, resync_token, policy_level, last_advice, relay_id, avg_rtt_ms, avg_loss_pct, avg_jitter_ms, peak_kbps, avg_fps, freezes, bytes_sent, bytes_recv, relay_history FROM rtc_sessions WHERE id = ? LIMIT 1",
    [callId],
  );
  const session = sessRows[0];
  if (!session) return jsonRes({ error: "Qo'ng'iroq topilmadi" }, 404);
  if (session.caller_id !== me.id && session.callee_id !== me.id && !me.owner) return jsonRes({ error: "forbidden" }, 403);

  /* ---- accept ---- */
  if (act === "accept") {
    if (session.status !== "ringing") {
      return jsonRes({ error: "Qo'ng'iroq allaqachon tugagan (bekor qilingan yoki javobsiz)", callStatus: session.status }, 409);
    }
    await Promise.all([
      sqlExec(env, "UPDATE rtc_sessions SET status = 'active', answered_at = NOW(3) WHERE id = ?", [callId]),
      sqlExec(env, "INSERT INTO rtc_signals (call_id, user_id, to_user_id, kind, payload, created_at) VALUES (?, ?, ?, 'accept', '{}', NOW(3))", [callId, me.id, session.caller_id]),
    ]);
    const { iceServers, hasTurn } = await iceServersFor(env, false);
    const ticket = secret ? await signTicket(callId, me.id, secret) : undefined;
    return jsonRes({ callId, status: "active", relay: null, iceServers, hasTurn, credential: null, resyncToken: session.resync_token, ticket });
  }

  /* ---- reject ---- */
  if (act === "reject") {
    if (session.status !== "ringing") return jsonRes({ callId, status: session.status });
    await sqlExec(env, "UPDATE rtc_sessions SET status = 'missed', ended_at = NOW(3), ended_reason = 'rad etildi' WHERE id = ?", [callId]);
    await sqlExec(env, "INSERT INTO rtc_signals (call_id, user_id, to_user_id, kind, payload, created_at) VALUES (?, ?, ?, 'reject', '{}', NOW(3))", [callId, me.id, session.caller_id]);
    return jsonRes({ callId, status: "missed" });
  }

  /* ---- reconnect ---- */
  if (act === "reconnect") {
    const other = session.caller_id === me.id ? session.callee_id : session.caller_id;
    await sqlExec(env, "UPDATE rtc_sessions SET reconnects = reconnects + 1, status = 'active', ice_state = 'new', conn_state = 'new' WHERE id = ?", [callId]);
    await sqlExec(env, "INSERT INTO rtc_signals (call_id, user_id, to_user_id, kind, payload, created_at) VALUES (?, ?, ?, 'restart', ?, NOW(3))", [callId, me.id, other, JSON.stringify({ reason: "reconnect" })]);
    const { iceServers, hasTurn } = await iceServersFor(env, true);
    const ticket = secret ? await signTicket(callId, me.id, secret) : undefined;
    return jsonRes({ callId, status: "active", relayOnly: true, hasTurn, relay: null, iceServers, credential: null, ticket });
  }

  /* ---- end ---- */
  if (act === "end") {
    if (session.status === "ended" || session.status === "missed") return jsonRes({ callId, status: session.status });
    const m = b.metrics ?? {};
    const q = qualityScore(m);
    await sqlExec(
      env,
      "UPDATE rtc_sessions SET status = 'ended', ended_at = NOW(3), ended_reason = ?, quality = ?, avg_rtt_ms = ?, avg_loss_pct = ?, avg_jitter_ms = ?, peak_kbps = GREATEST(peak_kbps, ?), avg_fps = ?, freezes = GREATEST(freezes, ?), bytes_sent = bytes_sent + ?, bytes_recv = bytes_recv + ? WHERE id = ?",
      [String(b.reason ?? "tugatildi").slice(0, 110), q, Math.round(m.rttMs ?? session.avg_rtt_ms ?? 0), Math.round((m.lossPct ?? session.avg_loss_pct ?? 0) * 10) / 10, Math.round((m.jitterMs ?? session.avg_jitter_ms ?? 0) * 10) / 10, Math.round(m.kbps ?? 0), Math.round((m.fps ?? session.avg_fps ?? 0) * 10) / 10, Math.round(m.freezes ?? 0), Math.round(Number(b.bytesSent ?? 0)), Math.round(Number(b.bytesRecv ?? 0)), callId],
    );
    const other = session.caller_id === me.id ? session.callee_id : session.caller_id;
    if (other) {
      await sqlExec(env, "INSERT INTO rtc_signals (call_id, user_id, to_user_id, kind, payload, created_at) VALUES (?, ?, ?, 'hangup', ?, NOW(3))", [callId, me.id, other, JSON.stringify({ reason: String(b.reason ?? "tugatildi") })]);
      if (other !== me.id && session.status === "ringing") {
        pushLater(env, ctx, other, { type: "call-cancelled", callId, ts: Date.now() }, { urgency: "high", ttlSec: 30 });
      }
    }
    return jsonRes({ callId, status: "ended" });
  }

  /* ---- ticket (uzoq qo'ng'iroqlar uchun yangilash) ---- */
  if (act === "ticket") {
    if (session.status !== "active" && session.status !== "ringing") return jsonRes({ error: "Qo'ng'iroq faol emas" }, 409);
    const ticket = secret ? await signTicket(callId, me.id, secret) : undefined;
    return jsonRes({ callId, ticket });
  }

  return jsonRes({ error: "noma'lum act" }, 400);
}

/* ---------------- /api/rtc/signal (POST + GET) ---------------- */
async function handleSignal(req, env) {
  const me = await requireUser(req, env);
  if (!me) return jsonRes({ error: "unauthorized" }, 401);

  if (req.method === "POST") {
    const b = await readBody(req);
    const callId = String(b.callId ?? "");
    if (!callId) return jsonRes({ error: "callId kerak" }, 400);
    const row = await sqlExec(
      env,
      "INSERT INTO rtc_signals (call_id, user_id, to_user_id, kind, payload, created_at) VALUES (?, ?, ?, ?, ?, NOW(3))",
      [callId, me.id, b.to ?? null, String(b.kind ?? "msg").slice(0, 18), JSON.stringify(b.payload ?? {})],
    );
    return jsonRes({ ok: true, id: row.lastInsertId ?? null });
  }

  const url = new URL(req.url);
  const callId = url.searchParams.get("callId") ?? "";
  const since = Number(url.searchParams.get("since") ?? 0);
  if (!callId) return jsonRes({ signals: [] });
  const rows = await sqlRows(
    env,
    "SELECT id, call_id, user_id, to_user_id, kind, payload, created_at FROM rtc_signals WHERE call_id = ? AND id > ? ORDER BY id ASC LIMIT 120",
    [callId, since],
  );
  const signals = rows
    .filter((r) => r.to_user_id === me.id || r.to_user_id === null)
    .map((r) => ({
      id: Number(r.id), callId: String(r.call_id), from: r.user_id ? String(r.user_id) : null,
      kind: String(r.kind), payload: r.payload ?? {}, at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));
  return jsonRes({ signals });
}

/* ---------------- /api/rtc/incoming (GET) ---------------- */
async function handleIncoming(req, env) {
  const me = await requireUser(req, env);
  if (!me) return jsonRes({ error: "unauthorized" }, 401);
  const url = new URL(req.url);

  if (url.searchParams.get("sweep") === "1") {
    await sqlExec(env, "UPDATE rtc_sessions SET status = 'missed', ended_at = NOW(3), ended_reason = 'javobsiz qoldi' WHERE status = 'ringing' AND started_at < NOW(3) - INTERVAL 60 SECOND").catch(() => undefined);
  }

  const rows = await sqlRows(
    env,
    "SELECT s.id, s.kind, s.chat_id, s.started_at, u.id AS caller_id, u.username AS caller_username, u.name AS caller_name, u.avatar_url AS caller_avatar " +
    "FROM rtc_sessions s INNER JOIN ng_users u ON u.id = s.caller_id " +
    "WHERE s.callee_id = ? AND s.status = 'ringing' AND s.started_at > NOW(3) - INTERVAL 60 SECOND ORDER BY s.started_at DESC LIMIT 3",
    [me.id],
  );
  const active = await sqlRows(
    env,
    "SELECT id, kind, caller_id, callee_id, status, started_at FROM rtc_sessions WHERE (caller_id = ? OR callee_id = ?) AND status IN ('ringing','active') ORDER BY started_at DESC LIMIT 3",
    [me.id, me.id],
  );
  const peerIds = active.map((a) => (a.caller_id === me.id ? a.callee_id : a.caller_id)).filter(Boolean);
  let peers = [];
  if (peerIds.length) {
    const ph = peerIds.map(() => "?").join(",");
    peers = await sqlRows(env, `SELECT id, username, name, avatar_url FROM ng_users WHERE id IN (${ph})`, peerIds);
  }
  const incoming = rows.map((r) => ({
    callId: String(r.id), kind: String(r.kind), chatId: r.chat_id ? String(r.chat_id) : null,
    caller: { id: String(r.caller_id), username: String(r.caller_username), name: String(r.caller_name), avatarUrl: r.caller_avatar ?? null },
    startedAt: r.started_at ? new Date(r.started_at).toISOString() : new Date().toISOString(),
  }));
  const resumable = active
    .filter((a) => a.status === "active")
    .map((a) => {
      const pid = a.caller_id === me.id ? a.callee_id : a.caller_id;
      const p = peers.find((x) => String(x.id) === String(pid));
      return { callId: String(a.id), kind: String(a.kind), peer: p ? publicUserMin(p) : null };
    });
  return jsonRes({ incoming, resumable });
}

/* ---------------- /api/rtc/credentials (GET) ---------------- */
async function handleCredentials(req, env) {
  const me = await requireUser(req, env);
  if (!me) return jsonRes({ error: "unauthorized" }, 401);
  const url = new URL(req.url);
  const relayOnly = url.searchParams.get("relayOnly") === "1";
  const { iceServers, hasTurn } = await iceServersFor(env, relayOnly);
  return jsonRes({
    engine: "MediaGrid/2.5", iceServers, hasTurn, credential: null, relay: null, relayOnly,
    admission: { state: "open" }, policy: { audioFirst: true, autoHeal: true, levels: LEVEL_ORDER },
  });
}

/* ---------------- /api/rtc/stats (POST) ---------------- */
async function handleStats(req, env) {
  const me = await requireUser(req, env);
  if (!me) return jsonRes({ error: "unauthorized" }, 401);
  const b = await readBody(req);
  const callId = String(b.callId ?? "");
  if (!callId) return jsonRes({ error: "callId kerak" }, 400);
  const rows = await sqlRows(env, "SELECT id, policy_level, last_advice FROM rtc_sessions WHERE id = ? LIMIT 1", [callId]);
  const session = rows[0];
  if (!session) return jsonRes({ ok: false }, 404);
  const m = b.metrics ?? {};
  const prev = session.last_advice && typeof session.last_advice === "object" ? (session.last_advice.state ?? null) : null;
  const { state, advice } = policyStep(prev, m);
  const q = qualityScore(m);
  await sqlExec(
    env,
    "UPDATE rtc_sessions SET ice_state = ?, conn_state = ?, candidate_type = ?, policy_level = ?, last_advice = ?, avg_rtt_ms = ROUND(avg_rtt_ms * 0.7 + ? * 0.3), avg_loss_pct = ROUND((avg_loss_pct * 0.7 + ? * 0.3) * 10) / 10, avg_jitter_ms = ROUND((avg_jitter_ms * 0.7 + ? * 0.3) * 10) / 10, peak_kbps = GREATEST(peak_kbps, ?), avg_fps = ROUND((avg_fps * 0.7 + ? * 0.3) * 10) / 10, freezes = GREATEST(freezes, ?), quality = ?, bytes_sent = bytes_sent + ?, bytes_recv = bytes_recv + ?, heals = heals + ?, restarts = restarts + ? WHERE id = ?",
    [String(m.iceState ?? "new").slice(0, 15), String(m.connState ?? "new").slice(0, 15), String(m.candidateType ?? "host").slice(0, 15), state.level, JSON.stringify({ state, advice }), Math.round(m.rttMs ?? 0), Math.round(m.lossPct ?? 0), Math.round(m.jitterMs ?? 0), Math.round(m.kbps ?? 0), Math.round(m.fps ?? 0), Math.round(m.freezes ?? 0), q, Math.round(Number(b.bytesSent ?? 0)), Math.round(Number(b.bytesRecv ?? 0)), (advice.escalated ? 1 : 0) + (b.healed ? 1 : 0), b.restarted ? 1 : 0, callId],
  );
  return jsonRes({ ok: true, advice, quality: q, level: state.level, state, relaySwitch: null, engine: "MediaGrid/2.5" });
}

/* ---------------- /api/rtc/telemetry (POST) ---------------- */
async function handleTelemetry(req, env) {
  const b = await readBody(req);
  const relayId = String(b.relayId ?? "");
  if (!relayId) return jsonRes({ ok: false }, 400);
  const rtt = b.rttMs != null ? Number(b.rttMs) : null;
  const loss = b.lossPct != null ? Number(b.lossPct) : null;
  const failed = b.failed === true;
  await sqlExec(
    env,
    "UPDATE turn_nodes SET ewma_rtt_ms = CASE WHEN ewma_rtt_ms IS NULL OR ? IS NULL THEN ewma_rtt_ms ELSE ROUND(ewma_rtt_ms * 0.8 + ? * 0.2) END, ewma_loss_pct = CASE WHEN ewma_loss_pct IS NULL OR ? IS NULL THEN ewma_loss_pct ELSE ROUND((ewma_loss_pct * 0.8 + ? * 0.2) * 100) / 100 END, failures = failures + ?, last_ping = NOW(3) WHERE id = ?",
    [rtt, rtt, loss, loss, failed ? 1 : 0, relayId],
  ).catch(() => undefined);
  return jsonRes({ ok: true });
}

/* ---------------- /api/badges (GET) — yengil badge polleri ----------------
 * AppShell har 25s'da /api/chats (to'liq ro'yxat + suggestions + follows —
 * OpenNext'da ~10ms+ CPU) va /api/users?scope=notifications'ni birga chaqirardi.
 * Faqat son kerak — bitta xom SQL so'rovi bilan ~2ms CPU. 503'lar kamayadi. */
async function handleBadges(req, env) {
  const me = await requireUser(req, env);
  if (!me) return jsonRes({ error: "unauthorized" }, 401);
  const [unreadTotal, unreadNotifs] = await Promise.all([
    sqlRows(
      env,
      "SELECT COUNT(*) AS c FROM ng_messages m " +
      "JOIN ng_chat_members cm ON cm.chat_id = m.chat_id AND cm.user_id = ? " +
      "WHERE m.sender_id <> ? AND m.created_at > COALESCE(cm.last_read_at, cm.joined_at)",
      [me.id, me.id],
    ),
    sqlRows(env, "SELECT COUNT(*) AS c FROM ng_notifications WHERE user_id = ? AND `read` = 0", [me.id]),
  ]);
  return jsonRes({ unreadTotal: Number(unreadTotal[0]?.c ?? 0), unread: Number(unreadNotifs[0]?.c ?? 0) });
}

/* ---------------- app darajasidagi real-time WS (TASK 3) ---------------- */
const USERHUB_SCOPE = "userhub";

// GET /api/ws/ticket — sessiyaga asoslangan qisqa umrli WS chipta (10 daqiqa).
async function handleWsTicket(request, env) {
  const me = await requireUser(request, env);
  if (!me) return jsonRes({ error: "unauthorized" }, 401);
  const secret = env.RTC_TICKET_SECRET || env.TURN_STATIC_AUTH_SECRET || "";
  if (!secret) return jsonRes({ error: "server not configured" }, 500);
  const ticket = await signTicket(USERHUB_SCOPE, me.id, secret, 600);
  return jsonRes({ ticket, u: me.id, scope: USERHUB_SCOPE, expiresIn: 600 });
}

/* ---------------- fast path yo'naltiruvchi ---------------- */
const RTC_FAST = /^\/api\/rtc\/(session|signal|incoming|credentials|stats|telemetry)$|^\/api\/badges$/;
const WS_TICKET_PATH = "/api/ws/ticket";

async function rtcFastPath(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  const m = RTC_FAST.exec(path);
  if (!m) return null;
  const method = request.method;
  const which = m[1];
  try {
    if (which === "session" && method === "POST") return await handleSession(request, env, ctx);
    if (which === "signal" && (method === "POST" || method === "GET")) return await handleSignal(request, env);
    if (which === "incoming" && method === "GET") return await handleIncoming(request, env);
    if (which === "credentials" && method === "GET") return await handleCredentials(request, env);
    if (which === "stats" && method === "POST") return await handleStats(request, env);
    if (which === "telemetry" && method === "POST") return await handleTelemetry(request, env);
    if (url.pathname === "/api/badges" && method === "GET") return await handleBadges(request, env);
    if (url.pathname === WS_TICKET_PATH && method === "GET") return await handleWsTicket(request, env);
    return null;
  } catch (e) {
    // Fast path xatosi — Next route fallback (javob yo'qolmaydi)
    console.error(JSON.stringify({ level: "warn", kind: "rtc_fastpath_fallback", path, error: String(e?.message ?? e).slice(0, 160) }));
    return null;
  }
}

/* ---------------- default export: WS yo'naltirish + RTC fast path + OpenNext ---------------- */

const handler = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // App darajasidagi real-time WS (TASK 3): /api/ws?u=<userId>&t=<ticket>
    // → UserHub DO (per-user hibernatable oqim). Chipta — /api/ws/ticket'dan.
    if (url.pathname === "/api/ws") {
      const userId = url.searchParams.get("u");
      const ticket = url.searchParams.get("t");
      if (!userId || !ticket) return new Response("bad request", { status: 400 });
      const secret = env.RTC_TICKET_SECRET || env.TURN_STATIC_AUTH_SECRET;
      if (!secret) return new Response("server not configured", { status: 500 });
      if (!(await verifyTicket(ticket, USERHUB_SCOPE, userId, secret))) {
        return new Response("unauthorized", { status: 401 });
      }
      const id = env.USER_HUB.idFromName(userId);
      return withTimeout(
        retry(() => env.USER_HUB.get(id).fetch(request), { attempts: 2, baseMs: 80, label: "userhub-upgrade" }),
        5000,
        "userhub-upgrade",
      );
    }

    if (url.pathname === "/api/rtc/ws") {
      const callId = url.searchParams.get("callId");
      const userId = url.searchParams.get("u");
      const ticket = url.searchParams.get("t");
      if (!callId || !userId || !ticket) return new Response("bad request", { status: 400 });

      const secret = env.RTC_TICKET_SECRET || env.TURN_STATIC_AUTH_SECRET;
      if (!secret) return new Response("server not configured", { status: 500 });
      if (!(await verifyTicket(ticket, callId, userId, secret))) {
        return new Response("unauthorized", { status: 401 });
      }

      const id = env.CALL_ROOMS.idFromName(callId);
      // DO fanout — osilib qolmasin (TASK 2): 5s timeout, qisqa retry
      return withTimeout(
        retry(() => env.CALL_ROOMS.get(id).fetch(request), { attempts: 2, baseMs: 80, label: "do-fanout" }),
        5000,
        "do-fanout",
      );
    }

    // RTC fast path (CPU-critical) — ishlamasa Next fallback.
    // request.clone(): fast path body'ni o'qib yuborsa ham original Next'ga
    // butun yetib boradi ("Body has already been used" 1101 xatosi yo'q).
    if (env.TIDB_DATABASE_URL) {
      let fast = null;
      try {
        fast = await rtcFastPath(request.clone(), env, ctx);
      } catch (e) {
        console.error(JSON.stringify({ level: "warn", kind: "rtc_fastpath_clone_fail", error: String(e?.message ?? e).slice(0, 120) }));
      }
      if (fast) return fast;
    }

    return nextWorker.fetch(request, env, ctx);
  },

  // Scheduled (TASK 8): cron ledger navbatini muhrlash uchun — public health
  // endi flush QILMAYDI. Cron: har 5 daqiqada bir marta ledger.flush job'i
  // Next /api/internal/jobs'ga yuboriladi (queue consumer bilan bir xil yo'l).
  async scheduled(event, env, ctx) {
    const secret = env.INTERNAL_JOB_SECRET || env.RTC_TICKET_SECRET || "";
    ctx.waitUntil(
      (async () => {
        try {
          const res = await withTimeout(
            nextWorker.fetch(
              new Request("https://internal/api/internal/jobs", {
                method: "POST",
                headers: { "content-type": "application/json", "x-internal-secret": secret },
                body: JSON.stringify({ kind: "ledger.flush" }),
              }),
              env,
              ctx,
            ),
            15000,
            "cron.ledger.flush",
          );
          console.log(JSON.stringify({ level: "info", kind: "cron_ledger_flush", status: res.status }));
        } catch (e) {
          console.error(JSON.stringify({ level: "warn", kind: "cron_ledger_flush_fail", error: String(e).slice(0, 120) }));
        }
      })(),
    );
  },

  // Queue consumer (TASK 8): job'larni Next serverning /api/internal/jobs
  // route'iga forward qiladi (lib'ga to'liq kirish). Xato bo'lsa msg.retry().
  async queue(batch, env, ctx) {
    const secret = env.INTERNAL_JOB_SECRET || env.RTC_TICKET_SECRET || "";
    for (const msg of batch.messages) {
      try {
        const res = await withTimeout(
          nextWorker.fetch(
            new Request("https://internal/api/internal/jobs", {
              method: "POST",
              headers: { "content-type": "application/json", "x-internal-secret": secret },
              body: JSON.stringify(msg.body),
            }),
            env,
            ctx,
          ),
          15000,
          "job-handle",
        );
        if (res.ok) {
          msg.ack();
        } else {
          console.error(JSON.stringify({ level: "error", kind: "job_failed", job: msg.body, status: res.status }));
          msg.retry();
        }
      } catch (e) {
        console.error(JSON.stringify({ level: "error", kind: "job_failed", job: msg.body, error: String(e).slice(0, 120) }));
        msg.retry();
      }
    }
  },
};


/* --- timeout/retry yordamchilari (TASK 2, modul doirasida) --- */
function withTimeout(promise, ms, label = "operation") {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label + " timed out after " + ms + "ms")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
async function retry(fn, opts = {}) {
  const attempts = opts.attempts ?? 2;
  const baseMs = opts.baseMs ?? 100;
  let last;
  for (let i = 0; i < attempts; i++) {
    try { return await fn(); } catch (e) { last = e; if (i === attempts - 1) break; await new Promise((r) => setTimeout(r, baseMs * 2 ** i)); }
  }
  throw last;
}

export default handler;
