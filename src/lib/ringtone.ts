"use client";

/**
 * Ilova ichida qo'ng'iroq ovozlari (WebAudio — fayl yuklab olish kerak emas).
 *  • incoming — kelayotgan qo'ng'iroq: juft qisqa jiringlash (har 2 sekund)
 *  • outgoing — chiquvchi qo'ng'iroq: uzun monotovush (har 3 sekund)
 */
type Pattern = "incoming" | "outgoing";

let context: AudioContext | null = null;

function ensureContext(): AudioContext | null {
  try {
    if (!context) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      context = new Ctor();
    }
    if (context.state === "suspended") void context.resume();
    return context;
  } catch {
    return null;
  }
}

function beep(freq: number, start: number, duration: number, gainValue: number) {
  const ctx = ensureContext();
  if (!ctx) return;
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = freq;
  gain.gain.setValueAtTime(0, ctx.currentTime + start);
  gain.gain.linearRampToValueAtTime(gainValue, ctx.currentTime + start + 0.03);
  gain.gain.setValueAtTime(gainValue, ctx.currentTime + start + duration - 0.04);
  gain.gain.linearRampToValueAtTime(0, ctx.currentTime + start + duration);
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start(ctx.currentTime + start);
  oscillator.stop(ctx.currentTime + start + duration + 0.02);
}

/** Ringnini ishga tushirish; to'xtatish uchun qaytarilgan funksiya chaqiriladi. */
export function startRingtone(pattern: Pattern): () => void {
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const cycle = () => {
    if (pattern === "incoming") {
      // juft jiringlash: 620Hz x2
      beep(620, 0, 0.32, 0.16);
      beep(620, 0.45, 0.32, 0.16);
    } else {
      // qayta ovoz (ringback): 425Hz uzun
      beep(425, 0, 0.9, 0.1);
    }
  };

  cycle();
  const interval = setInterval(cycle, pattern === "incoming" ? 2000 : 3000);
  timers.add(interval);

  return () => {
    clearInterval(interval);
    timers.forEach((timer) => clearInterval(timer));
    timers.clear();
  };
}

/** Xabar kelganda qisqa signal. */
export function playMessageBlip() {
  beep(880, 0, 0.09, 0.07);
  beep(1180, 0.1, 0.09, 0.06);
}
