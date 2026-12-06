import { newId } from "@/lib/crypto";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { retry, withTimeout } from "@/lib/timeout";

/**
 * Cloudflare R2 (S3-mos) media ombori — SigV4 imzo bilan.
 * Mavjud bucketlarga (50gram-files, messenger-media, 50gram) faqat YANGI obyektlar
 * yoziladi; eski fayllar o'chirilmaydi va media_url havolalari saqlanadi.
 *
 * Muhit: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET,
 *        R2_PUBLIC_BASE_URL (ixtiyoriy — ochiq domen bo'lsa)
 */

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
  publicBaseUrl: string | null;
};

export function r2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID ?? "";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID ?? "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY ?? "";
  if (!accountId || !accessKeyId || !secretAccessKey) return null;
  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket: process.env.R2_BUCKET ?? "messenger-media",
    endpoint: process.env.R2_ENDPOINT ?? `https://${accountId}.r2.cloudflarestorage.com`,
    publicBaseUrl: process.env.R2_PUBLIC_BASE_URL ?? null,
  };
}

const REGION = "auto";
const SERVICE = "s3";

/* ------------------------------------------------------------------
 * MEDIA BINDING qatlami (R2 kalitlaridan mustaqil):
 * Worker'da r2_buckets MEDIA binding orqali to'g'ridan-to'g'ri o'qish/yozish.
 * Imzo yo'q, tezroq va R2 S3 kalitlarini rotatsiya qilishga to'sqin bo'lmaydi.
 * ------------------------------------------------------------------ */

type MediaObject = {
  body: ReadableStream;
  size: number;
  contentType: string | null;
};

