/** Blob'lar 64 KiB bo'laklarga bo'linadi, har bo'lak AES-GCM bilan shifrlanadi. */

import type { BlobRef, ID } from '@50gram/shared';
import { decryptBytes, decryptJson, encryptBytes, encryptJson, sha256Hex } from './crypto';
import { dbGet, dbGetAll, dbPut, isBlobRef, isStoredChunk, type StoredChunk, type StoredManifest } from './db';

export const BLOB_CHUNK_SIZE = 64 * 1024;

export interface BlobStoreOptions {
  ensureKey(scope: string, recipients?: ID[]): Promise<string>;
  getScopeKey(scope: string): Promise<CryptoKey>;
  resolveKeyById(keyId: string): Promise<CryptoKey | null>;
  announceChunk(chunk: StoredChunk): void;
  listFileRefs(): Promise<BlobRef[]>;
}

export interface BlobStore {
  putBlob(blob: Blob, name?: string): Promise<BlobRef>;
  getBlob(ref: BlobRef | string): Promise<Blob | null>;
  acceptChunk(chunk: StoredChunk): Promise<boolean>;
  getAllChunks(): Promise<StoredChunk[]>;
  getChunksForRef(refId: string): Promise<StoredChunk[]>;
}

export function blobScope(refId: string): string {
  return `blob:${refId}`;
}

function chunkHash(refId: string, index: number): string {
  return `${refId}:${index}`;
}

function isStoredManifest(value: unknown): value is StoredManifest {
  if (!value || typeof value !== 'object') return false;
  const manifest = value as Record<string, unknown>;
  return (
    typeof manifest.hash === 'string' &&
    typeof manifest.keyId === 'string' &&
    typeof manifest.iv === 'string' &&
    typeof manifest.ciphertext === 'string'
  );
}

export async function chunkSha256(refId: string, index: number): Promise<string> {
  return sha256Hex(chunkHash(refId, index));
}

export function createBlobStore(options: BlobStoreOptions): BlobStore {
  async function getAllChunks(): Promise<StoredChunk[]> {
    const stored = await dbGetAll<StoredChunk>('blobs');
    return stored.filter((item): item is StoredChunk => isStoredChunk(item));
  }

  async function resolveRef(input: BlobRef | string): Promise<BlobRef | null> {
    if (isBlobRef(input)) return input;
    const id = input.trim();
    if (id.startsWith('{')) {
      try {
        const parsed: unknown = JSON.parse(id);
        return isBlobRef(parsed) ? parsed : null;
      } catch {
        return null;
      }
    }
    const stored = await dbGet<StoredManifest>('blobs', `manifest:${id}`);
    if (stored && isStoredManifest(stored)) {
      const key = await options.resolveKeyById(stored.keyId);
      if (!key) return null;
      try {
        const ref: unknown = await decryptJson<unknown>(key, stored);
        return isBlobRef(ref) ? ref : null;
      } catch {
        return null;
      }
    }
    const refs = await options.listFileRefs();
    return refs.find((ref) => ref.id === id) ?? null;
  }

  return {
    async putBlob(blob: Blob, name?: string): Promise<BlobRef> {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const id = await sha256Hex(bytes);
      const scope = blobScope(id);
      const keyId = await options.ensureKey(scope);
      const key = await options.getScopeKey(scope);
      const chunkCount = Math.max(1, Math.ceil(bytes.length / BLOB_CHUNK_SIZE));
      for (let index = 0; index < chunkCount; index += 1) {
        const chunkBytes = bytes.subarray(index * BLOB_CHUNK_SIZE, (index + 1) * BLOB_CHUNK_SIZE);
        const encrypted = await encryptBytes(key, chunkBytes);
        const chunk: StoredChunk = {
          hash: await chunkSha256(id, index),
          refId: id,
          index,
          keyId,
          iv: encrypted.iv,
          ciphertext: encrypted.ciphertext,
          size: chunkBytes.length,
        };
        await dbPut('blobs', chunk);
        options.announceChunk(chunk);
      }
      const ref: BlobRef = {
        id,
        keyId,
        mime: blob.type || 'application/octet-stream',
        name,
        size: bytes.length,
        chunkCount,
        createdAt: new Date().toISOString(),
      };
      const manifest: StoredManifest = {
        hash: `manifest:${id}`,
        keyId,
        ...(await encryptJson(key, ref)),
      };
      await dbPut('blobs', manifest);
      return ref;
    },

    async getBlob(input: BlobRef | string): Promise<Blob | null> {
      const ref = await resolveRef(input);
      if (!ref || ref.chunkCount < 1 || !Number.isInteger(ref.chunkCount)) return null;
      const key = (await options.resolveKeyById(ref.keyId)) ?? (await options.getScopeKey(blobScope(ref.id)));
      const pieces: Uint8Array[] = [];
      let total = 0;
      for (let index = 0; index < ref.chunkCount; index += 1) {
        const chunk = await dbGet<StoredChunk>('blobs', await chunkSha256(ref.id, index));
        if (
          !chunk ||
          !isStoredChunk(chunk) ||
          chunk.refId !== ref.id ||
          chunk.index !== index ||
          chunk.keyId !== ref.keyId
        ) {
          return null;
        }
        try {
          const plain = await decryptBytes(key, chunk);
          if (plain.length !== chunk.size) return null;
          pieces.push(plain);
          total += plain.length;
        } catch {
          return null;
        }
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const piece of pieces) {
        bytes.set(piece, offset);
        offset += piece.length;
      }
      if (bytes.length !== ref.size || (await sha256Hex(bytes)) !== ref.id) return null;
      return new Blob([bytes], { type: ref.mime });
    },

    async acceptChunk(chunk: StoredChunk): Promise<boolean> {
      if (!isStoredChunk(chunk)) return false;
      try {
        await dbPut('blobs', chunk);
        return true;
      } catch {
        return false;
      }
    },

    getAllChunks,

    async getChunksForRef(refId: string): Promise<StoredChunk[]> {
      const stored = await getAllChunks();
      return stored.filter((chunk) => chunk.refId === refId);
    },
  };
}
