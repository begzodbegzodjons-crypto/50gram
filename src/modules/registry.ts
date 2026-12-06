/**
 * MODULE ISOLATION CORE
 * ----------------------
 * Har bir funksiya alohida "quti" (modul) ichida ishlaydi.
 * Bir modul qulasa yoki sekin ishlasa, boshqalariga ta'sir qilmaydi:
 *  - har bir chaqiruv try/catch ichida
 *  - har bir chaqiruvda timeout (default 4s)
 *  - xatolik bo'lsa modul o'zining zaxira (fallback) qiymatini qaytaradi
 *  - barcha xatolar modul prefiksi bilan loglanadi
 */

export type ModuleId =
  | "auth"
  | "chat"
  | "feed"
  | "shorts"
  | "stories"
  | "people"
  | "calls"
  | "mesh"
  | "vault"
  | "settings"
  | "search"
  | "notifications"
  | "media"
  | "spiderMesh"
  | "core";

export type ModuleArea = "messenger" | "social" | "realtime" | "infrastructure" | "account";

export const MODULES: { id: ModuleId; name: string; area: ModuleArea; critical: boolean }[] = [
  { id: "core", name: "Yadro (DB ulanish)", area: "infrastructure", critical: true },
  { id: "auth", name: "Autentifikatsiya", area: "account", critical: true },
  { id: "chat", name: "Yozishmalar", area: "messenger", critical: true },
  { id: "notifications", name: "Bildirishnomalar", area: "messenger", critical: false },
  { id: "search", name: "Qidiruv", area: "messenger", critical: false },
  { id: "feed", name: "Feed va postlar", area: "social", critical: false },
  { id: "stories", name: "Stories", area: "social", critical: false },
  { id: "shorts", name: "Shorts video", area: "social", critical: false },
  { id: "people", name: "Odamlar va kuzatuv", area: "social", critical: false },
  { id: "calls", name: "Qo'ng'iroqlar (media)", area: "realtime", critical: false },
  { id: "media", name: "Media uzatish", area: "realtime", critical: false },
  { id: "mesh", name: "Tarmoq holati", area: "infrastructure", critical: false },
  { id: "settings", name: "Sozlamalar", area: "account", critical: false },
  { id: "vault", name: "Ega paneli", area: "infrastructure", critical: false },
  { id: "spiderMesh", name: "Spider Mesh (kesh to'ri)", area: "infrastructure", critical: false },
];

export const MODULE_NAME: Record<ModuleId, string> = MODULES.reduce(
  (acc, m) => ({ ...acc, [m.id]: m.name }),
  {} as Record<ModuleId, string>,
);

export type Isolated<T> = { ok: boolean; data: T; error: string | null; ms: number; module: ModuleId };

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout ${ms}ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Batafsil natija (diagnostika va health uchun). */
export async function isolateDetailed<T>(
  id: ModuleId,
  fn: () => Promise<T> | T,
  fallback: T,
  timeoutMs = 4000,
): Promise<Isolated<T>> {
  const started = Date.now();
  try {
    const data = await withTimeout(Promise.resolve(fn()), timeoutMs);
    return { ok: true, data, error: null, ms: Date.now() - started, module: id };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`[50gram][module:${id}] izolyatsiya qilindi → ${message}`);
    return { ok: false, data: fallback, error: message, ms: Date.now() - started, module: id };
  }
}

/** Oddiy foydalanish: hech qachon throw qilmaydi, fallback qaytaradi. */
export async function isolate<T>(id: ModuleId, fn: () => Promise<T> | T, fallback: T, timeoutMs = 4000): Promise<T> {
  const r = await isolateDetailed(id, fn, fallback, timeoutMs);
  return r.data;
}

/** Bir nechta mustaqil modullarni parallel, bir-biriga ta'sirsiz ishga tushirish. */
export async function isolateAll<T extends Record<string, unknown>>(
  jobs: { [K in keyof T]: { module: ModuleId; fn: () => Promise<T[K]> | T[K]; fallback: T[K]; timeoutMs?: number } },
): Promise<{ data: T; report: Isolated<unknown>[] }> {
  const keys = Object.keys(jobs) as (keyof T)[];
  const results = await Promise.all(
    keys.map((k) => {
      const job = jobs[k];
      return isolateDetailed(job.module, job.fn, job.fallback, job.timeoutMs ?? 4000);
    }),
  );
  const data = {} as T;
  keys.forEach((k, i) => {
    data[k] = results[i]!.data as T[typeof k];
  });
  return { data, report: results };
}

export const APP_VERSION = "50gram/1.1.0";
export const MODULE_BUS = "isolated-v1";
