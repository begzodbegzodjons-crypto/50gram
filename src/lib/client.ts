/**
 * Cloudflare Workers'da izolyatsiya o'limi (502/503 "resource limits") va
 * tarmoq uzilishlari TRANSIENT — so'rov worker'ga umuman yetib bormaydi,
 * xavfsiz qayta urinish mumkin. 2026-12-07 empirik: prod'da vaqti-vaqti bilan
 * 503 yuz beradi va qayta urinishda darrov o'tadi (diag 3/3 PASS).
 * 500 esa so'rov o'rtasidagi xato bo'lishi mumkin (qisman yozuv) — qayta
 * urmaysiz, xato sifatida ko'rsatamiz. 429 rate-limit — ham qayta urmaysiz.
 */
const RETRIABLE_STATUS = new Set([502, 503, 504]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}, retries = 2): Promise<T> {
  const doFetch = () =>
    fetch(path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: opts.body ? { "Content-Type": "application/json" } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
    });

  let lastNetErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let res: Response;
    try {
      res = await doFetch();
    } catch (e) {
      // fetch failed — worker ishlamadi (offline/DNS/edge uzilish)
      lastNetErr = e;
      if (attempt < retries) {
        await sleep(280 * (attempt + 1) + Math.random() * 120);
        continue;
      }
      throw e instanceof Error ? e : new Error("Tarmoq xatosi");
    }
    if (RETRIABLE_STATUS.has(res.status) && attempt < retries) {
      await sleep(280 * (attempt + 1) + Math.random() * 120);
      continue;
    }
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null; // Cloudflare HTML sahifasi (503/502) — JSON emas
      }
    }
    if (!res.ok) {
      const msg = (data as { error?: string } | null)?.error ?? `Xatolik ${res.status}`;
      throw new Error(msg);
    }
    return (data ?? ({} as T)) as T;
  }
  throw lastNetErr instanceof Error ? lastNetErr : new Error("Xatolik");
}

export function timeAgo(input: string | Date | null): string {
  if (!input) return "";
  const then = new Date(input).getTime();
  const diff = Math.max(0, Date.now() - then);
  const m = Math.floor(diff / 60000);
  if (m < 1) return "hozir";
  if (m < 60) return `${m} daq`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} soat`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d} kun`;
  const w = Math.floor(d / 7);
  if (w < 5) return `${w} haf`;
  return new Date(input).toLocaleDateString("uz-UZ", { day: "2-digit", month: "short" });
}

export function clockTime(input: string | Date | null, locale?: string): string {
  if (!input) return "";
  return new Date(input).toLocaleTimeString(locale || "uz-Latn-UZ", { hour: "2-digit", minute: "2-digit" });
}

export function dayLabel(input: string | Date): string {
  const d = new Date(input);
  const today = new Date();
  const yest = new Date(Date.now() - 864e5);
  if (d.toDateString() === today.toDateString()) return "Bugun";
  if (d.toDateString() === yest.toDateString()) return "Kecha";
  return d.toLocaleDateString("uz-UZ", { day: "2-digit", month: "long", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

export function formatCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, "")}K`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function hueFrom(str: string): number {
  let h = 0;
  for (const c of str) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function plural(n: number, one: string, few: string): string {
  return n === 1 ? one : few;
}
