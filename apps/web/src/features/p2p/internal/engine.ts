/** P2PEngine: barcha ichki modullarni yig'adi va tashqi kontraktni amalga oshiradi. */

import type {
  BlobRef,
  ID,
  Identity,
  P2PEngine,
  PeerInfo,
  PutRecordInput,
  RecordQuery,
  SignalingClient,
  StoredRecord,
  Unsubscribe,
} from '@50gram/shared';
import { blobScope, createBlobStore, type BlobStore } from './blobs';
import { closeP2PDatabase, isBlobRef } from './db';
import { createKeyManager, type KeyManager } from './keys';
import { createMeshController, type MeshController } from './mesh';
import { createRecordStore, type RecordStore } from './records';
import { createRelayController, type RelayController } from './relay';

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function extractBlobRef(payload: unknown): BlobRef | null {
  if (isBlobRef(payload)) return payload;
  if (isObject(payload) && isBlobRef(payload.ref)) return payload.ref;
  return null;
}

export function createP2PEngine(): P2PEngine {
  let identity: Identity | null = null;
  let signaling: SignalingClient | null = null;
  let keys: KeyManager | null = null;
  let records: RecordStore | null = null;
  let blobs: BlobStore | null = null;
  let mesh: MeshController | null = null;
  let relay: RelayController | null = null;
  let peerUnsubscribe: Unsubscribe | null = null;
  let starting: Promise<void> | null = null;
  const recordHandlers = new Set<(record: StoredRecord) => void>();
  const peerHandlers = new Set<(peers: PeerInfo[]) => void>();

  function requireIdentity(): Identity {
    if (!identity) throw new Error('P2P engine is not started');
    return identity;
  }

  function requireKeys(): KeyManager {
    if (!keys) throw new Error('P2P engine is not started');
    return keys;
  }

  function requireRecords(): RecordStore {
    if (!records) throw new Error('P2P engine is not started');
    return records;
  }

  function requireBlobs(): BlobStore {
    if (!blobs) throw new Error('P2P engine is not started');
    return blobs;
  }

  function requireRelay(): RelayController {
    if (!relay) throw new Error('P2P engine is not started');
    return relay;
  }

  function notifyPeers(list: PeerInfo[]): void {
    for (const handler of [...peerHandlers]) {
      try {
        handler(list);
      } catch {
        /* obunachi xatosi e'tiborga olinmaydi */
      }
    }
  }

  function detach(closeDatabase: boolean): void {
    peerUnsubscribe?.();
    peerUnsubscribe = null;
    mesh?.stop();
    relay?.stop();
    mesh = null;
    relay = null;
    keys = null;
    records = null;
    blobs = null;
    signaling = null;
    identity = null;
    if (closeDatabase) void closeP2PDatabase().catch(() => undefined);
  }

  async function runStart(nextIdentity: Identity, client: SignalingClient): Promise<void> {
    detach(false);
    identity = nextIdentity;
    signaling = client;
    await client.connect(nextIdentity.userId, nextIdentity.deviceId);

    keys = await createKeyManager({
      identity: requireIdentity,
      publishKeyShare: async (_scope, kek, payload) => {
        await requireRecords().putRecord(
          { type: 'key-share', scope: payload.scope, payload },
          { key: kek, keyId: `ks:${payload.recipientId}` },
        );
      },
    });

    records = createRecordStore({
      identity: () => ({ userId: requireIdentity().userId, deviceId: requireIdentity().deviceId }),
      signingKey: async () => requireKeys().getSigningKey(),
      verifyKeyFor: (userId: ID, deviceId: string) => requireKeys().verifyKeyFor(userId, deviceId),
      keyForWire: (wire) => requireKeys().keyForWire(wire),
      keyForScope: async (scope) => ({
        key: await requireKeys().getScopeKey(scope),
        keyId: await requireKeys().getScopeKeyId(scope),
      }),
      onDecrypted: (record) => {
        for (const handler of [...recordHandlers]) {
          try {
            handler(record);
          } catch {
            /* obunachi xatosi e'tiborga olinmaydi */
          }
        }
      },
      onKeyShare: async (wire, payload) => requireKeys().acceptKeyShare(wire, payload),
      announce: (wire) => mesh?.sendWire(wire),
      announceDelete: (id) => mesh?.broadcastDelete([id]),
    });

    await requireKeys().replayKeyShares(await requireRecords().getAllWires());

    blobs = createBlobStore({
      ensureKey: (scope, recipients) => requireKeys().ensureKey(scope, recipients),
      getScopeKey: (scope) => requireKeys().getScopeKey(scope),
      resolveKeyById: (keyId) => requireKeys().resolveKeyById(keyId),
      announceChunk: (chunk) => mesh?.sendChunk(chunk),
      listFileRefs: async () => {
        const stored = await requireRecords().listRecords<unknown>({ type: 'file' });
        const refs: BlobRef[] = [];
        for (const record of stored) {
          const ref = extractBlobRef(record.payload);
          if (ref) refs.push(ref);
        }
        return refs;
      },
    });

    mesh = createMeshController({
      identity: requireIdentity,
      getSummaries: () => requireRecords().getSummaries(),
      getWires: (ids) => requireRecords().getWires(ids),
      acceptWire: async (wire) => {
        await requireRecords().acceptRecord(wire);
      },
      getAllChunks: () => requireBlobs().getAllChunks(),
      acceptChunk: async (chunk) => {
        await requireBlobs().acceptChunk(chunk);
      },
      deleteWire: async (id) => {
        await requireRecords().deleteRecord(id, true);
      },
      rememberIdentity: (peer) => requireKeys().rememberIdentity(peer),
      requestKey: async (scope, _keyId, fromUserId) => {
        if (fromUserId) await requireKeys().ensureKey(scope, [fromUserId]);
      },
    });

    relay = createRelayController({
      identity: () => ({ userId: requireIdentity().userId, deviceId: requireIdentity().deviceId }),
      ensureKey: (scope, recipients) => requireKeys().ensureKey(scope, recipients),
      getScopeKey: (scope) => requireKeys().getScopeKey(scope),
      resolveKeyById: (keyId) => requireKeys().resolveKeyById(keyId),
      acceptWire: (wire) => requireRecords().acceptRecord(wire),
      acceptChunk: (chunk) => requireBlobs().acceptChunk(chunk),
      peers: () => mesh?.peers() ?? [],
    });

    peerUnsubscribe = mesh.onPeers(notifyPeers);
    mesh.start(client);
    relay.start(client);
  }

  return {
    start(nextIdentity: Identity, client: SignalingClient): Promise<void> {
      if (starting) return starting;
      let task: Promise<void>;
      task = runStart(nextIdentity, client).finally(() => {
        if (starting === task) starting = null;
      });
      starting = task;
      return task;
    },

    stop(): void {
      detach(true);
    },

    async putRecord<T>(input: PutRecordInput<T>): Promise<StoredRecord<T>> {
      const store = requireRecords();
      if (input.type === 'file') {
        const ref = extractBlobRef(input.payload);
        if (ref) await requireKeys().ensureKey(blobScope(ref.id), input.recipients);
      }
      return store.putRecord(input);
    },

    async listRecords<T>(query: RecordQuery): Promise<Array<StoredRecord<T>>> {
      // UI maydoni engine ishga tushishidan oldin ham so'rov yuborishi mumkin.
      if (!records) return [];
      return records.listRecords<T>(query);
    },

    deleteRecord(id: string): Promise<void> {
      return requireRecords().deleteRecord(id);
    },

    onRecord(handler: (record: StoredRecord) => void): Unsubscribe {
      recordHandlers.add(handler);
      return () => recordHandlers.delete(handler);
    },

    putBlob(blob: Blob, name?: string): Promise<BlobRef> {
      return requireBlobs().putBlob(blob, name);
    },

    getBlob(ref: BlobRef | string): Promise<Blob | null> {
      return requireBlobs().getBlob(ref);
    },

    ensureKey(scope: string, recipients?: ID[]): Promise<string> {
      return requireKeys().ensureKey(scope, recipients);
    },

    peers(): PeerInfo[] {
      return mesh?.peers() ?? [];
    },

    onPeers(handler: (peers: PeerInfo[]) => void): Unsubscribe {
      peerHandlers.add(handler);
      handler(mesh?.peers() ?? []);
      return () => peerHandlers.delete(handler);
    },

    publishRelay(topic: string, payload: unknown, ttlMs?: number): Promise<string> {
      return requireRelay().publish(topic, payload, ttlMs);
    },

    resolvePeer(userId: ID): PeerInfo | null {
      return (mesh?.peers() ?? []).find((peer) => peer.userId === userId) ?? null;
    },

    self(): Identity {
      return requireIdentity();
    },
  };
}
