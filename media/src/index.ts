/**
 * 50gram · Media relay — qo'ng'iroq/jonli efir uchun zaxira ovoz-video oqimi.
 *
 * MAQSAD: ba'zi tarmoqlar (mobil operatorlar CGNAT) brauzerlar o'rtasida
 * to'g'ridan-to'g'ri (P2P) ulanishga yo'l qo'ymaydi. Bunday hollarda qo'ng'iroq
 * "jiringlaydi" lekin ovoz/videyo o'tmaydi. Bu xizmat ikkala qurilmani WSS
 * (HTTPS kabi 443-port, TLS) orqali bog'laydi — CGNAT ham, korporativ
 * firewall ham WSS'ni doim o'tkazadi.
 *
 * Mantiq (Telegram zaxira relley kabi):
 *   • Har qo'ng'iroq uchun BITTA MediaRelayDO (id = callId).
 *   • Ishtirokchilar WebSocket ochadi, MediaRecorder bo'laklari (webm/mp4)
 *     shu yerdan qarshi tomonga uzatiladi (passthrough — CPU ~0).
 *   • Xavfsizlik: token (HMAC, AUTH_SECRET) faqat qo'ng'iroq a'zolariga beriladi.
 *   • WebSocket Hibernation: xabar kelmaganda DO uxladi — duration sarflanmaydi.
 *
 * MUHIM (ishonchlilik): hozirgi runtime'da `serializeAttachment()` getter
 * ishlamaydi (faqat setter) — shuning uchun ishtirokchi holati ODDIY xotira
 * Map'da saqlanadi. Qo'ng'iroq davomida xabarlar uzluksiz kelgani uchun DO
 * uyg'un turadi; agar baribir evikt bo'lsa — binary o'tkazish BARIBIR ishlaydi
 * (identitysiz "boshqalarga yuborish"), faqat join/leave uid'siz bo'ladi.
 */

export interface MediaEnv {
  RELAY: DurableObjectNamespace;
  AUTH_SECRET: string;
}

/** Token: `${room}.${uid}.${exp}.${sig}` — sig = hex(HMAC-SHA256(AUTH_SECRET, `${room}.${uid}.${exp}`)). */
function hmacHex(secret: string, payload: string): Promise<string> {
  const enc = new TextEncoder();
  return crypto.subtle
    .importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    .then((key) => crypto.subtle.sign("HMAC", key, enc.encode(payload)))
    .then((sig) => [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join(""));
}

export async function verifyToken(secret: string, room: string, token: string): Promise<number | null> {
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [tRoom, tUid, tExp, sig] = parts;
  if (tRoom !== room) return null;
  const uid = Number(tUid);
  const exp = Number(tExp);
  if (!Number.isInteger(uid) || !Number.isInteger(exp) || exp < Date.now() / 1000) return null;
  const expected = await hmacHex(secret, `${tRoom}.${tUid}.${tExp}`);
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < sig.length; i += 1) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) return null;
  return uid;
}

