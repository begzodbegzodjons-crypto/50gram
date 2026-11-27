/** Lazy IndexedDB sarmalovchi. Barcha operatsiyalar promise asosida. */

import type { BlobRef, WireRecord } from '@50gram/shared';

export const P2P_DB_NAME = '50gram-p2p-v1';
const P2P_DB_VERSION = 1;

export type P2PStoreName = 'records' | 'blobs' | 'keys' | 'meta';

export interface StoredChunk {
  /** SHA256(refId:index) — deterministik, ochiq ma'lumot emas. */
  hash: string;
  refId: string;
  index: number;
  keyId: string;
  iv: string;
  ciphertext: string;
  size: number;
}

export interface StoredManifest {
  hash: string;
  keyId: string;
  iv: string;
  ciphertext: string;
}

export interface StoredKey<T = unknown> {
  scope: string;
  value: T;
}

export interface StoredMeta<T = unknown> {
  key: string;
  value: T;
}

let databasePromise: Promise<IDBDatabase> | null = null;

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('P2P IDB request failed'));
  });
}

function transactionResult<T>(transaction: IDBTransaction, value: T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    transaction.oncomplete = () => resolve(value);
    transaction.onerror = () => reject(transaction.error ?? new Error('P2P IDB transaction failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('P2P IDB transaction aborted'));
  });
}

export function openP2PDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(P2P_DB_NAME, P2P_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('records')) {
        const records = db.createObjectStore('records', { keyPath: 'id' });
        records.createIndex('type', 'type', { unique: false });
        records.createIndex('scope', 'scope', { unique: false });
        records.createIndex('lamport', 'lamport', { unique: false });
      }
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'hash' });
      if (!db.objectStoreNames.contains('keys')) db.createObjectStore('keys', { keyPath: 'scope' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        if (databasePromise) databasePromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      databasePromise = null;
      reject(request.error ?? new Error('Unable to open P2P database'));
    };
    request.onblocked = () => {
      databasePromise = null;
      reject(new Error('P2P database upgrade is blocked'));
    };
  });
  return databasePromise;
}

export async function closeP2PDatabase(): Promise<void> {
  const pending = databasePromise;
  databasePromise = null;
  if (!pending) return;
  const db = await pending.catch(() => null);
  db?.close();
}

export async function dbGet<T>(store: P2PStoreName, key: IDBValidKey): Promise<T | null> {
  const db = await openP2PDatabase();
  const value = await requestResult(db.transaction(store, 'readonly').objectStore(store).get(key));
  return (value ?? null) as T | null;
}

export async function dbPut<T>(store: P2PStoreName, value: T): Promise<void> {
  const db = await openP2PDatabase();
  const transaction = db.transaction(store, 'readwrite');
  transaction.objectStore(store).put(value);
  await transactionResult(transaction, undefined);
}

export async function dbDelete(store: P2PStoreName, key: IDBValidKey): Promise<void> {
  const db = await openP2PDatabase();
  const transaction = db.transaction(store, 'readwrite');
  transaction.objectStore(store).delete(key);
  await transactionResult(transaction, undefined);
}

export async function dbGetAll<T>(store: P2PStoreName): Promise<T[]> {
  const db = await openP2PDatabase();
  const values = await requestResult(db.transaction(store, 'readonly').objectStore(store).getAll());
  return values as T[];
}

export async function dbGetAllByIndex<T>(
  store: P2PStoreName,
  indexName: string,
  query: IDBValidKey | IDBKeyRange | null,
): Promise<T[]> {
  const db = await openP2PDatabase();
  const index = db.transaction(store, 'readonly').objectStore(store).index(indexName);
  const values = await requestResult(index.getAll(query));
  return values as T[];
}

/**
 * Lamport soatini bitta tranzaksiyada o'qiydi va yangilaydi.
 * `observed` berilsa faqat maksimum qiymatni yangilaydi (tick qilmaydi).
 */
export async function advanceLamport(observed?: number): Promise<number> {
  const db = await openP2PDatabase();
  return new Promise<number>((resolve, reject) => {
    const transaction = db.transaction('meta', 'readwrite');
    const store = transaction.objectStore('meta');
    const read = store.get('lamport');
    let next = observed ?? 1;
    read.onsuccess = () => {
      const stored = read.result as StoredMeta<number> | undefined;
      const current = typeof stored?.value === 'number' && Number.isFinite(stored.value) ? stored.value : 0;
      next = observed === undefined ? Math.max(current + 1, 1) : Math.max(current, observed, 1);
      store.put({ key: 'lamport', value: next } satisfies StoredMeta<number>);
    };
    transaction.oncomplete = () => resolve(next);
    transaction.onerror = () => reject(transaction.error ?? new Error('Unable to advance Lamport clock'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Lamport clock transaction aborted'));
  });
}

export function isStoredChunk(value: unknown): value is StoredChunk {
  if (!value || typeof value !== 'object') return false;
  const chunk = value as Record<string, unknown>;
  return (
    typeof chunk.hash === 'string' &&
    typeof chunk.refId === 'string' &&
    typeof chunk.index === 'number' &&
    Number.isInteger(chunk.index) &&
    chunk.index >= 0 &&
    typeof chunk.keyId === 'string' &&
    typeof chunk.iv === 'string' &&
    typeof chunk.ciphertext === 'string' &&
    typeof chunk.size === 'number' &&
    Number.isFinite(chunk.size)
  );
}

export function isBlobRef(value: unknown): value is BlobRef {
  if (!value || typeof value !== 'object') return false;
  const ref = value as Record<string, unknown>;
  return (
    typeof ref.id === 'string' &&
    typeof ref.keyId === 'string' &&
    typeof ref.mime === 'string' &&
    typeof ref.size === 'number' &&
    typeof ref.chunkCount === 'number' &&
    typeof ref.createdAt === 'string' &&
    (ref.name === undefined || typeof ref.name === 'string')
  );
}

export function isWireRecord(value: unknown): value is WireRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    typeof record.type === 'string' &&
    typeof record.scope === 'string' &&
    typeof record.ownerId === 'string' &&
    typeof record.deviceId === 'string' &&
    typeof record.lamport === 'number' &&
    Number.isFinite(record.lamport) &&
    typeof record.createdAt === 'string' &&
    typeof record.keyId === 'string' &&
    typeof record.iv === 'string' &&
    typeof record.ciphertext === 'string' &&
    typeof record.signature === 'string'
  );
}
