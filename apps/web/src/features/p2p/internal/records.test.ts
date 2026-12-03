import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Identity, StoredRecord, WireRecord } from '@50gram/shared';
import { generateIdentityKeys, type IdentityKeyMaterial } from './crypto';
import { closeP2PDatabase, dbGet, isWireRecord, P2P_DB_NAME } from './db';
import { createKeyManager, createLocalIdentity, type KeyManager } from './keys';
import { createRecordStore, type RecordStore } from './records';

async function deleteDatabase(): Promise<void> {
  await closeP2PDatabase();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(P2P_DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('Unable to reset P2P database'));
    request.onblocked = () => resolve();
  });
}

function createStore(identity: Identity, keys: KeyManager): RecordStore {
  return createRecordStore({
    identity: () => identity,
    signingKey: async () => keys.getSigningKey(),
    verifyKeyFor: (ownerId, deviceId) => keys.verifyKeyFor(ownerId, deviceId),
    keyForWire: (wire) => keys.keyForWire(wire),
    keyForScope: async (scope) => ({
      key: await keys.getScopeKey(scope),
      keyId: await keys.getScopeKeyId(scope),
    }),
    onDecrypted: () => undefined,
  });
}

async function setup(userId: string): Promise<{ identity: Identity; keys: KeyManager; store: RecordStore }> {
  const material: IdentityKeyMaterial = await generateIdentityKeys();
  const identity: Identity = {
    userId,
    deviceId: `device-${userId}`,
    displayName: userId,
    publicKeyJwk: material.publicKeyJwk,
  };
  const keys = await createKeyManager({
    identity: () => identity,
    identityKeys: material,
    publishKeyShare: async () => undefined,
  });
  return { identity, keys, store: createStore(identity, keys) };
}

function flipFirst(value: string): string {
  return `${value[0] === 'A' ? 'B' : 'A'}${value.slice(1)}`;
}

describe('p2p records', () => {
  beforeEach(async () => {
    await deleteDatabase();
  });

  afterEach(async () => {
    await deleteDatabase();
    delete (globalThis as { localStorage?: Storage }).localStorage;
  });

  it('saqlaydi, Lamport tartibida qaytaradi va qayta ochilganda o\'qiy oladi', async () => {
    const { store, identity, keys } = await setup('user-1');
    const first = await store.putRecord({ type: 'message', scope: 'chat-1', payload: { body: 'birinchi' } });
    const second = await store.putRecord({ type: 'message', scope: 'chat-1', payload: { body: 'ikkinchi' } });
    const third = await store.putRecord({ type: 'post', scope: 'feed', payload: { body: 'uchinchi' } });
    expect(first.lamport).toBeLessThan(second.lamport);

    const chat = await store.listRecords<{ body: string }>({ scope: 'chat-1' });
    expect(chat.map((item) => item.id)).toEqual([first.id, second.id]);
    expect(chat.map((item) => item.payload.body)).toEqual(['birinchi', 'ikkinchi']);
    expect(chat[0].ownerId).toBe(identity.userId);

    const limited = await store.listRecords({ scope: 'chat-1', limit: 1 });
    expect(limited.map((item) => item.id)).toEqual([first.id]);
    expect((await store.listRecords({ type: 'post' })).map((item) => item.id)).toEqual([third.id]);

    const reopenedKeys = await createKeyManager({
      identity: () => identity,
      publishKeyShare: async () => undefined,
    });
    const reopened = createStore(identity, reopenedKeys);
    expect(reopenedKeys.getIdentityPublicJwk()).toEqual(keys.getIdentityPublicJwk());
    const persisted = await reopened.listRecords<{ body: string }>({ scope: 'chat-1' });
    expect(persisted.map((item) => item.payload.body)).toEqual(['birinchi', 'ikkinchi']);
  });

  it('noto\'g\'ri imzoli yozuvni rad etadi', async () => {
    const { store } = await setup('user-2');
    const record = await store.putRecord({ type: 'message', scope: 'chat-2', payload: { body: 'toza' } });
    const wire = await dbGet<WireRecord>('records', record.id);
    expect(isWireRecord(wire)).toBe(true);
    if (!wire) throw new Error('Record was not persisted');

    const badSignature: WireRecord = { ...wire, id: 'tampered-signature', signature: flipFirst(wire.signature) };
    const badCiphertext: WireRecord = { ...wire, id: 'tampered-ciphertext', ciphertext: flipFirst(wire.ciphertext) };
    expect(await store.acceptRecord(badSignature)).toBe(false);
    expect(await store.acceptRecord(badCiphertext)).toBe(false);
    expect(await dbGet<WireRecord>('records', 'tampered-signature')).toBeNull();
    expect(await dbGet<WireRecord>('records', 'tampered-ciphertext')).toBeNull();

    const stored: StoredRecord[] = await store.listRecords({ scope: 'chat-2' });
    expect(stored.map((item) => item.id)).toEqual([record.id]);
  });

  it('createLocalIdentity doimiy deviceId va kalitlarni qayta ishlatadi', async () => {
    const values = new Map<string, string>();
    const mock = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      removeItem: (key: string) => {
        values.delete(key);
      },
      clear: () => values.clear(),
      key: (index: number) => [...values.keys()][index] ?? null,
      get length() {
        return values.size;
      },
    };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: mock as unknown as Storage });

    const first = await createLocalIdentity({ userId: '42', displayName: 'Demo' });
    const second = await createLocalIdentity({ userId: '42', displayName: 'Demo' });
    expect(values.has('50gram-device-id:42')).toBe(true);
    expect(first.deviceId).toBe(second.deviceId);
    expect(first.publicKeyJwk).toEqual(second.publicKeyJwk);

    // Bir brauzerdagi ikki akkaunt turli deviceId olishi kerak: aks holda
    // signaling ikkinchi akkauntning qo'ng'iroqlarini o'z-o'zidan tashlab yuboradi.
    const other = await createLocalIdentity({ userId: '43', displayName: 'Boshqa' });
    expect(other.deviceId).not.toBe(first.deviceId);

    const reused = await createKeyManager({ identity: () => first, publishKeyShare: async () => undefined });
    expect(reused.getIdentityPublicJwk()).toEqual(first.publicKeyJwk);
  });
});
