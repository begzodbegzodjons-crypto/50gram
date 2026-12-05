import { describe, expect, it } from 'vitest';
import {
  base64ToBytes,
  base64UrlToBytes,
  bytesToBase64Url,
  canonicalize,
  decryptJson,
  ecdhSharedBits,
  encryptJson,
  generateIdentityKeys,
  hkdfBits,
  hkdfKey,
  importVerificationKey,
  sha256Hex,
  signCanonical,
  utf8Encode,
  verifyCanonical,
} from './crypto';

async function aesKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

function tamperBase64(value: string): string {
  const bytes = base64ToBytes(value);
  bytes[0] = bytes[0] ^ 0xff;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

describe('p2p crypto', () => {
  it('shifrlash va dekodlash aylanmasi, hamda o\'zgartirishni aniqlash', async () => {
    const key = await aesKey();
    const payload = { text: 'salom', nested: { count: 2 } };
    const encrypted = await encryptJson(key, payload);
    expect(base64ToBytes(encrypted.iv)).toHaveLength(12);
    expect(await decryptJson<typeof payload>(key, encrypted)).toEqual(payload);

    const tampered = { ...encrypted, ciphertext: tamperBase64(encrypted.ciphertext) };
    await expect(decryptJson(key, tampered)).rejects.toBeDefined();
  });

  it('kanonik yozuv imzosini tasdiqlaydi va o\'zgartirilganini rad etadi', async () => {
    const author = await generateIdentityKeys();
    const other = await generateIdentityKeys();
    const fields = { id: 'rec-1', lamport: 3, type: 'message', scope: 'chat-1' };
    const canonical = canonicalize(fields);
    expect(canonical).toBe(canonicalize({ scope: 'chat-1', type: 'message', lamport: 3, id: 'rec-1' }));

    const signature = await signCanonical(author.ecdsaPrivate, canonical);
    const verifier = await importVerificationKey(author.publicKeyJwk);
    expect(await verifyCanonical(verifier, canonical, signature)).toBe(true);
    expect(await verifyCanonical(verifier, canonicalize({ ...fields, lamport: 4 }), signature)).toBe(false);

    const otherVerifier = await importVerificationKey(other.publicKeyJwk);
    expect(await verifyCanonical(otherVerifier, canonical, signature)).toBe(false);
    expect(await verifyCanonical(verifier, canonical, `${signature.slice(0, -2)}AA`)).toBe(false);
  });

  it('ECDH va HKDF ikkala tomon uchun bir xil kalit beradi', async () => {
    const alice = await generateIdentityKeys();
    const bob = await generateIdentityKeys();
    const aliceBits = await ecdhSharedBits(alice.ecdhPrivate, bob.publicKeyJwk);
    const bobBits = await ecdhSharedBits(bob.ecdhPrivate, alice.publicKeyJwk);
    expect(bytesToBase64Url(aliceBits)).toBe(bytesToBase64Url(bobBits));

    const aliceKey = await hkdfKey(aliceBits, 'chat-1');
    const bobKey = await hkdfKey(bobBits, 'chat-1');
    const encrypted = await encryptJson(aliceKey, { ok: true });
    expect(await decryptJson(bobKey, encrypted)).toEqual({ ok: true });

    const otherScope = await hkdfBits(aliceBits, 'chat-2');
    expect(bytesToBase64Url(otherScope)).not.toBe(bytesToBase64Url(await hkdfBits(aliceBits, 'chat-1')));
  });

  it('base64url, SHA-256 va deterministik seriyalashtirish', async () => {
    const bytes = utf8Encode('50gram');
    expect(utf8Encode(new TextDecoder().decode(base64UrlToBytes(bytesToBase64Url(bytes))))).toEqual(bytes);
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(canonicalize([1, 'b', null, { z: 1, a: 2 }])).toBe('[1,"b",null,{"a":2,"z":1}]');
  });
});
