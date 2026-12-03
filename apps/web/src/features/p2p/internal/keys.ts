/** Kalitlar: master, conversation (HKDF), ECDSA/ECDH identifikatsiya va key-share. */

import type { ID, Identity, WireRecord } from '@50gram/shared';
import {
  asBufferSource,
  decryptBytes,
  decryptJson,
  ecdhSharedBits,
  encryptBytes,
  generateIdentityKeys,
  generateMasterKey,
  hkdfBits,
  hkdfKey,
  randomId,
  sha256Bytes,
  toEcPublicJwk,
  bytesToBase64Url,
  sameEcPublicJwk,
  importVerificationKey,
  type EcPublicJwk,
  type EncryptedBytes,
  type IdentityKeyMaterial,
  type MasterKeyMaterial,
} from './crypto';
import { dbGet, dbPut, isWireRecord, type StoredKey } from './db';

const DEVICE_ID_KEY = '50gram-device-id';

export interface KeySharePayload {
  scope: string;
  keyId: string;
  recipientId: ID;
  senderId: ID;
  senderPublicKeyJwk: EcPublicJwk;
  wrapped: EncryptedBytes;
}

export interface StoredIdentityKeys {
  scope: string;
  userId: ID;
  deviceId: string;
  material: IdentityKeyMaterial;
}

export interface StoredMasterKey {
  scope: string;
  userId: ID;
  keyId: string;
  key: CryptoKey;
  derivationKey: CryptoKey;
}

export interface KeyManagerOptions {
  identity: () => Identity;
  /** Testlar uchun deterministik kalit materiali. */
  identityKeys?: IdentityKeyMaterial;
  publishKeyShare: (scope: string, kek: CryptoKey, payload: KeySharePayload) => Promise<void>;
}

export interface KeyManager {
  getIdentityPublicJwk(): EcPublicJwk;
  getSigningKey(): Promise<CryptoKey>;
  getMasterKey(): Promise<CryptoKey>;
  verifyKeyFor(userId: ID, deviceId?: string): Promise<CryptoKey | null>;
  getScopeKey(scope: string): Promise<CryptoKey>;
  getScopeKeyId(scope: string): Promise<string>;
  resolveKeyById(keyId: string): Promise<CryptoKey | null>;
  keyForWire(wire: WireRecord): Promise<CryptoKey | null>;
  ensureKey(scope: string, recipients?: ID[]): Promise<string>;
  rememberIdentity(identity: Identity): Promise<void>;
  getKnownIdentity(userId: ID, deviceId?: string): Promise<Identity | null>;
  acceptKeyShare(wire: WireRecord, payload: unknown): Promise<boolean>;
  replayKeyShares(wires: WireRecord[]): Promise<void>;
}

function isCryptoKey(value: unknown): value is CryptoKey {
  return !!value && typeof value === 'object' && typeof (value as CryptoKey).type === 'string';
}

function isIdentityKeyMaterial(value: unknown): value is IdentityKeyMaterial {
  if (!value || typeof value !== 'object') return false;
  const material = value as Record<string, unknown>;
  return (
    toEcPublicJwk(material.publicKeyJwk as JsonWebKey | undefined) !== null &&
    isCryptoKey(material.ecdsaPrivate) &&
    isCryptoKey(material.ecdsaPublic) &&
    isCryptoKey(material.ecdhPrivate) &&
    isCryptoKey(material.ecdhPublic)
  );
}

function isIdentityLike(value: unknown): value is Identity {
  if (!value || typeof value !== 'object') return false;
  const identity = value as Record<string, unknown>;
  return (
    typeof identity.userId === 'string' &&
    typeof identity.deviceId === 'string' &&
    typeof identity.displayName === 'string' &&
    toEcPublicJwk(identity.publicKeyJwk as JsonWebKey | undefined) !== null
  );
}

function isKeySharePayload(value: unknown): value is KeySharePayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Record<string, unknown>;
  const wrapped = payload.wrapped as Record<string, unknown> | undefined;
  return (
    typeof payload.scope === 'string' &&
    typeof payload.keyId === 'string' &&
    typeof payload.recipientId === 'string' &&
    typeof payload.senderId === 'string' &&
    toEcPublicJwk(payload.senderPublicKeyJwk as JsonWebKey | undefined) !== null &&
    !!wrapped &&
    typeof wrapped.iv === 'string' &&
    typeof wrapped.ciphertext === 'string'
  );
}

export function identityKeyScope(userId: ID, deviceId: string): string {
  return `identity:${userId}:${deviceId}`;
}

