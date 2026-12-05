import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function shortHash(input: string, len = 12): string {
  return sha256(input).slice(0, len);
}

const PBKDF2_ITER = 60_000;

async function derive(password: string, salt: Uint8Array): Promise<string> {
  const subtle = (globalThis.crypto as Crypto).subtle;
  const key = await subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await subtle.deriveBits(
    { name: "PBKDF2", salt: salt as unknown as BufferSource, iterations: PBKDF2_ITER, hash: "SHA-256" },
    key,
    512,
  );
  return Buffer.from(new Uint8Array(bits)).toString("base64");
}

/** WebCrypto PBKDF2-SHA256 — Node va Cloudflare Workers'da bir xil ishlaydi. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(password, new Uint8Array(salt));
  return `pbkdf2$${salt.toString("base64")}$${hash}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = String(stored ?? "").split("$");
  if (parts.length !== 3) return false;
  try {
    const salt = Buffer.from(parts[1]!, "base64");
    const hash = await derive(password, new Uint8Array(salt));
    const a = Buffer.from(hash);
    const b = Buffer.from(parts[2]!, "base64");
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(",")}}`;
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * 26 belgili, vaqt bo'yicha tartiblanadigan ID (ULID uslubida).
 * Eski TiDB sxemasi id ustunlarini CHAR(26) sifatida saqlaydi — shuning uchun UUID(36) emas, 26 belgi.
 */
export function newId(): string {
  let t = Date.now();
  let time = "";
  for (let i = 0; i < 10; i++) {
    time = CROCKFORD[t % 32]! + time;
    t = Math.floor(t / 32);
  }
  const rnd = randomBytes(16);
  let rand = "";
  for (let i = 0; i < 16; i++) rand += CROCKFORD[rnd[i]! % 32];
  return time + rand;
}

export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}
