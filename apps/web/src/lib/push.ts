/** Ilova yopiq bo'lganda xabar va qo'ng'iroq bildirishnomasi (Web Push). */
import { api } from '@/lib/api';
import { getIdentity } from '@/runtime';

const VAPID_CACHE_KEY = '50gram-push-vapid';

function base64UrlToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export type PushStatus = 'enabled' | 'unsupported' | 'denied' | 'unconfigured' | 'failed';

/** Foydalanuvchi kirganida chaqiriladi; yopiq ilova uchun obunani tayyorlaydi. */
export async function enableCallNotifications(): Promise<PushStatus> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'denied') return 'denied';

  const { publicKey } = await api.push.publicKey();
  if (!publicKey) return 'unconfigured';

  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';

  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const applicationServerKey = base64UrlToUint8Array(publicKey).buffer;
  let subscription = await registration.pushManager.getSubscription();
  // Kalit almashganda eski obuna ishlamaydi: qayta obuna bo'lamiz.
  if (subscription && localStorage.getItem(VAPID_CACHE_KEY) !== publicKey) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  });
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) return 'failed';
  await api.push.subscribe({
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    deviceId: getIdentity()?.deviceId,
  });
  localStorage.setItem(VAPID_CACHE_KEY, publicKey);
  return 'enabled';
}

/** Eski nom saqlanmoqda, lekin obuna endi xabarlar uchun ham ishlatiladi. */
export const enablePushNotifications = enableCallNotifications;
