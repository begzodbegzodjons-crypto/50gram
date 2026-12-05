/** Yozuvlar: kanonik imzo, Lamport soati, shifrlash va sinxronizatsiya. */

import type {
  FeatureRecordType,
  ID,
  PutRecordInput,
  RecordQuery,
  StoredRecord,
  WireRecord,
} from '@50gram/shared';
import { canonicalize, decryptJson, encryptJson, randomId, signCanonical, verifyCanonical } from './crypto';
import { advanceLamport, dbDelete, dbGet, dbGetAll, dbGetAllByIndex, dbPut, isWireRecord } from './db';

const RECORD_TYPES = new Set<FeatureRecordType>([
  'message',
  'post',
  'story',
  'reel',
  'reaction',
  'notification',
  'key-share',
  'profile',
  'live-chat',
  'live-room',
  'file',
]);

export interface RecordEncryption {
  key: CryptoKey;
  keyId: string;
}

export interface RecordStoreOptions {
  identity: () => { userId: ID; deviceId: string };
  signingKey: () => Promise<CryptoKey>;
  verifyKeyFor: (userId: ID, deviceId: string) => Promise<CryptoKey | null>;
  keyForWire: (wire: WireRecord) => Promise<CryptoKey | null>;
  keyForScope: (scope: string) => Promise<RecordEncryption>;
  onDecrypted: (record: StoredRecord) => void;
  onKeyShare?: (wire: WireRecord, payload: unknown) => Promise<boolean>;
  announce?: (wire: WireRecord) => void;
  announceDelete?: (id: string) => void;
}

export interface RecordStore {
  putRecord<T>(input: PutRecordInput<T>, encryption?: RecordEncryption): Promise<StoredRecord<T>>;
  listRecords<T>(query: RecordQuery): Promise<Array<StoredRecord<T>>>;
  deleteRecord(id: string, silent?: boolean): Promise<void>;
  acceptRecord(wire: WireRecord): Promise<boolean>;
  getSummaries(): Promise<Array<{ id: string; lamport: number }>>;
  getWires(ids: string[]): Promise<WireRecord[]>;
  getAllWires(): Promise<WireRecord[]>;
}

export function canonicalWireFields(wire: WireRecord): string {
  return canonicalize({
    id: wire.id,
    type: wire.type,
    scope: wire.scope,
    ownerId: wire.ownerId,
    deviceId: wire.deviceId,
    lamport: wire.lamport,
    createdAt: wire.createdAt,
    keyId: wire.keyId,
    iv: wire.iv,
    ciphertext: wire.ciphertext,
  });
}

function isValidWire(wire: WireRecord): boolean {
  return (
    isWireRecord(wire) &&
    RECORD_TYPES.has(wire.type) &&
    Number.isInteger(wire.lamport) &&
    wire.lamport >= 0 &&
    !!wire.id &&
    !!wire.scope &&
    !!wire.keyId
  );
}

