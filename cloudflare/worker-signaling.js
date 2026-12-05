/**
 * Ixtiyoriy edge yo'nalishi: qo'ng'iroq signallarini Cloudflare Workers
 * ustida ushlab turish (Durable Object). Asosiy yo'nalish — /api/rtc/signal.
 * Bu fayl faqat yuqori yuklamali rejimlarda yoqiladi.
 */
export class CallRoom {
  constructor(state) {
    this.state = state;
    this.clients = new Map();
  }

  async fetch(request) {
    const upgradeHeader = request.headers.get("Upgrade");
    if (upgradeHeader !== "websocket") return new Response("MediaGrid CallRoom", { status: 200 });

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    const url = new URL(request.url);
    const userId = url.searchParams.get("u") || "anon";
    this.clients.set(userId, server);

    server.addEventListener("message", async (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      const to = msg.to ? [this.clients.get(msg.to)] : [...this.clients.values()];
      for (const peer of to) {
        if (peer && peer !== server) {
          try { peer.send(JSON.stringify({ ...msg, at: Date.now() })); } catch { /* peer uzilgan */ }
        }
      }
      await this.state.storage.put(`last:${userId}`, Date.now());
    });

    server.addEventListener("close", () => this.clients.delete(userId));
    return new Response(null, { status: 101, webSocket: client });
  }
}
