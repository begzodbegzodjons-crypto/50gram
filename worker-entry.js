/**
 * 50gram — Workers kirish nuqtasi: OpenNext serveri + ESKI Durable Object sinflari.
 * DO sinflari o'chirilmaydi → xotirasi (signal xonalari, blok-reestr) saqlanadi.
 */
import worker from "./.open-next/worker.js";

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

export default worker;
