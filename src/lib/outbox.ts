"use client";

/*
 * TASK 10 — Outbox (IndexedDB): offline paytida xabarlar navbatda kutadi,
 * aloqa qaytganda tartib bilan yuboriladi. 3 marta muvaffaqiyatsiz —
 * bubble'da "Qayta yuborish" havolasi chiqadi.
 */

export type OutboxItem = {
  clientMessageId: string;
  chatId: string;
  body: string;
  mediaUrl?: string;
  mediaKind?: "text" | "image" | "video";
  createdAt: number;
  attempts: number;
};

const DB_NAME = "g50-outbox";
const STORE = "items";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const st = db.createObjectStore(STORE, { keyPath: "clientMessageId" });
          st.createIndex("createdAt", "createdAt");
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function tx(mode: IDBTransactionMode): Promise<IDBObjectStore | null> {
  const db = await openDb();
  if (!db) return null;
  return db.transaction(STORE, mode).objectStore(STORE);
}

export async function outboxAdd(item: OutboxItem): Promise<void> {
  const st = await tx("readwrite");
  if (!st) return;
  await new Promise<void>((resolve) => {
    const r = st.put(item);
    r.onsuccess = () => resolve();
    r.onerror = () => resolve();
  });
}

export async function outboxRemove(clientMessageId: string): Promise<void> {
  const st = await tx("readwrite");
  if (!st) return;
  await new Promise<void>((resolve) => {
    const r = st.delete(clientMessageId);
    r.onsuccess = () => resolve();
    r.onerror = () => resolve();
  });
}

export async function outboxAll(): Promise<OutboxItem[]> {
  const st = await tx("readonly");
  if (!st) return [];
  return new Promise((resolve) => {
    const r = st.getAll();
    r.onsuccess = () => {
      const items = (r.result as OutboxItem[]) ?? [];
      resolve(items.sort((a, b) => a.createdAt - b.createdAt));
    };
    r.onerror = () => resolve([]);
  });
}
