/**
 * TASK 0 — client-side performance marks (perf/system-wide-speed-fix).
 *
 * Ilovani yengil performance.mark/measure qatlami: har bir muhim UX bosqichi
 * performance timeline'ga belgilanadi. DevTools → Performance yoki:
 *   performance.getEntriesByType("mark").filter(m => m.name.startsWith("g50:"))
 *
 * Belgilar:
 *   g50:shell-mounted          — AppShell birinchi marta mount bo'ldi
 *   g50:chat-list-paint        — chat ro'yxati birinchi marta chizildi
 *   g50:chat-opened            — foydalanuvchi chat ochdi
 *   g50:messages-paint         — ochiq chat xabarlari birinchi chizilishi
 *   g50:optimistic-shown       — yuborilgan xabar optimistic UI'da ko'rindi
 *   g50:feed-card-paint        — feed birinchi karta chizilishi
 *   g50:reels-video-ready      — reels/shorts birinchi video ijroga tayyor
 */

const PREFIX = "g50:";

export function perfMark(name: string): void {
  if (typeof performance === "undefined") return;
  try {
    performance.mark(PREFIX + name);
  } catch {
    /* measurement hech qachon ilovani buzmaydi */
  }
}

/** Boshlanish → hozirgacha bo'lgan ms (birinchi marta o'lchansa qaytadi). */
export function perfSinceLoad(name: string): number | null {
  if (typeof performance === "undefined") return null;
  try {
    const marks = performance.getEntriesByName(PREFIX + name);
    if (!marks.length) return null;
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const t0 = nav?.startTime ?? 0;
    return Math.round(marks[marks.length - 1]!.startTime - t0);
  } catch {
    return null;
  }
}

/** Barcha g50 belgilarini {name, ms} ro'yxatiga yig'adi (loadtest/final-report uchun). */
export function perfSnapshot(): { name: string; ms: number }[] {
  if (typeof performance === "undefined") return [];
  try {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const t0 = nav?.startTime ?? 0;
    return performance
      .getEntriesByType("mark")
      .filter((m) => m.name.startsWith(PREFIX))
      .map((m) => ({ name: m.name.slice(PREFIX.length), ms: Math.round(m.startTime - t0) }));
  } catch {
    return [];
  }
}

/** Bir marta g50:* belgilarini JSON log qiladi (console + collectible). */
let reported = false;
export function reportClientPerf(): void {
  if (reported || typeof window === "undefined") return;
  reported = true;
  try {
    const marks = perfSnapshot();
    if (marks.length) console.info(JSON.stringify({ kind: "client_perf_marks", marks }));
  } catch {
    /* jim */
  }
}

/** Belgini faqat birinchi marta qo'yadi (dublikat mark'lar timeline'ni ifloslantirmasin). */
const once = new Set<string>();
export function perfMarkOnce(name: string): void {
  if (once.has(name)) return;
  once.add(name);
  perfMark(name);
}
