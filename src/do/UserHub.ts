/**
 * UserHub — har bir foydalanuvchi uchun app darajasidagi real-time WS oqimi.
 * TASK 3 (perf/system-wide-speed-fix): chat/feed polling'ni WebSocket push
 * bilan almashtirish. Bir foydalanuvchi bitta DO'ga ulanadi (idFromName(userId)),
 * server tomondagi fanout (`POST https://hub/send`) barcha qurilmalarga
 * event yetkazadi: message / typing / read / chat-updated / call-incoming.
 *
 * Hibernatable: CallRoom'dagi kabi — DO bo'sh turganda evict, xabarda uyg'onadi.
 */

/* ---- Workers runtime tiplari (lokal minimal — tashqi paket talab qilmaydi) ---- */
interface DurableObjectState {
  acceptWebSocket(ws: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): WebSocket[];
  getTags(ws: WebSocket): string[];
}
declare const WebSocketPair: new () => [WebSocket, WebSocket];

export class UserHub {
  private state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.state = state;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    /* Server-to-server fanout: /api/internal/jobs → POST https://hub/send */
    if (url.pathname === "/send" && req.method === "POST") {
      const raw = await req.text();
      if (!raw || raw.length > 32_000) return new Response("bad payload", { status: 400 });
      let delivered = 0;
      for (const ws of this.state.getWebSockets()) {
        try {
          ws.send(raw);
          delivered++;
        } catch {
          /* socket allaqachon yopilgan */
        }
      }
      return Response.json({ ok: true, delivered });
    }

    /* A'zolik tekshiruvi uchun yengil holat (monitoring). */
    if (url.pathname === "/state" && req.method === "GET") {
      return Response.json({ ok: true, sockets: this.state.getWebSockets().length });
    }

    if (req.headers.get("Upgrade") !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }
    const userId = url.searchParams.get("u");
    if (!userId) return new Response("missing user", { status: 400 });

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    // Hibernatable: bir foydalanuvchining bir nechta qurilmasi — tag = userId.
    this.state.acceptWebSocket(server, [userId]);
    server.send(JSON.stringify({ kind: "connected", u: userId, at: Date.now() }));

    return new Response(null, { status: 101, webSocket: client } as unknown as ResponseInit);
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string") return;
    let msg: { kind?: string };
    try {
      msg = JSON.parse(raw) as { kind?: string };
    } catch {
      return;
    }
    // Heartbeat — proxy'lar bo'sh ulanishni uzmasligi uchun.
    if (msg.kind === "ping") {
      ws.send(JSON.stringify({ kind: "pong", at: Date.now() }));
    }
    // Boshqa klient → server event'lari hozircha yo'q (push-only oqim).
  }

  async webSocketClose(_ws: WebSocket) {
    /* hibernation API o'zi tozalaydi; bir nechta qurilma mustaqil */
  }

  async webSocketError(ws: WebSocket) {
    try {
      ws.close();
    } catch {
      /* jim */
    }
  }
}
