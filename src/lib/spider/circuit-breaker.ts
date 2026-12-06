/**
 * Spider Mesh — circuit breaker (TASK 15).
 *
 * Peer download AVTOMATIK o'chadi agar so'nggi 5 daqiqada:
 *  • kamida 100 ta peer urinish bo'lsa VA
 *  • fallback rate > 60% yoki hash mismatch > 1% yoki p95 startup > 1500 ms.
 *
 * Holatlar: closed (peer ishlaydi) → open (faqat R2) → half-open (1% probe).
 * Breaker ochilsa ham xabar, qo'ng'iroq, feed va media UI ishlashda davom etadi.
 */

export type BreakerState = "closed" | "open" | "half-open";

export type BreakerConfig = {
  windowMs?: number; // 5 daqiqa
  minAttempts?: number; // kamida 100 urinish
  fallbackRatePercent?: number; // > 60
  hashMismatchPercent?: number; // > 1
  p95StartupMs?: number; // > 1500
  /** half-open'da qayta sinash uchun ochilishdan keyin kutish. */
  probeAfterMs?: number;
};

export type AttemptResult = {
  fallback: boolean; // peer emas, R2 ishlatildi
  hashMismatch: boolean;
  startupMs: number;
};

type Window = { startedAtMs: number; attempts: number; fallbacks: number; mismatches: number; startups: number[] };

const DEFAULTS: Required<BreakerConfig> = {
  windowMs: 5 * 60 * 1000,
  minAttempts: 100,
  fallbackRatePercent: 60,
  hashMismatchPercent: 1,
  p95StartupMs: 1500,
  probeAfterMs: 30_000,
};

export class CircuitBreaker {
  private cfg: Required<BreakerConfig>;
  private win: Window;
  private state: BreakerState = "closed";
  private openedAtMs = 0;
  private probes = 0;
  private readonly now: () => number;

  constructor(cfg: BreakerConfig = {}, now: () => number = Date.now) {
    this.cfg = { ...DEFAULTS, ...cfg };
    this.now = now;
    this.win = { startedAtMs: this.now(), attempts: 0, fallbacks: 0, mismatches: 0, startups: [] };
  }

  /** Har peer urinishidan KEYIN chaqiriladi. Natija: shu urinish peer orqali o'tadimi? */
  record(r: AttemptResult): { state: BreakerState; allowPeer: boolean } {
    const t = this.now();
    if (t - this.win.startedAtMs > this.cfg.windowMs) {
      this.win = { startedAtMs: t, attempts: 0, fallbacks: 0, mismatches: 0, startups: [] };
    }
    this.win.attempts += 1;
    if (r.fallback) this.win.fallbacks += 1;
    if (r.hashMismatch) this.win.mismatches += 1;
    this.win.startups.push(r.startupMs);
    if (this.win.startups.length > 1000) this.win.startups.splice(0, this.win.startups.length - 1000);

    if (this.state !== "open" && this.win.attempts >= this.cfg.minAttempts) {
      const fallbackRate = (this.win.fallbacks / this.win.attempts) * 100;
      const mismatchRate = (this.win.mismatches / this.win.attempts) * 100;
      const p95 = p95Of(this.win.startups);
      if (fallbackRate > this.cfg.fallbackRatePercent || mismatchRate > this.cfg.hashMismatchPercent || p95 > this.cfg.p95StartupMs) {
        this.open(t);
      }
    }

    return this.admit(t);
  }

  private open(t: number) {
    this.state = "open";
    this.openedAtMs = t;
    this.probes = 0;
    console.warn(JSON.stringify({ level: "warn", domain: "spider-mesh", event: "circuit.open", window: this.win }));
  }

  private admit(t: number): { state: BreakerState; allowPeer: boolean } {
    if (this.state === "closed") return { state: "closed", allowPeer: true };
    if (this.state === "open") {
      if (t - this.openedAtMs >= this.cfg.probeAfterMs) {
        this.state = "half-open";
        this.probes = 0;
      } else {
        return { state: "open", allowPeer: false };
      }
    }
    // half-open: so'rovlarning ~1% peer sinovi
    this.probes += 1;
    const allowPeer = this.probes === 1 || Math.random() < 0.01;
    return { state: "half-open", allowPeer };
  }

  /** Probe muvaffaqiyatli bo'lsa — breaker yopiladi (operator/mijoz chaqiradi). */
  close(): void {
    this.state = "closed";
    this.win = { startedAtMs: this.now(), attempts: 0, fallbacks: 0, mismatches: 0, startups: [] };
  }

  current(): BreakerState {
    if (this.state === "open" && this.now() - this.openedAtMs >= this.cfg.probeAfterMs) return "half-open";
    return this.state;
  }

  snapshot() {
    const total = Math.max(1, this.win.attempts);
    return {
      state: this.current(),
      attempts: this.win.attempts,
      fallbackRate: Math.round((this.win.fallbacks / total) * 1000) / 10,
      hashMismatchRate: Math.round((this.win.mismatches / total) * 1000) / 10,
      p95StartupMs: Math.round(p95Of(this.win.startups)),
    };
  }
}

function p95Of(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.floor(s.length * 0.95));
  return s[idx]!;
}