function compareWires(a: WireRecord, b: WireRecord): number {
  if (a.lamport !== b.lamport) return a.lamport - b.lamport;
  if (a.deviceId !== b.deviceId) return a.deviceId < b.deviceId ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function toStored<T>(wire: WireRecord, payload: T): StoredRecord<T> {
  return {
    id: wire.id,
    type: wire.type,
    scope: wire.scope,
    ownerId: wire.ownerId,
    deviceId: wire.deviceId,
    lamport: wire.lamport,
    createdAt: wire.createdAt,
    payload,
  };
}

export function createRecordStore(options: RecordStoreOptions): RecordStore {
  const subscribers = new Set<(record: StoredRecord) => void>();

  function notify(record: StoredRecord): void {
    options.onDecrypted(record);
    for (const handler of [...subscribers]) {
      try {
        handler(record);
      } catch {
        /* obunachi xatosi yozuvni saqlashga ta'sir qilmaydi */
      }
    }
  }

  async function putRecord<T>(input: PutRecordInput<T>, encryption?: RecordEncryption): Promise<StoredRecord<T>> {
    const identity = options.identity();
    const key = encryption ?? (await options.keyForScope(input.scope));
    const lamport = await advanceLamport();
    const wire: WireRecord = {
      id: randomId(),
      type: input.type,
      scope: input.scope,
      ownerId: identity.userId,
      deviceId: identity.deviceId,
      lamport,
      createdAt: new Date().toISOString(),
      keyId: key.keyId,
      ...(await encryptJson(key.key, input.payload)),
      signature: '',
    };
    wire.signature = await signCanonical(await options.signingKey(), canonicalWireFields(wire));
    await dbPut('records', wire);
    const stored = toStored(wire, input.payload);
    notify(stored);
    options.announce?.(wire);
    return stored;
  }

  async function decryptWire(wire: WireRecord): Promise<unknown | undefined> {
    const key = await options.keyForWire(wire);
    if (!key) return undefined;
    try {
      return await decryptJson<unknown>(key, wire);
    } catch {
      return undefined;
    }
  }

  async function acceptRecord(wire: WireRecord): Promise<boolean> {
    if (!isValidWire(wire)) return false;
    const verifyKey = await options.verifyKeyFor(wire.ownerId, wire.deviceId);
    if (!verifyKey) return false;
    if (!(await verifyCanonical(verifyKey, canonicalWireFields(wire), wire.signature))) return false;
    const payload = await decryptWire(wire);
    if (payload === undefined) return false;
    if (wire.type === 'key-share' && options.onKeyShare) {
      const accepted = await options.onKeyShare(wire, payload);
      if (!accepted) return false;
    }
    const existing = await dbGet<WireRecord>('records', wire.id);
    if (!existing || !isValidWire(existing) || compareWires(existing, wire) <= 0) {
      await dbPut('records', wire);
    }
    await advanceLamport(wire.lamport);
    notify(toStored(wire, payload));
    return true;
  }

  async function listRecords<T>(query: RecordQuery): Promise<Array<StoredRecord<T>>> {
    let wires: WireRecord[];
    if (query.scope !== undefined) {
      wires = await dbGetAllByIndex<WireRecord>('records', 'scope', query.scope);
    } else if (query.type !== undefined) {
      wires = await dbGetAllByIndex<WireRecord>('records', 'type', query.type);
    } else {
      wires = await dbGetAll<WireRecord>('records');
    }
    wires = wires
      .filter((wire) => isValidWire(wire))
      .filter((wire) => (query.type === undefined || wire.type === query.type))
      .filter((wire) => (query.scope === undefined || wire.scope === query.scope))
      .filter((wire) => (query.since === undefined || wire.lamport >= query.since))
      .sort(compareWires);
    const result: Array<StoredRecord<T>> = [];
    for (const wire of wires) {
      const payload = await decryptWire(wire);
      if (payload === undefined) continue;
      result.push(toStored<T>(wire, payload as T));
      if (query.limit !== undefined && result.length >= query.limit) break;
    }
    return result;
  }

  return {
    putRecord,
    listRecords,
    async deleteRecord(id: string, silent = false): Promise<void> {
      await dbDelete('records', id);
      if (!silent) options.announceDelete?.(id);
    },
    acceptRecord,
    async getSummaries(): Promise<Array<{ id: string; lamport: number }>> {
      const wires = await dbGetAll<WireRecord>('records');
      return wires
        .filter((wire) => isValidWire(wire))
        .sort(compareWires)
        .map((wire) => ({ id: wire.id, lamport: wire.lamport }));
    },
    async getWires(ids: string[]): Promise<WireRecord[]> {
      const result: WireRecord[] = [];
      for (const id of ids) {
        const wire = await dbGet<WireRecord>('records', id);
        if (wire && isValidWire(wire)) result.push(wire);
      }
      return result;
    },
    async getAllWires(): Promise<WireRecord[]> {
      const wires = await dbGetAll<WireRecord>('records');
      return wires.filter((wire) => isValidWire(wire)).sort(compareWires);
    },
  };
}
