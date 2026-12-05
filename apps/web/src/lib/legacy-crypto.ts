/**
 * Eski (nuri) ilovaning xabar shifrlash sxemasi bilan to'liq mos keladigan kripto.
 * Kalit: PBKDF2(`${keyMaterial}::nuri-room-${chatId}`, `nuri-salt-${chatId}-2026`,
 * 10000 iteratsiya, SHA-256) -> AES-256-GCM. Hech qanday yangi sxema qo'shilmaydi:
 * eski xabarlar o'qilishi va yangi xabarlar eski ilovada ochilishi shart.
 */

const PBKDF2_ITERATIONS = 10_000;
const IV_BYTES = 12;
const DEVICE_KEY_STORAGE = 'nuri_local_aes_key_v1';
const UNREADABLE_PREFIX = 'Shifrlangan xabar ochilmadi: ';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

function unreadable(ciphertext: string): string {
  return `${UNREADABLE_PREFIX}${ciphertext}`;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  // Eski ilova ba'zan URL-xavfsiz base64 ishlatgan; ikki variantni ham qabul qilamiz.
  const normalized = value.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** SubtleCrypto faqat oddiy ArrayBuffer qabul qiladi (SharedArrayBuffer emas). */
function arrayBufferOf(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

async function deriveKey(keyMaterial: string, chatId: string): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto mavjud emas');
  const material = `${keyMaterial}::nuri-room-${chatId}`;
  const base = await subtle.importKey('raw', encoder.encode(material), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: encoder.encode(`nuri-salt-${chatId}-2026`),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Ichki ochish urunishi: muvaffaqiyatsizlikda null (keyingi kalitga o'tish uchun). */
async function tryDecrypt(
  ciphertext: string,
  iv: string,
  keyMaterial: string,
  chatId: string,
): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const key = await deriveKey(keyMaterial, chatId);
    const plain = await subtle.decrypt(
      { name: 'AES-GCM', iv: arrayBufferOf(fromBase64(iv)) },
      key,
      arrayBufferOf(fromBase64(ciphertext)),
    );
    return decoder.decode(plain);
  } catch {
    return null;
  }
}

/** Eski xabarni ochadi. Xatolik yuz bersa, asl ciphertext'ni o'qishga yaroqli shaklda qaytaradi. */
export async function decryptLegacyMessage(
  ciphertext: string,
  iv: string,
  keyMaterial: string,
  chatId: string,
): Promise<string> {
  return (await tryDecrypt(ciphertext, iv, keyMaterial, chatId)) ?? unreadable(ciphertext);
}

/**
 * Juda eski xabarlar uchun qurilmada saqlangan kalit bilan ochish.
 * `legacyKey` yo'q bo'lganda ishlatiladi; hech qachon istisno tashlamaydi.
 */
export async function decryptLegacyMessageWithDeviceKey(
  ciphertext: string,
  iv: string,
  chatId: string,
): Promise<string> {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(DEVICE_KEY_STORAGE);
  } catch {
    return unreadable(ciphertext);
  }
  if (!stored) return unreadable(ciphertext);

  let keyMaterial = stored;
  try {
    const parsed: unknown = stored.startsWith('"') ? JSON.parse(stored) : stored;
    if (typeof parsed === 'string' && parsed) keyMaterial = parsed;
  } catch {
    /* kalit oddiy matn bo'lib qoladi */
  }
  return decryptLegacyMessage(ciphertext, iv, keyMaterial, chatId);
}

/**
 * Eski ilovaning ochish tartibi: avval suhbat kaliti, keyin shu qurilmaning
 * eski kaliti. Suhbat kaliti mavjud bo'lsa-da, ba'zi xabarlo boshqa kalit bilan
 * yozilgan bo'lishi mumkin — shuning uchun ikkisini ham sinab ko'ramiz.
 */
export async function decryptLegacyMessageWithFallback(
  ciphertext: string,
  iv: string,
  chatId: string,
  keyMaterial?: string | null,
): Promise<string> {
  if (keyMaterial) {
    const plain = await tryDecrypt(ciphertext, iv, keyMaterial, chatId);
    if (plain !== null) return plain;
  }
  return decryptLegacyMessageWithDeviceKey(ciphertext, iv, chatId);
}

/** Yangi matn xabarlarni eski sxema bilan shifrlaydi (ciphertext + iv). */
export async function encryptLegacyMessage(
  text: string,
  keyMaterial: string,
  chatId: string,
): Promise<{ ciphertext: string; iv: string }> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto mavjud emas');
  const key = await deriveKey(keyMaterial, chatId);
  const ivBytes = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const encrypted = await subtle.encrypt({ name: 'AES-GCM', iv: ivBytes }, key, encoder.encode(text));
  return { ciphertext: toBase64(new Uint8Array(encrypted)), iv: toBase64(ivBytes) };
}
