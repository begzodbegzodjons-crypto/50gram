/**
 * 50gram — Web Push (VAPID) server kutubxonasi.
 *
 * Maqsad: ilova yopiq/fonda turganda ham kiruvchi qo'ng'iroq va xabar
 * bildirishnomalari tizim darajasida yetib borsin (Android Chrome, iOS PWA).
 *
 * Konventsiyalar:
 *   • WEBPUSH_PUBLIC_KEY  = base64url(65 bayt: 0x04 || x || y)  — P-256 ochiq kalit
 *   • WEBPUSH_PRIVATE_KEY = base64url(32 bayt: d)               — P-256 maxfiy kalit
 *   • VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY zaxira nomlari (eski deploy mosligi)
 *
 * 100% WebCrypto (Workers mos): ES256 JWT (RFC 7515) + aes128gcm (RFC 8291).
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { pushSubscriptions } from "@/db/schema";

/* ------------------------------------------------------------------ */
/*  base64url yordamchilari                                            */
/* ------------------------------------------------------------------ */

function b64urlDecode(s: string): Uint8Array {
  const clean = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = clean.length % 4 ? "=".repeat(4 - (clean.length % 4)) : "";
  const bin = atob(clean + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const te = new TextEncoder();

function concat(...parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  Kalitlar / sozlash                                                 */
/* ------------------------------------------------------------------ */

export function pushConfigured(): boolean {
  return Boolean(
    (process.env.WEBPUSH_PUBLIC_KEY ?? process.env.VAPID_PUBLIC_KEY) &&
      (process.env.WEBPUSH_PRIVATE_KEY ?? process.env.VAPID_PRIVATE_KEY),
  );
}

function keys(): { pub: Uint8Array; priv: Uint8Array; pubB64u: string } | null {
  const pubRaw = process.env.WEBPUSH_PUBLIC_KEY ?? process.env.VAPID_PUBLIC_KEY;
  const privRaw = process.env.WEBPUSH_PRIVATE_KEY ?? process.env.VAPID_PRIVATE_KEY;
  if (!pubRaw || !privRaw) return null;
  try {
    const pub = b64urlDecode(pubRaw.trim());
    const priv = b64urlDecode(privRaw.trim());
    if (pub.length !== 65 || priv.length !== 32) return null;
    return { pub, priv, pubB64u: b64urlEncode(pub) };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/*  HKDF (RFC 5869) — crypto.subtle orqali                             */
/* ------------------------------------------------------------------ */

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bits: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
  const bitsBuf = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource },
    key,
    bits,
  );
  return new Uint8Array(bitsBuf);
}

/* ------------------------------------------------------------------ */
/*  VAPID JWT (RFC 8292) — ES256                                       */
/* ------------------------------------------------------------------ */

const jwtCache = new Map<string, { token: string; exp: number }>();

async function vapidToken(endpoint: string): Promise<string | null> {
  const k = keys();
  if (!k) return null;
  const origin = new URL(endpoint).origin;
  const cached = jwtCache.get(origin);
  if (cached && cached.exp > Date.now() / 1000 + 600) return cached.token;

  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: b64urlEncode(k.pub.slice(1, 33)),
    y: b64urlEncode(k.pub.slice(33, 65)),
    d: b64urlEncode(k.priv),
    ext: true,
  };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const header = { typ: "JWT", alg: "ES256" };
  const exp = Math.floor(Date.now() / 1000) + 43200; // 12 soat
  const claims = {
    aud: origin,
    exp,
    sub: process.env.WEBPUSH_SUB ?? "mailto:admin@50gram.uz",
  };
  const data = `${b64urlEncode(te.encode(JSON.stringify(header)))}.${b64urlEncode(te.encode(JSON.stringify(claims)))}`;
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(data) as BufferSource);
  const token = `${data}.${b64urlEncode(new Uint8Array(sig))}`;
  jwtCache.set(origin, { token, exp });
  return token;
}

/* ------------------------------------------------------------------ */
/*  Payload shifrlash (RFC 8291 aes128gcm)                             */
/* ------------------------------------------------------------------ */

