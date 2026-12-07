export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: opts.body ? { "Content-Type": "application/json" } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    cache: "no-store",
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as T & { error?: string }) : ({} as T);
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Xatolik ${res.status}`);
  return data;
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
