/**
 * MediaGrid CallRoom — qo'ng'iroq signallash uchun Durable Object.
 *
 * Asosiy tuzatish: SDP offer/answer va ICE kandidatlari endi TiDB orqali
 * 700ms polling bilan emas, balki hibernatable WebSocket orqali ~30ms kechikishda
 * uzatiladi. HTTP /api/rtc/signal zaxira yo'l sifatida qoladi.
 *
 * Hibernatable: DO bo'sh turganda evict qilinadi, keyingi xabarda uyg'onadi —
 * faol qo'ng'iroqlarsiz xona xotira olmaydi.
 */

/* ---- Workers runtime tiplari (lokal minimal — tashqi paket talab qilmaydi) ---- */
interface DurableObjectState {
  acceptWebSocket(ws: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): WebSocket[];
  getTags(ws: WebSocket): string[];
}
declare const WebSocketPair: new () => [WebSocket, WebSocket];
interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(req: Request): Promise<Response> };
}
export interface Env {
  CALL_ROOMS: DurableObjectNamespaceLike;
}

type IncomingMessage = { kind?: string; to?: string | null; payload?: unknown };

export class CallRoom {
  private state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.state = state;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const userId = url.searchParams.get("u");
    if (!userId) return new Response("missing user", { status: 400 });
    if (req.headers.get("Upgrade") !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    // Hibernatable: DO bo'sh paytida evict qilinadi, keyingi xabarda uyg'onadi.
    this.state.acceptWebSocket(server, [userId]);

    // Yangi kelganonga kim borligini aytamiz, qolganlarga esa yangi odam qo'shildini.
    const peers: string[] = [];
    for (const ws of this.state.getWebSockets()) {
      const tag = this.state.getTags(ws)[0];
      if (tag && tag !== userId) peers.push(tag);
    }
    server.send(JSON.stringify({ kind: "room-state", peers, at: Date.now() }));
    this.broadcast(JSON.stringify({ kind: "peer-joined", from: userId, at: Date.now() }), userId);

    return new Response(null, { status: 101, webSocket: client } as unknown as ResponseInit);
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string") return;
    let msg: IncomingMessage;
    try {
      msg = JSON.parse(raw) as IncomingMessage;
    } catch {
      return;
    }
    if (!msg.kind) return;

    const from = this.state.getTags(ws)[0] ?? null;

    // Heartbeat: bo'sh turgan qo'ng'iroq klient uchun "o'lik" ko'rinmasin.
    if (msg.kind === "ping") {
      ws.send(JSON.stringify({ kind: "pong", at: Date.now() }));
      return;
    }

    const out = JSON.stringify({ kind: msg.kind, payload: msg.payload ?? null, from, at: Date.now() });
    if (msg.to) {
      this.sendTo(msg.to, out);
    } else {
      this.broadcast(out, from);
    }
  }

  async webSocketClose(ws: WebSocket) {
    const id = this.state.getTags(ws)[0] ?? null;
    if (id) this.broadcast(JSON.stringify({ kind: "peer-left", from: id, at: Date.now() }), id);
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }

  private broadcast(data: string, exceptTag: string | null) {
    for (const ws of this.state.getWebSockets()) {
      if (exceptTag && this.state.getTags(ws)[0] === exceptTag) continue;
      try {
        ws.send(data);
      } catch {
        /* socket allaqachon yopilgan */
      }
    }
  }

  private sendTo(tag: string, data: string) {
    for (const ws of this.state.getWebSockets(tag)) {
      try {
        ws.send(data);
      } catch {
        /* socket allaqachon yopilgan */
      }
    }
  }
}