/** JSON xato javobi. */
function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ ok: false, xato: message }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export default {
  async fetch(request: Request, env: MediaEnv): Promise<Response> {
    const url = new URL(request.url);

    // Salomatlik tekshiruvi (deploy gate uchun)
    if (url.pathname === "/healthz") {
      return new Response(JSON.stringify({ ok: true, t: new Date().toISOString() }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    if (url.pathname !== "/ws") return jsonError("Noma'lum yo'l", 404);
    if (request.method !== "GET") return jsonError("GET kerak", 405);

    const room = (url.searchParams.get("room") ?? "").trim();
    const token = (url.searchParams.get("t") ?? "").trim();
    if (!/^\d{1,12}$/.test(room)) return jsonError("Xona noto'g'ri", 400);
    if (!token || token.length > 512) return jsonError("Token noto'g'ri", 401);

    // DIAGNOSTIKA: stats=1 — upgrade talab qilmaydi, DO'ga to'g'ridan-to'g'ri
    if (url.searchParams.get("stats") === "1") {
      const id = env.RELAY.idFromName(`room:${room}`);
      return env.RELAY.get(id).fetch(request);
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return jsonError("WebSocket kerak", 426);
    }

    const uid = await verifyToken(env.AUTH_SECRET, room, token);
    if (uid === null) return jsonError("Token yaroqsiz yoki muddati tugagan", 401);

    // Har qo'ng'iroq uchun BITTA DO — juftlik bir xil obyektda bog'lanadi.
    // MUHIM: so'rov HECH QANDAY o'zgartirishsiz yuboriladi — `new Request(url, request)`
    // WebSocket upgrade ichki belgisini YO'QOTADI (101 javob bo'ladi, lekin oqim ulanmaydi).
    // DO ichida tokenni qayta tekshirib uid oladi (env.AUTH_SECRET ikkala tomonda bir xil).
    const id = env.RELAY.idFromName(`room:${room}`);
    const stub = env.RELAY.get(id);
    return stub.fetch(request);
  },
};

/** Har bir ulanuvchi haqida holat (xotira — qo'ng'iroq davomi uchun yetarli). */
interface MemberInfo {
  uid: number;
  fmt: string | null;
  kind: string | null;
}

const MAX_CHUNK_BYTES = 256_000;
const MAX_MSGS_PER_5S = 60;
const MAX_MEMBERS = 24;

export class MediaRelayDO implements DurableObject {
  constructor(private state: DurableObjectState, private env: MediaEnv) {}

  /** Ulanuvchi holati — xotira Map (evikt bo'lsa yo'qoladi, lekin oqim davom etadi). */
  private members = new Map<WebSocket, MemberInfo>();
  /** Rate-limit holati: socket → oxirgi 5s xabar vaqtlari. */
  private rate = new Map<WebSocket, number[]>();

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // DIAGNOSTIKA (token bilan himoyalangan): xona holati
    if (url.searchParams.get("stats") === "1") {
      try {
        const sroom = (url.searchParams.get("room") ?? "").trim();
        const stoken = (url.searchParams.get("t") ?? "").trim();
        const uid = stoken ? await verifyToken(this.env.AUTH_SECRET, sroom, stoken) : null;
        if (uid === null) return jsonError("Token yaroqsiz", 401);
        const sockets = this.state.getWebSockets();
        const list = sockets.map((ws) => {
          const info = this.members.get(ws);
          return { uid: info?.uid ?? null, fmt: info?.fmt ?? null, tracked: !!info };
        });
        return new Response(JSON.stringify({ ok: true, sockets: sockets.length, tracked: this.members.size, members: list }), {
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      } catch (error) {
        return new Response(JSON.stringify({ ok: false, xato: "stats-xato", detail: String((error as Error)?.message ?? error) }), {
          status: 500,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }
    }

    const room = (url.searchParams.get("room") ?? "").trim();
    const token = (url.searchParams.get("t") ?? "").trim();
    const uidHeader = token ? await verifyToken(this.env.AUTH_SECRET, room, token) : null;

    // O'Z-O'ZINI TOZALASH: xotirada kuzatilmagan (eski/qoldiq) soketlar bor bo'lsa —
    // ularni yopib joy ochamiz. Deploy/eviktdan keyin Map bo'shashi mumkin — bu holatda
    // eski soketlar baribir o'lik; yopish xavfsiz.
    const current = this.state.getWebSockets();
    if (current.length >= MAX_MEMBERS) {
      for (const stale of current) {
        if (!this.members.has(stale)) {
          try {
            stale.close();
          } catch {
            /* allaqachon yopilgan */
          }
        }
      }
    }

    if (uidHeader === null || this.state.getWebSockets().length >= MAX_MEMBERS) {
      return jsonError("Xona to'la yoki token yaroqsiz", 429);
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    // HIBERNATION: accept() EMAS, acceptWebSocket() — aks holda 500 (double accept)
    this.state.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("50gram-ping", JSON.stringify({ type: "pong" })),
    );
    this.state.acceptWebSocket(server);

    this.members.set(server, { uid: uidHeader, fmt: null, kind: null });
    this.rate.set(server, []);

    // Mavjud ishtirokchilarni yangi kelayotganga tanishtirish + yangisini boshqalarga e'lon qilish
    const others = this.state.getWebSockets().filter((ws) => ws !== server);
    for (const peer of others) {
      try {
        const info = this.members.get(peer);
        server.send(JSON.stringify({ type: "peer", uid: info?.uid ?? 0, fmt: info?.fmt ?? null, kind: info?.kind ?? null }));
        peer.send(JSON.stringify({ type: "join", uid: uidHeader }));
      } catch {
        /* uzilgan ulanish — yopib tozalaymiz */
        try {
          peer.close();
        } catch {
          /* allaqachon yopilgan */
        }
        this.members.delete(peer);
        this.rate.delete(peer);
      }
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  /** Yangi WebSocket xabari (hibernation'dan uyg'onish). */
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    try {
      await this.handleMessage(ws, message);
    } catch (error) {
      // Xato ko'rinadigan bo'lsin — yuboruvchiga qaytaramiz (diagnostika)
      try {
        ws.send(JSON.stringify({ type: "handler-error", detail: String((error as Error)?.message ?? error) }));
      } catch {
        /* uzilgan */
      }
    }
  }

  private async handleMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    // Rate-limit (ochiq relleydan himoya)
    const now = Date.now();
    const recent = (this.rate.get(ws) ?? []).filter((t) => now - t < 5_000);
    if (recent.length >= MAX_MSGS_PER_5S) return;
    recent.push(now);
    this.rate.set(ws, recent);

    // BINARNI BO'LAK: barcha BOSHQA ishtirokchilarga passthrough.
    // Identity kerak emas — hibernation evikt'dan keyin ham ishlaydi.
    if (message instanceof ArrayBuffer) {
      if (message.byteLength > MAX_CHUNK_BYTES) return;
      for (const peer of this.state.getWebSockets()) {
        if (peer === ws) continue;
        try {
          peer.send(message);
        } catch {
          /* uzilgan — close event tozalaydi */
        }
      }
      return;
    }

    // Matn xabar: format e'loni (fmt) — boshqalarga uzatiladi + xotirada saqlanadi
    if (message.length > 4_000) return;
    try {
      const data = JSON.parse(message) as { type?: string; fmt?: string; kind?: string };
      if (data.type === "echo") {
        // Diagnostika: yuboruvchiga qaytarish — webSocketMessage ishlashini tekshirish uchun
        ws.send(JSON.stringify({ type: "echo-ok", sockets: this.state.getWebSockets().length }));
        return;
      }
      if (data.type === "fmt") {
        const info = this.members.get(ws);
        if (info) {
          info.fmt = typeof data.fmt === "string" ? data.fmt.slice(0, 120) : null;
          info.kind = typeof data.kind === "string" ? data.kind.slice(0, 20) : null;
        }
        const announce = JSON.stringify({
          type: "fmt",
          uid: info?.uid ?? 0,
          fmt: typeof data.fmt === "string" ? data.fmt.slice(0, 120) : null,
          kind: typeof data.kind === "string" ? data.kind.slice(0, 20) : null,
        });
        for (const peer of this.state.getWebSockets()) {
          if (peer === ws) continue;
          try {
            peer.send(announce);
          } catch {
            /* uzilgan */
          }
        }
      }
    } catch {
      /* yaroqsiz JSON — e'tiborsiz */
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const info = this.members.get(ws);
    this.members.delete(ws);
    this.rate.delete(ws);
    const leaveMsg = JSON.stringify({ type: "leave", uid: info?.uid ?? 0 });
    for (const peer of this.state.getWebSockets()) {
      if (peer === ws) continue;
      try {
        peer.send(leaveMsg);
      } catch {
        /* uzilgan */
      }
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.members.delete(ws);
    this.rate.delete(ws);
    try {
      ws.close(1011, "xato");
    } catch {
      /* yopilgan */
    }
  }
}
