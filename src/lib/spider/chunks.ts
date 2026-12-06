/**
 * Spider Mesh — shifrlangan chunking (TASK 3).
 *
 * Qoidalar (master-prompt):
 *  • Fayl/rasm: 1 MiB chunk; video: 2–4 MiB (media packaging tanlaydi).
 *  • AES-256-GCM — HAR chunk uchun yangi nonce (96-bit, tasodifiy).
 *  • cipherHash = SHA-256 (CIPHERTEXT ustida) — yuklab olinganda tekshiriladi.
 *  • Hash tasdiqlanmaguncha chunk DECRYPT qilinmaydi va decoder'ga berilmaydi.
 *  • AAD (additional data) = 4-baytli chunk index — chunk almashtirish/qayta
 *    tartiblash hujumlarini bog'laydi.
 *  • Object key URL'larda ko'rinmaydi — faqat /api/storage/... yo'llari.
 *
 * Diqqat: katta videolar Worker xotirasiga to'liq yuklanmaydi — ular MIJOZDA
 * (yoki mavjud media pipeline'da) chunklanadi; bu modul manifest va kichik/
 * o'rtacha fayllar uchun. `chunkPlanOffsets` oflayn rejani hisoblaydi.
 *
 * Faqat Web Crypto (Workers + Node 18+) — node:crypto bog'liqligi yo'q.
 */

export const DEFAULT_CHUNK_SIZE = 1024 * 1024; // 1 MiB — fayl va rasmlar
export const VIDEO_CHUNK_SIZE = 2 * 1024 * 1024; // 2 MiB — video segment (2–4 MiB oralig'i)
export const MAX_VIDEO_CHUNK_SIZE = 4 * 1024 * 1024;

const NONCE_BYTES = 12; // AES-GCM standart 96-bit IV
const INDEX_AAD_BYTES = 4;

/** Chunk yaxlitligi buzilganida otiladigan xato (decoder'ga hech narsa bermaymiz). */
export class ChunkIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChunkIntegrityError";
  }
}

export type EncryptedChunk = {
  index: number;
  byteStart: number;
  /** EKSKLUZIV oxirgi offset (plaintext chegarasi). */
  byteEnd: number;
  /** base64, har chunk uchun yangi — bir kalit bilan hech qachon takrorlanmaydi. */
  nonce: string;
  /** SHA-256 hex, CIPHERTEXT ustida. */
  cipherHash: string;
  ciphertext: ArrayBuffer;
};

/** Tasodifiy 256-bit object key (obyekt boshiga BIR marta, mijozda yaratiladi). */
export async function generateObjectKey(): Promise<ArrayBuffer> {
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  return raw.buffer as ArrayBuffer;
}

/** Raw key bytes → ishlatiladigan AES-GCM kaliti (extractable=false). */
export async function importObjectKey(raw: ArrayBuffer): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

function indexAad(index: number): Uint8Array<ArrayBuffer> {
  const aad = new Uint8Array(INDEX_AAD_BYTES);
  new DataView(aad.buffer).setUint32(0, index, false);
  return aad;
}

function bytesToB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** SHA-256 hex — ciphertext yaxlitligi uchun (Workers + Node Web Crypto). */
export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Doimiy vaqtli hex solishtirish — hash tekshiruvi timing leak'siz. */
export function hashesEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Butun plaintext (ArrayBuffer) → shifrlangan chunklar ro'yxati.
 * Har chunk: yangi nonce + AAD(index) bilan AES-256-GCM; cipherHash ciphertext ustida.
 */
export async function encryptChunks(
  input: ArrayBuffer,
  key: CryptoKey,
  chunkSize: number = DEFAULT_CHUNK_SIZE,
): Promise<EncryptedChunk[]> {
  if (!Number.isInteger(chunkSize) || chunkSize < 1024 || chunkSize > MAX_VIDEO_CHUNK_SIZE) {
    throw new RangeError("chunkSize 1 KiB–4 MiB oralig'ida bo'lishi kerak");
  }
  const plain = new Uint8Array(input);
  const chunks: EncryptedChunk[] = [];
  const seenNonces = new Set<string>();

  for (let index = 0, start = 0; start < plain.length || (index === 0 && plain.length === 0); index++, start += chunkSize) {
    const end = Math.min(start + chunkSize, plain.length);
    const slice = plain.subarray(start, end);

    // Yangi nonce: takrorlanishni dastur ichida ham tekshiramiz (kafolat qatlami)
    let nonceBytes = new Uint8Array(NONCE_BYTES);
    let nonceB64 = "";
    do {
      crypto.getRandomValues(nonceBytes);
      nonceB64 = bytesToB64(nonceBytes);
    } while (seenNonces.has(nonceB64));
    seenNonces.add(nonceB64);

    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonceBytes, additionalData: indexAad(index), tagLength: 128 },
      key,
      slice,
    );
    chunks.push({
      index,
      byteStart: start,
      byteEnd: end,
      nonce: nonceB64,
      cipherHash: await sha256Hex(ciphertext),
      ciphertext,
    });
    if (plain.length === 0) break; // bo'sh kirish — bitta bo'sh chunk
  }
  return chunks;
}

/**
 * Ciphertext hash'i tasdiqlangandan KEYIN decrypt qiladi.
 * Hash mos kelmasa ChunkIntegrityError — plaintext umuman yaratilmaydi.
 */
export async function verifyAndDecryptChunk(
  ciphertext: ArrayBuffer,
  expectedHash: string,
  nonce: string,
  key: CryptoKey,
  index?: number,
): Promise<ArrayBuffer> {
  const actual = await sha256Hex(ciphertext);
  if (!hashesEqual(actual, expectedHash)) {
    throw new ChunkIntegrityError(`cipher hash mos kelmadi (chunk${index !== undefined ? ` #${index}` : ""})`);
  }
  const iv = b64ToBytes(nonce);
  if (iv.length !== NONCE_BYTES) throw new ChunkIntegrityError("nonce uzunligi noto'g'ri");
  return crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: index !== undefined ? indexAad(index) : undefined, tagLength: 128 },
    key,
    ciphertext,
  );
}

/**
 * Manifest rejasi: ma'lumotni yuklamasdan oflayn offsetlarni hisoblaydi
 * (katta videolar uchun — mijoz tomonda segmentlash rejasiga).
 */
export function chunkPlanOffsets(
  byteLength: number,
  chunkSize: number = DEFAULT_CHUNK_SIZE,
): { index: number; byteStart: number; byteEnd: number }[] {
  if (!Number.isInteger(chunkSize) || chunkSize < 1024) throw new RangeError("chunkSize >= 1024 bo'lishi kerak");
  const plan: { index: number; byteStart: number; byteEnd: number }[] = [];
  for (let index = 0, start = 0; start < byteLength; index++, start += chunkSize) {
    plan.push({ index, byteStart: start, byteEnd: Math.min(start + chunkSize, byteLength) });
  }
  if (byteLength === 0) plan.push({ index: 0, byteStart: 0, byteEnd: 0 });
  return plan;
}

/** URL'da kalit ko'rinmaydi — faqat obyekt/chunk yo'li (ticket bilan ochiladi). */
export function chunkPath(objectId: string, chunkIndex: number): string {
  return `/api/storage/objects/${encodeURIComponent(objectId)}/chunks/${chunkIndex}`;
}
