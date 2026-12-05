import { createHash, pbkdf2 as _pbkdf2, randomBytes, timingSafeEqual } from "node:crypto";

export function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function shortHash(input: string, len = 12): string {
  return sha256(input).slice(0, len);
}

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = randomBytes(16);
    _pbkdf2(password, salt, 120000, 64, "sha256", (err, key) => {
      if (err) return reject(err);
      resolve(`pbkdf2$${salt.toString("base64")}$${(key as Buffer).toString("base64")}`);
    });
  });
}

export function verifyPassword(password: string, stored: string): Promise<boolean> {
  return new Promise((resolve) => {
    const parts = stored.split("$");
    if (parts.length !== 3) return resolve(false);
    const salt = Buffer.from(parts[1], "base64");
    const expected = Buffer.from(parts[2], "base64");
    _pbkdf2(password, salt, 120000, 64, "sha256", (err, key) => {
      if (err) return resolve(false);
      const actual = key as Buffer;
      resolve(actual.length === expected.length && timingSafeEqual(actual, expected));
    });
  });
}

/** Deterministik kanonik JSON — ledger hashlari barqaror bo'lishi uchun. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(",")}}`;
}

export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}