type MediaBucket = {
  get(key: string): Promise<{ body: ReadableStream; size: number; httpMetadata?: { contentType?: string } } | null>;
  put(key: string, value: ArrayBuffer | Uint8Array | ReadableStream | string, opts?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  head(key: string): Promise<{ size: number; httpMetadata?: { contentType?: string } } | null>;
  list(opts?: { prefix?: string; limit?: number }): Promise<{ objects: { key: string; size: number }[]; truncated: boolean }>;
};

/** Workers'da MEDIA binding'ni qaytaradi (build'da / lokal dev'da null). */
function mediaBinding(): MediaBucket | null {
  try {
    const env = (getCloudflareContext() as unknown as { env?: { MEDIA?: MediaBucket } } | null)?.env;
    return env?.MEDIA ?? null;
  } catch {
    return null;
  }
}

/** Obyektni to'g'ridan-to'g'ri oqim sifatida o'qish (binding yo'q bo'lsa null). */
export async function r2GetStream(key: string): Promise<MediaObject | null> {
  const b = mediaBinding();
  if (!b) return null;
  const obj = await b.get(key);
  if (!obj) return null;
  return { body: obj.body, size: obj.size, contentType: obj.httpMetadata?.contentType ?? "application/octet-stream" };
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function signingKey(secret: string, dateStamp: string) {
  const kDate = hmac(`AWS4${secret}`, dateStamp);
  const kRegion = hmac(kDate, REGION);
  const kService = hmac(kRegion, SERVICE);
  return hmac(kService, "aws4_request");
}

function sha256hex(data: string | Buffer) {
  return createHash("sha256").update(data).digest("hex");
}

function amzDate(now = new Date()) {
  return {
    amzdate: now.toISOString().replace(/[:-]|\.\d{3}/g, ""),
    datestamp: now.toISOString().slice(0, 10).replace(/-/g, ""),
  };
}

function encodePath(path: string) {
  return path
    .split("/")
    .map((s) => encodeURIComponent(s).replace(/%2F/gi, "/"))
    .join("/");
}

type Signed = { url: string; headers: Record<string, string> };

function signRequest(
  cfg: R2Config,
  method: string,
  path: string,
  query: Record<string, string>,
  payload: Buffer | string,
  extraHeaders: Record<string, string> = {},
): Signed {
  const host = new URL(cfg.endpoint).host;
  const { amzdate, datestamp } = amzDate();
  const payloadHash = sha256hex(payload);
  const canonicalUri = encodePath(path);
  const qs = Object.keys(query)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(query[k]!)}`)
    .join("&");

  const headers: Record<string, string> = {
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzdate,
    ...extraHeaders,
  };
  const canonicalHeaders = Object.keys(headers)
    .sort()
    .map((k) => `${k.toLowerCase()}:${String(headers[k]).trim()}\n`)
    .join("");
  const signedHeaders = Object.keys(headers)
    .sort()
    .map((k) => k.toLowerCase())
    .join(";");

  const canonicalRequest = [method, canonicalUri, qs, canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const credentialScope = `${datestamp}/${REGION}/${SERVICE}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzdate, credentialScope, sha256hex(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(cfg.secretAccessKey, datestamp)).update(stringToSign).digest("hex");

  headers.Authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  delete (headers as Record<string, string>).host;

  return { url: `${cfg.endpoint}${canonicalUri}${qs ? `?${qs}` : ""}`, headers };
}

export async function r2Put(key: string, body: Buffer, contentType: string) {
  const b = mediaBinding();
  if (b) {
    await b.put(key, new Uint8Array(body), { httpMetadata: { contentType } });
    return { key, etag: null, size: body.length, contentType };
  }
  const cfg = r2Config();
  if (!cfg) throw new Error("R2 sozlanmagan (R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY)");
  const { url, headers } = signRequest(cfg, "PUT", `/${cfg.bucket}/${key}`, {}, body, {
    "content-type": contentType,
    "content-length": String(body.length),
  });
  const res = await withTimeout(retry(() => fetch(url, { method: "PUT", headers, body: new Uint8Array(body) }), { attempts: 2, label: "r2.put" }), 8000, "r2.put");
  if (!res.ok) throw new Error(`R2 PUT ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return { key, etag: res.headers.get("etag"), size: body.length, contentType };
}

export async function r2List(prefix = "", maxKeys = 100) {
  const b = mediaBinding();
  if (b) {
    const res = await b.list({ prefix, limit: maxKeys });
    return {
      keys: res.objects.map((o) => o.key),
      sizes: res.objects.map((o) => o.size),
      count: res.objects.length,
      truncated: res.truncated,
    };
  }
  const cfg = r2Config();
  if (!cfg) throw new Error("R2 sozlanmagan");
  const query: Record<string, string> = { "list-type": "2", "max-keys": String(maxKeys) };
  if (prefix) query.prefix = prefix;
  const { url, headers } = signRequest(cfg, "GET", `/${cfg.bucket}`, query, "");
  const res = await withTimeout(retry(() => fetch(url, { headers }), { attempts: 2, label: "r2.list" }), 5000, "r2.list");
  const text = await res.text();
  if (!res.ok) throw new Error(`R2 LIST ${res.status}: ${text.slice(0, 200)}`);
  const keys = Array.from(text.matchAll(/<Key>([^<]+)<\/Key>/g)).map((m) => m[1]!);
  const sizes = Array.from(text.matchAll(/<Size>(\d+)<\/Size>/g)).map((m) => Number(m[1]));
  return { keys, sizes, count: keys.length, truncated: text.includes("<IsTruncated>true</IsTruncated>") };
}

export async function r2Head(key: string) {
  const b = mediaBinding();
  if (b) {
    const o = await b.head(key);
    return { exists: Boolean(o), size: o?.size ?? 0, contentType: o?.httpMetadata?.contentType ?? null };
  }
  const cfg = r2Config();
  if (!cfg) throw new Error("R2 sozlanmagan");
  const { url, headers } = signRequest(cfg, "HEAD", `/${cfg.bucket}/${key}`, {}, "");
  const res = await withTimeout(retry(() => fetch(url, { method: "HEAD", headers }), { attempts: 2, label: "r2.head" }), 4000, "r2.head");
  return { exists: res.ok, size: Number(res.headers.get("content-length") ?? 0), contentType: res.headers.get("content-type") };
}

/** Yuklash uchun imzolangan PUT havolasi — klient to'g'ridan-to'g'ri R2'ga yozadi (Worker orqali o'tmaydi). */
export function r2SignedPut(key: string, contentType: string, ttlSec = 600) {
  const cfg = r2Config();
  if (!cfg) throw new Error("R2 sozlanmagan");
  const { amzdate, datestamp } = amzDate();
  const host = new URL(cfg.endpoint).host;
  const canonicalUri = encodePath(`/${cfg.bucket}/${key}`);
  const credentialScope = `${datestamp}/${REGION}/${SERVICE}/aws4_request`;
  const query: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${cfg.accessKeyId}/${credentialScope}`,
    "X-Amz-Date": amzdate,
    "X-Amz-Expires": String(ttlSec),
    "X-Amz-SignedHeaders": "content-type;host",
  };
  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\n`;
  const signedHeaders = "content-type;host";
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(query[k]!)}`)
    .join("&");
  const canonicalRequest = ["PUT", canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzdate, credentialScope, sha256hex(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(cfg.secretAccessKey, datestamp)).update(stringToSign).digest("hex");
  return `${cfg.endpoint}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** Obyektga vaqtincha imzolangan havola (maxfiy bucket uchun). */
export function r2SignedGet(key: string, ttlSec = 900) {
  const cfg = r2Config();
  if (!cfg) throw new Error("R2 sozlanmagan");
  const { amzdate, datestamp } = amzDate();
  const host = new URL(cfg.endpoint).host;
  const canonicalUri = encodePath(`/${cfg.bucket}/${key}`);
  const credentialScope = `${datestamp}/${REGION}/${SERVICE}/aws4_request`;
  const query: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${cfg.accessKeyId}/${credentialScope}`,
    "X-Amz-Date": amzdate,
    "X-Amz-Expires": String(ttlSec),
    "X-Amz-SignedHeaders": "host",
  };
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(query[k]!)}`)
    .join("&");
  const canonicalRequest = ["GET", canonicalUri, canonicalQuery, `host:${host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzdate, credentialScope, sha256hex(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(cfg.secretAccessKey, datestamp)).update(stringToSign).digest("hex");
  return `${cfg.endpoint}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** Mijozga beriladigan media havolasi. */
export function mediaUrlFor(key: string) {
  const cfg = r2Config();
  if (cfg?.publicBaseUrl) return `${cfg.publicBaseUrl.replace(/\/$/, "")}/${key}`;
  return `/api/media?get=${encodeURIComponent(key)}`;
}

export function mediaKey(userId: string, filename: string) {
  const ext = (filename.split(".").pop() ?? "bin").replace(/[^a-z0-9]/gi, "").slice(0, 5) || "bin";
  return `media/${userId}/${Date.now()}-${newId().slice(0, 8)}.${ext.toLowerCase()}`;
}

export const R2_LIMITS = { maxBytes: 25 * 1024 * 1024, allowed: /^image\/|^video\/|^audio\/|application\/pdf$/ };
