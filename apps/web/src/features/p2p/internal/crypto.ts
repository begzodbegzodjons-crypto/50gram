/**
 * P2P kriptografiya primitives. Tashqi kripto kutubxonalari ishlatilmaydi:
 * faqat Web Crypto API va standart base64/base64url kodlash.
 */

export interface EcPublicJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
}

export interface EcPrivateJwk extends EcPublicJwk {
  d: string;
}

export interface IdentityKeyMaterial {
  publicKeyJwk: EcPublicJwk;
  ecdsaPrivate: CryptoKey;
  ecdsaPublic: CryptoKey;
  ecdhPrivate: CryptoKey;
  ecdhPublic: CryptoKey;
}

export interface EncryptedBytes {
  /** 12 byte IV, oddiy base64. */
  iv: string;
  /** AES-GCM ciphertext (auth tag oxirida), oddiy base64. */
  ciphertext: string;
}

const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const BASE64URL_RE = /^[A-Za-z0-9_-]*$/;
const HEX_RE = /^[0-9a-f]*$/i;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Ichki ma'lumotlar doimo ArrayBuffer ustida; TS generic farqi uchun kasting. */
export function asBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return bytes as Uint8Array<ArrayBuffer>;
}

export function utf8Encode(value: string): Uint8Array {
  return encoder.encode(value);
}

