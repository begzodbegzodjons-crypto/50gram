"use client";

/**
 * TASK 3 (perf/system-wide-speed-fix) — app darajasidagi real-time WS klient.
 *
 * Bitta WebSocket har sessiya uchun: /api/ws?u=<userId>&t=<ticket>.
 * WsRealtime sinfi:
 *   • chiptani /api/ws/ticket'dan oladi (10 daqiqa, reconnect'da yangilaydi);
 *   • eksponensial backoff bilan qayta ulanadi (1s → 30s, jitter);
 *   • heartbeat ping har 25s (hibernatable UserHub DO uyg'onda qoladi);
 *   • event subscribe API (message/typing/read/chat-updated/call-incoming);
 *   • status: connecting | connected | disconnected.
 *
 * Polling FAQAT WS uzulgan paytda fallback bo'lib qoladi (ChatsClient qaraydi).
 */

export type RealtimeEvent =
  | { kind: "message"; chatId: string; message: Record<string, unknown>; clientMessageId?: string | null }
  | { kind: "typing"; chatId: string; userId: string; until: number }
  | { kind: "read"; chatId: string; userId: string; messageId: string | null }
  | { kind: "chat-updated"; chatId: string }
  | { kind: "call-incoming"; callId: string };

export type RealtimeStatus = "connecting" | "connected" | "disconnected";

type Handler = (ev: RealtimeEvent) => void;

export class WsRealtime {
  private ws: WebSocket | null = null;
  private handlers = new Set<Handler>();
  private statusListeners = new Set<(s: RealtimeStatus) => void>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private attempts = 0;
  private userId: string;
  private _status: RealtimeStatus = "disconnected";

  constructor(userId: string) {
    this.userId = userId;
  }

  get status(): RealtimeStatus {
    return this._status;
  }

  private setStatus(s: RealtimeStatus) {
    if (this._status === s) return;
    this._status = s;
    for (const l of this.statusListeners) {
      try {
        l(s);
      } catch {
        /* jim */
      }
    }
  }

  onStatus(l: (s: RealtimeStatus) => void): () => void {
    this.statusListeners.add(l);
    return () => this.statusListeners.delete(l);
  }

  subscribe(h: Handler): () => void {
    this.handlers.add(h);
    return () => this.handlers.delete(h);
  }

  start(): void {
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    try {
      this.ws?.close();
    } catch {
      /* jim */
    }
    this.ws = null;
    this.setStatus("disconnected");
  }

  private async ticket(): Promise<{ ticket: string; u: string } | null> {
    try {
      const res = await fetch("/api/ws/ticket", { cache: "no-store" });
      if (!res.ok) return null;
      return (await res.json()) as { ticket: string; u: string };
    } catch {
      return null;
    }
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    this.setStatus("connecting");
    const t = await this.ticket();
    if (!t || this.stopped) {
      this.scheduleReconnect();
      return;
    }
    try {
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${proto}//${location.host}/api/ws?u=${encodeURIComponent(t.u)}&t=${encodeURIComponent(t.ticket)}`);
      this.ws = ws;

      ws.onopen = () => {
        this.attempts = 0;
        this.setStatus("connected");
        if (this.heartbeat) clearInterval(this.heartbeat);
        this.heartbeat = setInterval(() => {
          try {
            ws.send(JSON.stringify({ kind: "ping" }));
          } catch {
            /* jim */
          }
        }, 25_000);
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data !== "string") return;
        try {
          const parsed = JSON.parse(ev.data) as RealtimeEvent;
          const k = (parsed as { kind?: string })?.kind;
          if (!k || k === "pong" || k === "connected") return;
          for (const h of this.handlers) {
            try {
              h(parsed);
            } catch {
              /* handler xatosi oqimni uzmasin */
            }
          }
        } catch {
          /* jim */
        }
      };

      ws.onclose = () => {
        if (this.heartbeat) clearInterval(this.heartbeat);
        this.heartbeat = null;
        this.ws = null;
        if (!this.stopped) {
          this.setStatus("disconnected");
          this.scheduleReconnect();
        }
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          /* jim */
        }
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.stopped) return;
    this.attempts++;
    const backoff = Math.min(30_000, 1000 * 2 ** Math.min(this.attempts, 5));
    const jitter = Math.floor(Math.random() * 400);
    setTimeout(() => void this.connect(), backoff + jitter);
  }
}
