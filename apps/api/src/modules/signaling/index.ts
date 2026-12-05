/** Signaling modulining ochiq kontrakti. */
import type { ID, SignalEnvelope } from '@50gram/shared';
import type { Env } from '../../types';
import { internalSecret, parseSignalEnvelope } from './protocol';

export { SignalRoom } from './room';
export { isValidDeviceId } from './protocol';

export interface PublishSignalOptions {
  excludeDeviceId?: string;
  excludeUserId?: ID;
  /** Server tomonidan yuborilgan relay egasi (ack huquqi uchun). */
  ownerUserId?: ID;
}

/** REST handlerlar signal konvertlarini shu yordamchi orqali tarqatadi. */
export async function publishSignal(
  env: Env,
  envelope: SignalEnvelope,
  options: PublishSignalOptions = {},
): Promise<void> {
  if (!parseSignalEnvelope(envelope)) {
    console.warn('Invalid signal envelope ignored');
    return;
  }
  try {
    const namespace = env.SIGNAL;
    const stub = namespace.get(namespace.idFromName('global'));
    const response = await stub.fetch('https://signal/publish', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': internalSecret(env),
      },
      body: JSON.stringify({ envelope, ...options }),
    });
    if (!response.ok) console.error('Signal publish failed', response.status);
  } catch (error) {
    console.error('Signal publish error', error instanceof Error ? error.message : 'unknown');
  }
}