export function utf8Decode(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += step) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + step));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  if (!BASE64_RE.test(value)) throw new TypeError('Invalid base64');
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(value: string): Uint8Array {
  if (!BASE64URL_RE.test(value)) throw new TypeError('Invalid base64url');
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  return base64ToBytes(padded + '='.repeat((4 - (padded.length % 4)) % 4));
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

export function hexToBytes(value: string): Uint8Array | null {
  if (value.length % 2 !== 0 || !HEX_RE.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
    if (!Number.isFinite(byte)) return null;
    bytes[index] = byte;
  }
  return bytes;
}

/** Deterministik, tartibga bog'liq bo'lmagan JSON ketma-ketligi. */
export function canonicalize(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalize(item)).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(',')}}`;
  }
  throw new TypeError('Unsupported canonical value');
}

export async function sha256Bytes(data: Uint8Array | string): Promise<Uint8Array> {
  const bytes = typeof data === 'string' ? utf8Encode(data) : data;
  return new Uint8Array(await crypto.subtle.digest('SHA-256', asBufferSource(bytes)));
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  return bytesToHex(await sha256Bytes(data));
}

export function randomId(): string {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(16)));
}

export async function encryptBytes(key: CryptoKey, plaintext: Uint8Array): Promise<EncryptedBytes> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: asBufferSource(iv) },
    key,
    asBufferSource(plaintext),
  );
  return { iv: bytesToBase64(iv), ciphertext: bytesToBase64(new Uint8Array(encrypted)) };
}

export async function decryptBytes(key: CryptoKey, encrypted: EncryptedBytes): Promise<Uint8Array> {
  const iv = base64ToBytes(encrypted.iv);
  if (iv.length !== 12) throw new TypeError('Invalid AES-GCM iv');
  const ciphertext = base64ToBytes(encrypted.ciphertext);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: asBufferSource(iv) },
    key,
    asBufferSource(ciphertext),
  );
  return new Uint8Array(plaintext);
}

export async function encryptJson(key: CryptoKey, value: unknown): Promise<EncryptedBytes> {
  return encryptBytes(key, utf8Encode(canonicalize(value)));
}

export async function decryptJson<T>(key: CryptoKey, encrypted: EncryptedBytes): Promise<T> {
  const plaintext = await decryptBytes(key, encrypted);
  return JSON.parse(utf8Decode(plaintext)) as T;
}

export function toEcPublicJwk(value: JsonWebKey | null | undefined): EcPublicJwk | null {
  if (!value || value.kty !== 'EC' || value.crv !== 'P-256') return null;
  if (typeof value.x !== 'string' || typeof value.y !== 'string') return null;
  if (!value.x || !value.y) return null;
  return { kty: 'EC', crv: 'P-256', x: value.x, y: value.y };
}

function toEcPrivateJwk(value: JsonWebKey): EcPrivateJwk | null {
  const publicPart = toEcPublicJwk(value);
  if (!publicPart || typeof value.d !== 'string' || !value.d) return null;
  return { ...publicPart, d: value.d };
}

export function sameEcPublicJwk(a: EcPublicJwk | null, b: EcPublicJwk | null): boolean {
  return a !== null && b !== null && a.x === b.x && a.y === b.y && a.crv === b.crv;
}

const ECDSA_PARAMS: EcKeyGenParams = { name: 'ECDSA', namedCurve: 'P-256' };
const ECDH_PARAMS: EcKeyGenParams = { name: 'ECDH', namedCurve: 'P-256' };
const SIGN_PARAMS: EcdsaParams = { name: 'ECDSA', hash: 'SHA-256' };

/**
 * Bitta P-256 kalit materialidan ECDSA (imzo) va ECDH (kalit almashish)
 * kalitlari olinadi. Ochiq JWK da key_ops yo'q, shuning uchun uni ikki
 * algoritm uchun ham import qilish mumkin.
 */
export async function generateIdentityKeys(): Promise<IdentityKeyMaterial> {
  const pair = await crypto.subtle.generateKey(ECDSA_PARAMS, true, ['sign', 'verify']);
  const privateJwk = toEcPrivateJwk(await crypto.subtle.exportKey('jwk', pair.privateKey));
  if (!privateJwk) throw new Error('Unable to export P-256 key material');
  const { d: _d, ...publicJwk } = privateJwk;
  void _d;
  return buildIdentityKeys(privateJwk, publicJwk);
}

async function buildIdentityKeys(privateJwk: EcPrivateJwk, publicJwk: EcPublicJwk): Promise<IdentityKeyMaterial> {
  const ecdsaPrivate = await crypto.subtle.importKey('jwk', privateJwk, ECDSA_PARAMS, false, ['sign']);
  const ecdsaPublic = await crypto.subtle.importKey('jwk', publicJwk, ECDSA_PARAMS, true, ['verify']);
  const ecdhPrivate = await crypto.subtle.importKey('jwk', privateJwk, ECDH_PARAMS, false, ['deriveBits']);
  const ecdhPublic = await crypto.subtle.importKey('jwk', publicJwk, ECDH_PARAMS, true, []);
  return { publicKeyJwk: publicJwk, ecdsaPrivate, ecdsaPublic, ecdhPrivate, ecdhPublic };
}

export async function importVerificationKey(jwk: JsonWebKey | EcPublicJwk): Promise<CryptoKey> {
  const publicJwk = toEcPublicJwk(jwk);
  if (!publicJwk) throw new TypeError('Invalid P-256 public key');
  return crypto.subtle.importKey('jwk', publicJwk, ECDSA_PARAMS, true, ['verify']);
}

async function importEcdhPublicKey(jwk: JsonWebKey | EcPublicJwk): Promise<CryptoKey> {
  const publicJwk = toEcPublicJwk(jwk);
  if (!publicJwk) throw new TypeError('Invalid P-256 public key');
  return crypto.subtle.importKey('jwk', publicJwk, ECDH_PARAMS, true, []);
}

export async function signCanonical(privateKey: CryptoKey, canonical: string): Promise<string> {
  const signature = await crypto.subtle.sign(SIGN_PARAMS, privateKey, asBufferSource(utf8Encode(canonical)));
  return bytesToBase64Url(new Uint8Array(signature));
}

export async function verifyCanonical(publicKey: CryptoKey, canonical: string, signature: string): Promise<boolean> {
  try {
    return await crypto.subtle.verify(
      SIGN_PARAMS,
      publicKey,
      asBufferSource(base64UrlToBytes(signature)),
      asBufferSource(utf8Encode(canonical)),
    );
  } catch {
    return false;
  }
}

export async function ecdhSharedBits(privateKey: CryptoKey, publicJwk: JsonWebKey | EcPublicJwk): Promise<Uint8Array> {
  const publicKey = await importEcdhPublicKey(publicJwk);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256);
  return new Uint8Array(bits);
}

async function hkdfBase(secret: CryptoKey | Uint8Array): Promise<CryptoKey> {
  if (secret instanceof Uint8Array) {
    return crypto.subtle.importKey('raw', asBufferSource(secret), 'HKDF', false, ['deriveBits', 'deriveKey']);
  }
  return secret;
}

/** HKDF-SHA256: salt = SHA256(scope), info = scope ga bog'langan konstanta. */
export async function hkdfBits(secret: CryptoKey | Uint8Array, scope: string): Promise<Uint8Array> {
  const base = await hkdfBase(secret);
  const salt = await sha256Bytes(`50gram/p2p/v1/salt/${scope}`);
  const info = utf8Encode(`50gram/p2p/v1/info/${scope}`);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: asBufferSource(salt), info: asBufferSource(info) },
    base,
    256,
  );
  return new Uint8Array(bits);
}

export async function hkdfKey(
  secret: CryptoKey | Uint8Array,
  scope: string,
  usages: KeyUsage[] = ['encrypt', 'decrypt'],
): Promise<CryptoKey> {
  const raw = await hkdfBits(secret, scope);
  return crypto.subtle.importKey('raw', asBufferSource(raw), { name: 'AES-GCM', length: 256 }, false, usages);
}

export interface MasterKeyMaterial {
  /** O'qib bo'lmaydigan AES-GCM master kalit (struktura klonlash orqali IDB da saqlanadi). */
  key: CryptoKey;
  /** Xuddi shu materialdan olingan HKDF asosi; faqat keltirib chiqarish uchun. */
  derivationKey: CryptoKey;
}

export async function generateMasterKey(): Promise<MasterKeyMaterial> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey(
    'raw',
    asBufferSource(raw),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const derivationKey = await crypto.subtle.importKey('raw', asBufferSource(raw), 'HKDF', false, ['deriveBits']);
  return { key, derivationKey };
}
