"use client";

/**
 * Qo'ng'iroq uchun ZAXIRA ovoz/video oqimi (WSS relley).
 *
 * Mantiq (Telegram kabi): brauzerlar o'rtasida to'g'ridan-to'g'ri P2P ulanish
 * ba'zi tarmoqlarda (mobil CGNAT, korporativ firewall) o'rnatilmaydi. Bunday
 * holatda ovoz/videyo bo'laklari HTTPS kabi doim o'tadigan WSS kanal orqali
 * uzatiladi — biroz kechikish bo'ladi, lekin qo'ng'iroq ISHLAYDI.
 *
 * Oqim:
 *   yuboruvchi: MediaRecorder(timeslice=400ms) → bo'laklar → WSS → qarshi tomon
 *   qabul qiluvchi: bo'laklar → MediaSource (SourceBuffer, "sequence" rejimi) → <audio>/<video>
 *
 * P2P keyinroq ulansa, relay to'xtatiladi (P2P sifati yaxshiroq).
 */

export type RelayState = "off" | "connecting" | "live" | "error";

const RELAY_WS_BASE =
  typeof window !== "undefined" && window.location.hostname.endsWith("50gram.uz")
    ? "wss://media.50gram.uz/ws"
    : "/ws-dev-relay"; // lokal devda relay ishlatilmaydi

function pickMime(hasVideo: boolean): string | null {
  const candidates = hasVideo
    ? ["video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm", "video/mp4"]
    : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  if (typeof MediaRecorder === "undefined") return null;
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return null;
}

type RelayOptions = {
  room: number;
  kind: "audio" | "video";
  /** Lokal oqim (kafolatlangan audio trek bilan). */
  stream: MediaStream;
  /** Holat o'zgarganda. */
  onState: (state: RelayState) => void;
  /** Qarshi tomon MediaSource tayyor — elementlarga ulash uchun URL. */
  onRemoteMedia: (info: { url: string; mime: string; hasVideo: boolean }) => void;
  /** Qarshi tomon relay'dan chiqdi (P2P'ga o'tdi yoki yopildi). */
  onRemoteLeft?: () => void;
};

export class MediaRelay {
  private ws: WebSocket | null = null;
  private recorder: MediaRecorder | null = null;
  private senderMime: string | null = null;
  private state: RelayState = "off";
  private closed = false;
  private reconnects = 0;
  private token: string | null = null;
  private tokenTimer: ReturnType<typeof setInterval> | null = null;
  private opts: RelayOptions;

  /** Qabul tomoni holati */
  private mediaUrl: string | null = null;
  private mediaSource: MediaSource | null = null;
  private sourceBuffer: SourceBuffer | null = null;
  private pendingChunks: ArrayBuffer[] = [];
  private remoteFmt: { mime: string; hasVideo: boolean } | null = null;
  private sbReady = false;

  constructor(opts: RelayOptions) {
    this.opts = opts;
  }

  private setState(next: RelayState): void {
    if (this.state === next) return;
    this.state = next;
    this.opts.onState(next);
  }

  async start(): Promise<void> {
    if (this.closed) return;
    this.setState("connecting");

    // 1) Token olish (qisqa muddatli, qo'ng'iroq a'zoligiga tekshirilgan)
    try {
      const response = await fetch(`/api/qongiroq/${this.opts.room}/media-token`, { cache: "no-store" });
      const json = (await response.json()) as { ok?: boolean; t?: string };
      if (!json.ok || !json.t) throw new Error("token yo'q");
      this.token = json.t;
    } catch {
      this.setState("error");
      return;
    }

    // Token yangilash (15 daqiqa yashaydi; uzun suhbat uchun 10 daqiqada bir yangilaymiz)
    this.tokenTimer = setInterval(() => void this.refreshToken(), 10 * 60 * 1000);

    // 2) Yuboruvchi: MediaRecorder
    this.startRecorder();

    // 3) WSS ulanish
    this.connectWs();
  }

  private async refreshToken(): Promise<void> {
    try {
      const response = await fetch(`/api/qongiroq/${this.opts.room}/media-token`, { cache: "no-store" });
      const json = (await response.json()) as { ok?: boolean; t?: string };
      if (json.ok && json.t) this.token = json.t;
    } catch {
      /* eski token hali yashaydi */
    }
  }

  private startRecorder(): void {
    const hasVideo = this.opts.kind === "video" && this.opts.stream.getVideoTracks().length > 0;
    const mime = pickMime(hasVideo);
    if (!mime) {
      // Brauzer MediaRecorder qo'llamaydi — faqat qabul qilish mumkin
      this.senderMime = null;
      return;
    }
    try {
      const recorder = new MediaRecorder(this.opts.stream, {
        mimeType: mime,
        audioBitsPerSecond: 32_000,
        videoBitsPerSecond: hasVideo ? 140_000 : undefined,
      });
      recorder.ondataavailable = (event) => {
        const blob = event.data;
        if (!blob || blob.size === 0) return;
        if (this.ws?.readyState === WebSocket.OPEN) {
          blob.arrayBuffer().then((buf) => {
            if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(buf);
          }).catch(() => undefined);
        }
      };
      recorder.start(400);
      this.recorder = recorder;
      this.senderMime = mime;
    } catch {
      this.senderMime = null;
    }
  }

