import { requireUser } from "@/lib/auth";
import { mediaKey, mediaUrlFor, R2_LIMITS, r2Config, r2GetStream, r2Head, r2List, r2Put, r2SignedGet, r2SignedPut } from "@/lib/r2";
import { applyPerfDebugHeaders, createPerf, logRequestDone, timed } from "@/lib/observability";
import { rateLimit, rateLimitedResponse } from "@/lib/ratelimit";
import { apiErrorByCode } from "@/lib/api-error";

function perfRes(perf: ReturnType<typeof createPerf>, req: Request, res: Response): Response {
  logRequestDone(perf, res.status);
  const h = new Headers(res.headers);
  h.set("x-request-id", perf.requestId);
  const res2 = new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  // TASK 11: PERF_DEBUG=1 + owner kaliti — x-perf-* sarlavhalari
  return applyPerfDebugHeaders(res2, perf, req);
}

export const dynamic = "force-dynamic";

/** Media yuklash / olish — Cloudflare R2 (mavjud bucketlarga, eski fayllar saqlanadi). */
export async function GET(req: Request) {
  const perf = createPerf(req);
  try {
  const me = await timed(perf, "auth", () => requireUser());
  const url = new URL(req.url);
  const cfg = r2Config();
  if (!cfg) return Response.json({ error: "R2 sozlanmagan (server muhitida R2_* o'zgaruvchilari yo'q)" }, { status: 503 });

  const presign = url.searchParams.get("presign");
  if (presign) {
    const ct = url.searchParams.get("ct") ?? "application/octet-stream";
    const name = url.searchParams.get("name") ?? "file.bin";
    const key = mediaKey(me.id, name);
    return Response.json({ key, url: r2SignedPut(key, ct, 600), publicUrl: mediaUrlFor(key) });
  }

  const key = url.searchParams.get("get");
  if (key) {
    if (key.includes("..") || key.startsWith("/")) return apiErrorByCode("kalit noto'g'ri", "VALIDATION_ERROR");
    // Binding orqali to'g'ridan-to'g'ri oqim (R2 S3 kalitlaridan mustaqil)
    const obj = await r2GetStream(key).catch(() => null);
    if (obj) {
      return new Response(obj.body, {
        headers: { "content-type": obj.contentType ?? "application/octet-stream", "cache-control": "private, max-age=300" },
      });
    }
    // Zaxira: imzolangan havolaga yo'naltirish (S3 kalitlar sozlangan bo'lsa)
    const signed = r2SignedGet(key, 900);
    return Response.redirect(signed, 302);
  }

  if (url.searchParams.get("head")) {
    const info = await r2Head(url.searchParams.get("head")!);
    return Response.json(info);
  }

  const prefix = url.searchParams.get("prefix") ?? `media/${me.id}/`;
  const list = await timed(perf, "r2.list", () => r2List(prefix, 100));
  return perfRes(perf, req, Response.json({
    bucket: cfg.bucket,
    prefix,
    count: list.count,
    items: list.keys.map((k, i) => ({ key: k, size: list.sizes[i] ?? 0, url: mediaUrlFor(k) })),
  }));
  } catch (e) { logRequestDone(perf, 500); throw e; }
}

export async function POST(req: Request) {
  const me = await requireUser();
  const rlUp = await rateLimit(`media:${me.id}`, { limit: 40, windowSec: 60 });
  if (!rlUp.ok) return rateLimitedResponse(rlUp);
  const cfg = r2Config();
  if (!cfg) return Response.json({ error: "R2 sozlanmagan" }, { status: 503 });

  const contentType = req.headers.get("content-type") ?? "";
  let filename = "upload.bin";
  let mime = "application/octet-stream";
  let buffer: Buffer;

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return apiErrorByCode("file maydoni kerak", "VALIDATION_ERROR");
    filename = file.name || filename;
    mime = file.type || mime;
    buffer = Buffer.from(await file.arrayBuffer());
  } else {
    const body = (await req.json().catch(() => ({}))) as { filename?: string; contentType?: string; data?: string };
    filename = body.filename ?? filename;
    mime = body.contentType ?? mime;
    buffer = Buffer.from(String(body.data ?? "").replace(/^data:[^,]*,/, ""), "base64");
  }

  if (!buffer.length) return apiErrorByCode("Bo'sh fayl", "VALIDATION_ERROR");
  if (buffer.length > R2_LIMITS.maxBytes) {
    return apiErrorByCode(`Fayl juda katta (maksimal ${Math.round(R2_LIMITS.maxBytes / 1024 / 1024)} MB)`, "VALIDATION_ERROR");
  }
  if (!R2_LIMITS.allowed.test(mime)) return apiErrorByCode(`Bu turdagi fayl qabul qilinmaydi: ${mime}`, "VALIDATION_ERROR");

  const key = mediaKey(me.id, filename);
  const res = await r2Put(key, buffer, mime);
  // TASK 1 (Spider Mesh): media yuklash — ledger yozuvi YO'Q (R2 PUT manba bo'ladi)

  return Response.json({ ok: true, key, size: res.size, contentType: mime, url: mediaUrlFor(key), bucket: cfg.bucket });
}
