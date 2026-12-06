/**
 * 50gram — Workers kirish nuqtasi: OpenNext serveri + Durable Object sinflari.
 *
 * - Eski DO sinflari (RealtimeRoom, SignalRoom, ...) SAQLANADI: eski Worker'dagi
 *   DO xotirasi (signal xonalari, blok-reestr) buzilmaydi.
 * - YANGI: CallRoom — qo'ng'iroq signallash (hibernatable WebSocket).
 *   /api/rtc/ws upgrade so'rovlari Next pipeline'iga yetib bormasdan oldin
 *   shu yerda ushlanadi (OpenNext ostida WS upgrade ishonchsiz).
 */
import nextWorker from "./.open-next/worker.js";

export { CallRoom } from "./src/do/CallRoom.ts";
export { MeshCoordinator } from "./src/do/MeshCoordinator.ts";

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
 * ticket = "<exp>.<base64url hmac>" — /api/rtc/session'ta server tomondan chiqariladi.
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

/* ---------------- default export: WS yo'nalishi + OpenNext ---------------- */

const handler = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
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
    return nextWorker.fetch(request, env, ctx);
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