async function encryptPayload(payload: string, p256dhB64u: string, authB64u: string): Promise<Uint8Array> {
  const recvPubRaw = b64urlDecode(p256dhB64u);
  const authSecret = b64urlDecode(authB64u);

  const recvPub = await crypto.subtle.importKey("raw", recvPubRaw as BufferSource, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: recvPub }, eph.privateKey, 256));

  const salt = crypto.getRandomValues(new Uint8Array(16));

  // IKM = HKDF(salt=auth_secret, ikm=ecdh_secret, info="WebPush: info\0" || receiver_pub)
  const ikm = await hkdf(authSecret, shared, concat(te.encode("WebPush: info\0"), recvPubRaw), 256);
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 96);

  const cekKey = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["encrypt"]);
  const plaintext = concat(te.encode(payload), new Uint8Array([0x02]));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce as BufferSource, tagLength: 128 }, cekKey, plaintext as BufferSource),
  );

  // body = salt(16) || record_size(4) || idlen(1)=0 || ciphertext
  const rs = 4096;
  const body = new Uint8Array(16 + 4 + 1 + ct.length);
  body.set(salt, 0);
  body[16] = (rs >>> 24) & 0xff;
  body[17] = (rs >>> 16) & 0xff;
  body[18] = (rs >>> 8) & 0xff;
  body[19] = rs & 0xff;
  body[20] = 0;
  body.set(ct, 21);
  return body;
}

/* ------------------------------------------------------------------ */
/*  Yuborish                                                           */
/* ------------------------------------------------------------------ */

export type PushSubscriptionRow = { endpoint: string; p256dh: string | null; auth: string | null };

export type PushResult = { sent: number; dead: number; skipped: number };

export type PushPayload = Record<string, unknown> & { type: string };

export type PushOpts = { urgency?: "very-high" | "high" | "normal"; ttlSec?: number };

async function sendOne(sub: PushSubscriptionRow, payload: PushPayload, opts: PushOpts): Promise<"sent" | "dead" | "skipped"> {
  if (!sub.p256dh || !sub.auth) return "skipped";
  const k = keys();
  if (!k) return "skipped";
  try {
    const token = await vapidToken(sub.endpoint);
    if (!token) return "skipped";
    const body = await encryptPayload(JSON.stringify(payload), sub.p256dh, sub.auth);
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${token}, k=${k.pubB64u}`,
        TTL: String(opts.ttlSec ?? 60),
        Urgency: opts.urgency ?? "normal",
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "aes128gcm",
      },
      body: body as BufferSource,
    });
    if (res.status === 404 || res.status === 410) return "dead";
    return res.ok || res.status === 201 ? "sent" : "skipped";
  } catch {
    return "skipped";
  }
}

/**
 * Bir foydalanuvchining barcha qurilmalariga push yuboradi.
 * O'lik obunalarni (404/410) bazadan o'chiradi.
 */
export async function pushToUser(userId: string, payload: PushPayload, opts: PushOpts = {}): Promise<PushResult> {
  let subs: PushSubscriptionRow[] = [];
  try {
    subs = await db
      .select({ endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId))
      .limit(30);
  } catch {
    return { sent: 0, dead: 0, skipped: 0 };
  }
  if (!subs.length) return { sent: 0, dead: 0, skipped: 0 };
  let sent = 0;
  let dead = 0;
  let skipped = 0;
  const deadEndpoints: string[] = [];
  await Promise.all(
    subs.map(async (s) => {
      const r = await sendOne(s, payload, opts);
      if (r === "sent") sent++;
      else if (r === "dead") {
        dead++;
        deadEndpoints.push(s.endpoint);
      } else skipped++;
    }),
  );
  if (deadEndpoints.length) {
    try {
      await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, deadEndpoints));
    } catch {
      /* keyingi safar yana urinamiz */
    }
  }
  return { sent, dead, skipped };
}

/**
 * Bir nechta foydalanuvchiga parallel yuborish (chat fanout).
 */
export async function pushToUsers(userIds: string[], payload: PushPayload, opts: PushOpts = {}): Promise<PushResult> {
  const uniq = [...new Set(userIds)].filter(Boolean).slice(0, 200);
  const res = await Promise.all(uniq.map((id) => pushToUser(id, payload, opts)));
  return res.reduce((a, r) => ({ sent: a.sent + r.sent, dead: a.dead + r.dead, skipped: a.skipped + r.skipped }), { sent: 0, dead: 0, skipped: 0 });
}

/**
 * Response'ni blocklamasdan push yuborish (Workers waitUntil mavjud bo'lsa).
 */
export function pushLater(p: Promise<unknown>): void {
  try {
    const ctx = getCloudflareContext() as unknown as { ctx?: { waitUntil?: (p: Promise<unknown>) => void } } | null;
    if (ctx?.ctx?.waitUntil) {
      ctx.ctx.waitUntil(p.catch(() => undefined));
      return;
    }
  } catch {
    /* kontekst yo'q (lokal dev) */
  }
  void p.catch(() => undefined);
}