  private connectWs(): void {
    if (this.closed || !this.token) return;
    const url = `${RELAY_WS_BASE}?room=${this.opts.room}&t=${encodeURIComponent(this.token)}`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.setState("error");
      return;
    }
    ws.binaryType = "arraybuffer";
    this.ws = ws;

    ws.onopen = () => {
      this.reconnects = 0;
      // Format e'loni — qarshi tomon MSE ni shu mime bilan ochadi
      if (this.senderMime) {
        ws.send(JSON.stringify({ type: "fmt", fmt: this.senderMime, kind: this.opts.kind }));
      }
      this.setState("live");
    };

    ws.onmessage = (event) => {
      if (typeof event.data === "string") {
        try {
          const data = JSON.parse(event.data) as { type?: string; fmt?: string; kind?: string; uid?: number };
          if (data.type === "fmt" && data.fmt) {
            const hasVideo = (data.fmt || "").startsWith("video/");
            this.remoteFmt = { mime: data.fmt, hasVideo };
            void this.prepareReceiver();
          } else if (data.type === "leave") {
            this.opts.onRemoteLeft?.();
          }
        } catch {
          /* yaroqsiz */
        }
        return;
      }
      // Binary bo'lak — qabul navbatiga
      if (!this.remoteFmt) return; // fmt kelmasa — ishonchsiz
      const chunk = event.data as ArrayBuffer;
      if (this.sbReady && this.sourceBuffer && !this.sourceBuffer.updating) {
        try {
          this.sourceBuffer.appendBuffer(chunk);
        } catch {
          /* navbat to'la — keyingi updateend'da */
        }
      } else {
        this.pendingChunks.push(chunk);
        if (this.pendingChunks.length > 200) this.pendingChunks.splice(0, 50); // xotira himoyasi
      }
    };

    ws.onclose = () => {
      if (this.closed) return;
      this.setState("connecting");
      if (this.reconnects < 4) {
        this.reconnects += 1;
        setTimeout(() => {
          if (!this.closed) void this.refreshToken().then(() => this.connectWs());
        }, 800 * this.reconnects);
      } else {
        this.setState("error");
      }
    };

    ws.onerror = () => {
      /* onclose ishlaydi */
    };
  }

  private async prepareReceiver(): Promise<void> {
    if (this.mediaSource || !this.remoteFmt) return;
    const fmt = this.remoteFmt;
    if (typeof MediaSource === "undefined" || !MediaSource.isTypeSupported(fmt.mime)) {
      return; // MSE yo'q — qabul imkonsiz (eski brauzer)
    }
    try {
      const ms = new MediaSource();
      this.mediaSource = ms;
      const url = URL.createObjectURL(ms);
      this.mediaUrl = url;
      this.opts.onRemoteMedia({ url, mime: fmt.mime, hasVideo: fmt.hasVideo });

      await new Promise<void>((resolve) => {
        if (ms.readyState === "open") return resolve();
        ms.addEventListener("sourceopen", () => resolve(), { once: true });
      });
      if (this.closed) return;

      const sb = ms.addSourceBuffer(fmt.mime);
      try {
        sb.mode = "sequence"; // MediaRecorder bo'laklari ketma-ket timestamp bilan keladi
      } catch {
        /* ba'zi brauzerlar qo'llamaydi */
      }
      this.sourceBuffer = sb;
      sb.addEventListener("updateend", () => {
        if (!this.sourceBuffer || this.sourceBuffer.updating) return;
        const next = this.pendingChunks.shift();
        if (next === undefined) return;
        try {
          this.sourceBuffer.appendBuffer(next);
        } catch {
          /* buffer to'la — keyingisida */
        }
      });
      this.sbReady = true;
      // Navbatda kutgan bo'laklar bor bo'lsa — boshlaymiz
      const first = this.pendingChunks.shift();
      if (first !== undefined) {
        try {
          sb.appendBuffer(first);
        } catch {
          /* keyingi updateend'da davom */
        }
      }
    } catch {
      /* MSE xato — jimgina */
    }
  }

  /** Holat: faol (WSS ochiq va oqim yuborilmoqda)? */
  get isLive(): boolean {
    return this.state === "live";
  }

  get currentState(): RelayState {
    return this.state;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.tokenTimer) clearInterval(this.tokenTimer);
    try {
      this.recorder?.stop();
    } catch {
      /* yopilgan */
    }
    this.recorder = null;
    try {
      this.ws?.close();
    } catch {
      /* yopilgan */
    }
    this.ws = null;
    try {
      if (this.sourceBuffer) this.sourceBuffer.abort();
    } catch {
      /* yopilgan */
    }
    this.sourceBuffer = null;
    if (this.mediaUrl) {
      URL.revokeObjectURL(this.mediaUrl);
      this.mediaUrl = null;
    }
    this.setState("off");
  }
}
