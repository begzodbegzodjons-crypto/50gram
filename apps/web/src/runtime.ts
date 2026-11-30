/**
 * Ilova darajasidagi yig'ish nuqtasi: har bir feature faqat ochiq kontrakt orqali ulanadi.
 * Modullar bir-birini import qilmaydi — bog'liqliklar shu yerda inyeksiyalanadi.
 */
import type { Identity, User } from '@50gram/shared';
import { featureBus } from '@/core/event-bus';
import { createSignalingClient } from '@/core/signaling';
import { createLocalIdentity, createP2PEngine } from '@/features/p2p';
import { createCaptureFeature } from '@/features/capture';
import { createCallsFeature, prewarmCalls } from '@/features/calls';
import { createLiveFeature } from '@/features/live';

export const signaling = createSignalingClient();
export const engine = createP2PEngine();
export const capture = createCaptureFeature();
export const calls = createCallsFeature();
export const live = createLiveFeature();

let currentIdentity: Identity | null = null;
let started = false;

export function getIdentity(): Identity | null {
  return currentIdentity;
}

export async function startRuntime(user: User): Promise<Identity> {
  if (started && currentIdentity) return currentIdentity;
  const identity = await createLocalIdentity({
    userId: user.id,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
  });
  await signaling.connect(user.id, identity.deviceId);
  await engine.start(identity, signaling);
  capture.init({ engine });
  calls.init({ engine, signaling });
  prewarmCalls();
  live.init({ engine, signaling });
  currentIdentity = identity;
  started = true;
  featureBus.emit('p2p:ready', identity);
  return identity;
}

export function stopRuntime(): void {
  capture.cancel();
  calls.endCall();
  live.leaveRoom();
  engine.stop();
  signaling.close();
  currentIdentity = null;
  started = false;
}