function masterKeyScope(userId: ID): string {
  return `master:${userId}`;
}

function peerKeyScope(userId: ID, deviceId?: string): string {
  return deviceId ? `peer:${userId}:${deviceId}` : `peer:${userId}`;
}

function cacheKey(userId: ID, deviceId?: string): string {
  return deviceId ? `${userId}:${deviceId}` : userId;
}

function keyIdScope(keyId: string): string {
  return `keyid:${keyId}`;
}

function sharesScope(scope: string): string {
  return `shares:${scope}`;
}

function manifestKeyIdScope(scope: string): string {
  return `manifest:${scope}`;
}

function localCache(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

async function scopeKeyId(raw: Uint8Array): Promise<string> {
  const digest = await sha256Bytes(raw);
  return bytesToBase64Url(digest.subarray(0, 16));
}

/**
 * Qurilma identifikatori HAR BIR AKKAUNT uchun alohida bo'lishi shart.
 * Ilgari bitta brauzerda barcha akkauntlar bir xil deviceId olardi va signaling
 * `from === deviceId` bo'lgan xabarlarni o'ziga tegishli deb hisoblab tashlab
 * yuborardi — natijada bitta brauzerdagi ikkinchi akkauntga qo'ng'iroq yetmasdi.
 */
export async function getOrCreateDeviceId(userId: string): Promise<string> {
  const storage = localCache();
  const key = `${DEVICE_ID_KEY}:${userId}`;
  const existing = storage?.getItem(key);
  if (existing) return existing;
  const deviceId = randomId();
  storage?.setItem(key, deviceId);
  return deviceId;
}

export async function ensureMasterKey(userId: ID): Promise<StoredMasterKey> {
  const scope = masterKeyScope(userId);
  const stored = await dbGet<StoredKey<StoredMasterKey>>('keys', scope);
  if (
    stored &&
    stored.value.userId === userId &&
    typeof stored.value.keyId === 'string' &&
    isCryptoKey(stored.value.key) &&
    isCryptoKey(stored.value.derivationKey)
  ) {
    return stored.value;
  }
  const generated: MasterKeyMaterial = await generateMasterKey();
  const value: StoredMasterKey = {
    scope,
    userId,
    keyId: randomId(),
    key: generated.key,
    derivationKey: generated.derivationKey,
  };
  await dbPut('keys', { scope, value } satisfies StoredKey<StoredMasterKey>);
  return value;
}

async function ensureStoredIdentity(
  identity: Identity,
  override?: IdentityKeyMaterial,
): Promise<IdentityKeyMaterial> {
  const scope = identityKeyScope(identity.userId, identity.deviceId);
  const stored = await dbGet<StoredKey<StoredIdentityKeys>>('keys', scope);
  const persisted =
    stored &&
    stored.value.userId === identity.userId &&
    stored.value.deviceId === identity.deviceId &&
    isIdentityKeyMaterial(stored.value.material)
      ? stored.value.material
      : null;
  const material = override ?? persisted ?? (await generateIdentityKeys());
  if (!persisted || (override && override !== persisted)) {
    const value: StoredIdentityKeys = {
      scope,
      userId: identity.userId,
      deviceId: identity.deviceId,
      material,
    };
    await dbPut('keys', { scope, value } satisfies StoredKey<StoredIdentityKeys>);
  }
  return material;
}

/** Ilova bootstrap qilish uchun: barqaror deviceId, ECDSA/ECDH va master kalit. */
export async function createLocalIdentity(input: {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
}): Promise<Identity> {
  const deviceId = await getOrCreateDeviceId(input.userId);
  const material = await ensureStoredIdentity({
    userId: input.userId,
    deviceId,
    displayName: input.displayName,
    publicKeyJwk: {},
  });
  await ensureMasterKey(input.userId);
  return {
    userId: input.userId,
    deviceId,
    displayName: input.displayName,
    avatarUrl: input.avatarUrl ?? null,
    publicKeyJwk: material.publicKeyJwk,
  };
}

export async function createKeyManager(options: KeyManagerOptions): Promise<KeyManager> {
  const self = options.identity();
  const material = await ensureStoredIdentity(self, options.identityKeys);
  const master = await ensureMasterKey(self.userId);

  const scopeRaw = new Map<string, Uint8Array>();
  const scopeKeys = new Map<string, CryptoKey>();
  const keysById = new Map<string, CryptoKey>();
  const mappedScopes = new Set<string>();
  const knownIdentities = new Map<ID, Identity>();
  const verifyKeys = new Map<ID, CryptoKey>();
  const pendingShares = new Map<string, Set<ID>>();

  async function mapKeyId(keyId: string, scope: string): Promise<void> {
    if (mappedScopes.has(scope)) return;
    await dbPut('keys', { scope: keyIdScope(keyId), value: scope } satisfies StoredKey<string>);
    mappedScopes.add(scope);
  }

  async function cacheScopeMaterial(scope: string, raw: Uint8Array, keyId: string): Promise<void> {
    const key = await crypto.subtle.importKey('raw', asBufferSource(raw), { name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    scopeRaw.set(scope, raw);
    scopeKeys.set(scope, key);
    keysById.set(keyId, key);
    await mapKeyId(keyId, scope);
  }

  async function getScopeMaterial(scope: string): Promise<{ keyId: string; raw: Uint8Array }> {
    const cached = scopeRaw.get(scope);
    if (cached) return { keyId: await scopeKeyId(cached), raw: cached };
    const raw = await hkdfBits(master.derivationKey, manifestKeyIdScope(scope));
    const keyId = await scopeKeyId(raw);
    await cacheScopeMaterial(scope, raw, keyId);
    return { keyId, raw };
  }

  async function getScopeKey(scope: string): Promise<CryptoKey> {
    const cached = scopeKeys.get(scope);
    if (cached) return cached;
    await getScopeMaterial(scope);
    const key = scopeKeys.get(scope);
    if (!key) throw new Error('Unable to resolve conversation key');
    return key;
  }

  async function getScopeKeyId(scope: string): Promise<string> {
    return (await getScopeMaterial(scope)).keyId;
  }

  async function resolveKeyById(keyId: string): Promise<CryptoKey | null> {
    const cached = keysById.get(keyId);
    if (cached) return cached;
    const mapping = await dbGet<StoredKey<string>>('keys', keyIdScope(keyId));
    if (!mapping || typeof mapping.value !== 'string') return null;
    await getScopeKey(mapping.value);
    return keysById.get(keyId) ?? null;
  }

  async function getKnownIdentity(userId: ID, deviceId?: string): Promise<Identity | null> {
    const key = cacheKey(userId, deviceId);
    const cached = knownIdentities.get(key);
    if (cached) return cached;
    const stored = await dbGet<StoredKey<Identity>>('keys', peerKeyScope(userId, deviceId));
    if (!stored || !isIdentityLike(stored.value) || stored.value.userId !== userId) return null;
    knownIdentities.set(key, stored.value);
    return stored.value;
  }

  async function verifyKeyFor(userId: ID, deviceId?: string): Promise<CryptoKey | null> {
    const key = cacheKey(userId, deviceId);
    const cached = verifyKeys.get(key);
    if (cached) return cached;
    if (userId === self.userId && (!deviceId || deviceId === self.deviceId)) return material.ecdsaPublic;
    const identity = await getKnownIdentity(userId, deviceId) ?? await getKnownIdentity(userId);
    const jwk = toEcPublicJwk(identity?.publicKeyJwk);
    if (!jwk) return null;
    const verifyKey = await importVerificationKey(jwk);
    verifyKeys.set(key, verifyKey);
    return verifyKey;
  }

  function shareInfo(scope: string, recipientId: ID): string {
    return `key-share:${scope}:${recipientId}`;
  }

  async function shareKek(senderId: ID, scope: string, recipientId: ID): Promise<CryptoKey | null> {
    const identity = await getKnownIdentity(senderId);
    const jwk = toEcPublicJwk(identity?.publicKeyJwk);
    if (!jwk) return null;
    const bits = await ecdhSharedBits(material.ecdhPrivate, jwk);
    return hkdfKey(bits, shareInfo(scope, recipientId));
  }

  async function markShared(scope: string, recipientId: ID): Promise<void> {
    const stored = await dbGet<StoredKey<ID[]>>('keys', sharesScope(scope));
    const done = new Set<string>(Array.isArray(stored?.value) ? stored.value : []);
    done.add(recipientId);
    await dbPut('keys', { scope: sharesScope(scope), value: [...done] } satisfies StoredKey<ID[]>);
  }

  async function shareWith(scope: string, recipientId: ID): Promise<boolean> {
    const known = await getKnownIdentity(recipientId);
    if (!known) {
      const waiting = pendingShares.get(scope) ?? new Set<ID>();
      waiting.add(recipientId);
      pendingShares.set(scope, waiting);
      return false;
    }
    const recipientJwk = toEcPublicJwk(known.publicKeyJwk);
    if (!recipientJwk) return false;
    const { keyId, raw } = await getScopeMaterial(scope);
    const bits = await ecdhSharedBits(material.ecdhPrivate, recipientJwk);
    const kek = await hkdfKey(bits, shareInfo(scope, recipientId));
    const payload: KeySharePayload = {
      scope,
      keyId,
      recipientId,
      senderId: self.userId,
      senderPublicKeyJwk: material.publicKeyJwk,
      wrapped: await encryptBytes(kek, raw),
    };
    await options.publishKeyShare(scope, kek, payload);
    await markShared(scope, recipientId);
    return true;
  }

  async function ensureKey(scope: string, recipients: ID[] = []): Promise<string> {
    const { keyId } = await getScopeMaterial(scope);
    const stored = await dbGet<StoredKey<ID[]>>('keys', sharesScope(scope));
    const done = new Set<string>(Array.isArray(stored?.value) ? stored.value : []);
    for (const recipientId of new Set(recipients)) {
      if (recipientId === self.userId || done.has(recipientId)) continue;
      try {
        if (await shareWith(scope, recipientId)) done.add(recipientId);
      } catch {
        /* key-share — best effort, key qayta sinab ko'rinadi */
      }
    }
    return keyId;
  }

  async function rememberIdentity(identity: Identity): Promise<void> {
    if (!isIdentityLike(identity) || (identity.userId === self.userId && identity.deviceId === self.deviceId)) return;
    knownIdentities.set(cacheKey(identity.userId), identity);
    knownIdentities.set(cacheKey(identity.userId, identity.deviceId), identity);
    verifyKeys.delete(cacheKey(identity.userId));
    verifyKeys.delete(cacheKey(identity.userId, identity.deviceId));
    await dbPut('keys', { scope: peerKeyScope(identity.userId), value: identity } satisfies StoredKey<Identity>);
    await dbPut('keys', {
      scope: peerKeyScope(identity.userId, identity.deviceId),
      value: identity,
    } satisfies StoredKey<Identity>);
    for (const [scope, recipients] of [...pendingShares]) {
      if (!recipients.has(identity.userId)) continue;
      try {
        if (await shareWith(scope, identity.userId)) {
          recipients.delete(identity.userId);
          if (recipients.size === 0) pendingShares.delete(scope);
        }
      } catch {
        /* key qayta sinab ko'rinadi */
      }
    }
  }

  async function keyForWire(wire: WireRecord): Promise<CryptoKey | null> {
    if (wire.type === 'key-share') {
      if (!wire.keyId.startsWith('ks:')) return null;
      return shareKek(wire.ownerId, wire.scope, wire.keyId.slice(3));
    }
    return resolveKeyById(wire.keyId);
  }

  async function acceptKeyShare(wire: WireRecord, payload: unknown): Promise<boolean> {
    if (!isWireRecord(wire) || wire.type !== 'key-share' || !isKeySharePayload(payload)) return false;
    if (payload.recipientId !== self.userId || !wire.keyId.startsWith('ks:')) return false;
    const sender = await getKnownIdentity(wire.ownerId);
    const senderJwk = toEcPublicJwk(sender?.publicKeyJwk);
    if (!senderJwk || !sameEcPublicJwk(senderJwk, toEcPublicJwk(payload.senderPublicKeyJwk))) return false;
    const kek = await shareKek(wire.ownerId, payload.scope, self.userId);
    if (!kek) return false;
    try {
      const raw = await decryptBytes(kek, payload.wrapped);
      if (raw.length !== 32 || (await scopeKeyId(raw)) !== payload.keyId) return false;
      await cacheScopeMaterial(payload.scope, raw, payload.keyId);
      return true;
    } catch {
      return false;
    }
  }

  async function replayKeyShares(wires: WireRecord[]): Promise<void> {
    for (const wire of wires) {
      if (wire.type !== 'key-share') continue;
      try {
        const key = await keyForWire(wire);
        if (!key) continue;
        const payload = await decryptJson<unknown>(key, wire);
        await acceptKeyShare(wire, payload);
      } catch {
        /* eskirgan yoki o'qib bo'lmaydigan key-share e'tiborga olinmaydi */
      }
    }
  }

  function getIdentityPublicJwk(): EcPublicJwk {
    return material.publicKeyJwk;
  }

  return {
    getIdentityPublicJwk,
    async getSigningKey() {
      return material.ecdsaPrivate;
    },
    async getMasterKey() {
      return master.key;
    },
    verifyKeyFor,
    getScopeKey,
    getScopeKeyId,
    resolveKeyById,
    keyForWire,
    ensureKey,
    rememberIdentity,
    getKnownIdentity,
    acceptKeyShare,
    replayKeyShares,
  };
}
