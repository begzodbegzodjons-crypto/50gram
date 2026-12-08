"use client";

/**
 * TASK 10 (perf/system-wide-speed-fix) — media yuklash qoidalari.
 *
 * 1MB dan katta fayl (va HAMMASA video) hech qachon Worker POST body'siga
 * kirmaydi — faqat R2 presigned PUT (to'g'ridan-to'g'ri R2'ga). Presign
 * ishlamasa: kichik rasm (<1MB) Worker fallback'iga mumkin, katta fayl —
 * XATO (retry bilan), chunki Worker xotirasiga 100MB yuk kelishi
 * CPU-limit (1102) va OOM xatolariga olib kelardi.
 */

const WORKER_BODY_LIMIT = 1_000_000; // 1MB

export type UploadResult = { url: string; publicUrl: string; key: string };

/** Presign + R2'ga to'g'ridan-to'g'ri PUT (har qanday hajm uchun xavfsiz yo'l). */
async function presignPut(file: File): Promise<UploadResult> {
  const ct = file.type || "application/octet-stream";
  const p = await fetch(`/api/media?presign=1&ct=${encodeURIComponent(ct)}&name=${encodeURIComponent(file.name || "file.bin")}`, { headers: { "accept": "application/json" } });
  if (!p.ok) throw new Error(`Presign xato (HTTP ${p.status})`);
  const pres = (await p.json()) as { key: string; url: string; publicUrl: string };
  const up = await fetch(pres.url, { method: "PUT", body: file, headers: { "Content-Type": ct } });
  if (!up.ok) throw new Error(`R2 yuklash xato (HTTP ${up.status})`);
  return { url: pres.publicUrl, publicUrl: pres.publicUrl, key: pres.key };
}

/** Kichik fayl uchun Worker POST zaxira yo'li (<1MB rasm/fayl). */
async function workerPost(file: File): Promise<string> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch("/api/media", { method: "POST", body: fd });
  if (!res.ok) throw new Error("Yuklash xato (worker)");
  const j = (await res.json()) as { url: string };
  return j.url;
}

/**
 * Umumiy yuklash funksiyasi (chat, feed, reels bir xil qoidalar):
 *   • video — FAQAT R2 presign; presign yo'q bo'lsa aniq xato;
 *   • >1MB — FAQAT R2 presign;
 *   • <1MB rasm/fayl — presign, ishlamasa Worker fallback.
 */
export async function uploadMediaFile(file: File, opts: { retries?: number } = {}): Promise<string> {
  const isVideo = (file.type || "").startsWith("video");
  const big = file.size > WORKER_BODY_LIMIT;
  const retries = opts.retries ?? 2;
  let lastErr: unknown = null;
  for (let i = 0; i < retries; i++) {
    try {
      const r = await presignPut(file);
      return r.publicUrl;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 300 * (i + 1)));
    }
  }
  if (isVideo || big) {
    // 100MB video Worker xotirasiga yetib borishi taqiqlanadi — aniq xato.
    throw new Error(lastErr instanceof Error ? lastErr.message : "Video katta fayllar faqat to'g'ridan-to'g'ri R2'ga yuklanadi — qayta urinib ko'ring");
  }
  return workerPost(file);
}
