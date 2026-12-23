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
 *   • Xavfsizlik: main ilova qo'ng'iroq ishtirokchisiga qisqa muddatli HMAC
 *     token beradi (AUTH_SECRET bilan imzolangan) — tokenisiz ulanish yo'q.
 *   • WebSocket Hibernation: ulanish holati `serializeAttachment` bilan
 *     saqlanadi — DO uyg'onganda ham ishtirokchilar yo'qolmaydi.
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

/** Har bir ulanuvchi haqida holat (hibernation'da serializeAttachment bilan saqlanadi). */
interface MemberInfo {
  uid: number;
  /** Yuboruvchining konteyner formati ("audio/webm;codecs=opus" va h.k.) */
  fmt: string | null;
  kind: string | null;
}

const MAX_CHUNK_BYTES = 256_000;
const MAX_MSGS_PER_5S = 60;

/** Hibernation attachment: hozirgi tip belgilari faqat setter imzosini beradi — o'qish uchun kast. */
function readAttachment(ws: WebSocket): MemberInfo | undefined {
  try {
    const read = ws.serializeAttachment as unknown as () => unknown;
    const value = read.call(ws) as MemberInfo | undefined;
    return value && typeof value.uid === "number" ? value : undefined;
  } catch {
    return undefined;
  }
}

export class MediaRelayDO implements DurableObject {
  constructor(private state: DurableObjectState, private env: MediaEnv) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // DIAGNOSTIKA (token bilan himoyalangan): xona holati — xatolar KO'RINADIGAN qilib
    if (url.searchParams.get("stats") === "1") {
      try {
        const sroom = (url.searchParams.get("room") ?? "").trim();
        const stoken = (url.searchParams.get("t") ?? "").trim();
        const uid = stoken ? await verifyToken(this.env.AUTH_SECRET, sroom, stoken) : null;
        if (uid === null) return jsonError("Token yaroqsiz", 401);
        const sockets = this.state.getWebSockets();
        const members = sockets.map((ws) => {
          let raw: unknown = null;
          try {
            const read = ws.serializeAttachment as unknown as () => unknown;
            raw = read.call(ws);
          } catch (e) {
            raw = `THROW:${String((e as Error)?.message ?? e)}`;
          }
          return { raw: raw === undefined ? "UNDEFINED" : raw, typeof: typeof raw };
        });
        return new Response(JSON.stringify({ ok: true, sockets: sockets.length, members, secretSet: typeof this.env.AUTH_SECRET === "string" && this.env.AUTH_SECRET.length > 0 }), {
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      } catch (error) {
        return new Response(JSON.stringify({ ok: false, xato: "stats-xato", detail: String(error && (error as Error).message) }), {
          status: 500,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }
    }

    const room = (url.searchParams.get("room") ?? "").trim();
    const token = (url.searchParams.get("t") ?? "").trim();
    const uidHeader = token ? await verifyToken(this.env.AUTH_SECRET, room, token) : null;

    if (uidHeader === null || this.state.getWebSockets().length >= 24) {
      return jsonError("Xona to'la yoki token yaroqsiz", 429);
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    // HIBERNATION: accept() EMAS, acceptWebSocket() — aks holda 500 (double accept)
    this.state.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("50gram-ping", JSON.stringify({ type: "pong" })),
    );
    this.state.acceptWebSocket(server);

    const member: MemberInfo = { uid: uidHeader, fmt: null, kind: null };
    server.serializeAttachment(member);

    // Mavjud ishtirokchilarni yangi kelayotganga tanishtirish + yangisini boshqalarga e'lon qilish
    const others = this.state.getWebSockets().filter((ws) => ws !== server);
    for (const peer of others) {
      try {
        const info = readAttachment(peer);
        server.send(JSON.stringify({ type: "peer", uid: info?.uid ?? 0, fmt: info?.fmt ?? null, kind: info?.kind ?? null }));
        peer.send(JSON.stringify({ type: "join", uid: uidHeader }));
      } catch {
        /* uzilgan ulanish — close event hal qiladi */
      }
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  /** Yangi WebSocket xabari (hibernation'dan uyg'onish). */
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    // Hibernation'dan keyin ham attachment qayta o'qiladi — ishtirokchi ma'lumoti yo'qolmaydi
    const member = readAttachment(ws);
    if (!member) return;

    // Binarni bo'lak: qarshi tomon(lar)ga o'tkazib yuborish (passthrough)
    if (message instanceof ArrayBuffer) {
      if (message.byteLength > MAX_CHUNK_BYTES) return;
      for (const peer of this.state.getWebSockets()) {
        if (peer === ws) continue;
        try {
          peer.send(message);
        } catch {
          /* uzilgan — close event hal qiladi */
        }
      }
      return;
    }

    // Matn xabar = format e'loni yoki ping
    if (message.length > 4_000) return;
    try {
      const data = JSON.parse(message) as { type?: string; fmt?: string; kind?: string };
      if (data.type === "fmt") {
        member.fmt = typeof data.fmt === "string" ? data.fmt.slice(0, 120) : null;
        member.kind = typeof data.kind === "string" ? data.kind.slice(0, 20) : null;
        ws.serializeAttachment(member);
        const announce = JSON.stringify({ type: "fmt", uid: member.uid, fmt: member.fmt, kind: member.kind });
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
    const member = readAttachment(ws);
    const leaveMsg = JSON.stringify({ type: "leave", uid: member?.uid ?? 0 });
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
    try {
      ws.close(1011, "xato");
    } catch {
      /* yopilgan */
    }
  }
}
