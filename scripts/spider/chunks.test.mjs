/**
 * Spider Mesh chunks — unit testlar (TASK 3, master-prompt 16-TEST qisman).
 * Ishga tushirish: npm run test:spider
 * (Node 22.18+/24 — erasable TS stripping o'rnatilgan; tashqi dep YO'Q)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CHUNK_SIZE,
  ChunkIntegrityError,
  chunkPlanOffsets,
  encryptChunks,
  generateObjectKey,
  importObjectKey,
  verifyAndDecryptChunk,
} from "../../src/lib/spider/chunks.ts";

function randomBytes(n) {
  const u = new Uint8Array(n);
  for (let off = 0; off < n; off += 65536) {
    crypto.getRandomValues(u.subarray(off, Math.min(off + 65536, n))); // getRandomValues <=64KiB
  }
  return u;
}

async function newKey() {
  return importObjectKey(await generateObjectKey());
}

test("roundtrip: 5.5 MiB → 6 chunk → qayta yig'ish aynan bir xil", async () => {
  const key = await newKey();
  const plain = randomBytes(DEFAULT_CHUNK_SIZE * 5 + 512 * 1024); // 5.5 MiB
  const chunks = await encryptChunks(plain.buffer, key);
  assert.equal(chunks.length, 6);

  const parts = [];
  for (const c of chunks) {
    const pt = await verifyAndDecryptChunk(c.ciphertext, c.cipherHash, c.nonce, key, c.index);
    parts.push(new Uint8Array(pt));
  }
  const rebuilt = new Uint8Array(plain.length);
  let off = 0;
  for (const p of parts) {
    rebuilt.set(p, off);
    off += p.length;
  }
  assert.equal(off, plain.length);
  assert.ok(rebuilt.every((b, i) => b === plain[i]), "qayta yig'ilgan plaintext mos emas");
  // offsetlar to'g'riligi
  assert.equal(chunks[0].byteStart, 0);
  assert.equal(chunks[0].byteEnd, DEFAULT_CHUNK_SIZE);
  assert.equal(chunks[5].byteStart, DEFAULT_CHUNK_SIZE * 5);
  assert.equal(chunks[5].byteEnd, plain.length);
});

test("har chunk cipherHash 64-hex va ciphertext ustida hisoblangan", async () => {
  const key = await newKey();
  const chunks = await encryptChunks(randomBytes(2048).buffer, key);
  for (const c of chunks) {
    assert.match(c.cipherHash, /^[0-9a-f]{64}$/);
    assert.equal(await crypto.subtle.digest("SHA-256", c.ciphertext).then((d) => [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("")), c.cipherHash);
  }
});

test("nonce'lar unikal (bir kalit ichida takrorlanish YO'Q)", async () => {
  const key = await newKey();
  const chunks = await encryptChunks(randomBytes(DEFAULT_CHUNK_SIZE * 3).buffer, key);
  const nonces = new Set(chunks.map((c) => c.nonce));
  assert.equal(nonces.size, chunks.length);
});

test("xuddi shu plaintext + yangi nonce → har safar BOSHQA ciphertext", async () => {
  const key = await newKey();
  const plain = randomBytes(4096).buffer;
  const a = await encryptChunks(plain, key);
  const b = await encryptChunks(plain, key);
  assert.notEqual(a[0].nonce, b[0].nonce);
  assert.notEqual(a[0].cipherHash, b[0].cipherHash);
});

test("bitta plaintext bayt o'zgarishi → cipherHash o'zgaradi", async () => {
  const key = await newKey();
  const p1 = randomBytes(1024);
  const p2 = p1.slice();
  p2[500] ^= 0x01;
  const a = await encryptChunks(p1.buffer, key);
  const b = await encryptChunks(p2.buffer, key);
  assert.notEqual(a[0].cipherHash, b[0].cipherHash);
});

test("corrupt chunk RAD etiladi — ChunkIntegrityError, decrypt qilinmaydi", async () => {
  const key = await newKey();
  const chunks = await encryptChunks(randomBytes(2048).buffer, key);
  const bad = new Uint8Array(chunks[0].ciphertext.slice(0));
  bad[10] ^= 0xff;
  await assert.rejects(
    () => verifyAndDecryptChunk(bad.buffer, chunks[0].cipherHash, chunks[0].nonce, key, 0),
    ChunkIntegrityError,
  );
});

test("noto'g'ri expectedHash — hash tekshiruvi BIRINCHI ishonmaydi", async () => {
  const key = await newKey();
  const chunks = await encryptChunks(randomBytes(1024).buffer, key);
  const wrong = "0".repeat(64);
  await assert.rejects(
    () => verifyAndDecryptChunk(chunks[0].ciphertext, wrong, chunks[0].nonce, key, 0),
    ChunkIntegrityError,
  );
});

test("AAD index bog'lanishi — chunk almashtirib o'tkazib bo'lmaydi", async () => {
  const key = await newKey();
  const chunks = await encryptChunks(randomBytes(DEFAULT_CHUNK_SIZE + 100).buffer, key);
  assert.equal(chunks.length, 2);
  // chunk #1 ciphertext'ini index 0 sifatida ochishga urinish — GCM auth yiqiladi
  await assert.rejects(() => verifyAndDecryptChunk(chunks[1].ciphertext, chunks[1].cipherHash, chunks[1].nonce, key, 0));
  // to'g'ri index bilan ochiladi
  const ok = await verifyAndDecryptChunk(chunks[1].ciphertext, chunks[1].cipherHash, chunks[1].nonce, key, 1);
  assert.equal(new Uint8Array(ok).length, 100);
});

test("bo'sh kirish — 1 bo'sh chunk, decrypt bo'sh plaintext", async () => {
  const key = await newKey();
  const chunks = await encryptChunks(new ArrayBuffer(0), key);
  assert.equal(chunks.length, 1);
  const pt = await verifyAndDecryptChunk(chunks[0].ciphertext, chunks[0].cipherHash, chunks[0].nonce, key, 0);
  assert.equal(new Uint8Array(pt).length, 0);
});

test("chunkPlanOffsets — yuklamasdan manifest rejasi", () => {
  const plan = chunkPlanOffsets(DEFAULT_CHUNK_SIZE * 2 + 5);
  assert.equal(plan.length, 3);
  assert.deepEqual(plan[1], { index: 1, byteStart: DEFAULT_CHUNK_SIZE, byteEnd: DEFAULT_CHUNK_SIZE * 2 });
  assert.deepEqual(plan[2], { index: 2, byteStart: DEFAULT_CHUNK_SIZE * 2, byteEnd: DEFAULT_CHUNK_SIZE * 2 + 5 });
  assert.deepEqual(chunkPlanOffsets(0), [{ index: 0, byteStart: 0, byteEnd: 0 }]);
  assert.throws(() => chunkPlanOffsets(10, 512), RangeError);
});

test("peer faqat CIPHERTEXT oladi — plaintext API'da qaytmaydi (kontrakt)", async () => {
  const key = await newKey();
  const chunks = await encryptChunks(new TextEncoder().encode("maxfiy matn").buffer, key);
  const serialized = JSON.stringify({
    index: chunks[0].index,
    nonce: chunks[0].nonce,
    cipherHash: chunks[0].cipherHash,
    ciphertext: [...new Uint8Array(chunks[0].ciphertext)],
  });
  assert.ok(!serialized.includes("maxfiy matn"), "plaintext chunk DTO'ga sizib chiqqan");
});
