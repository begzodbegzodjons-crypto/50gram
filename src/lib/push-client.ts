/**
 * 50gram — Web Push klient yordamchisi.
 *
 * Service Worker ro'yxati + push obunasi + serverga saqlash.
 * iOS Safari 16.4+: faqat "Uyga qo'shilgan" (A2HS) PWA uchun ishlaydi va
 * ruxsat so'rovi foydalanuvchi tegishidan (gesture) kelishi shart.
 */

export type PushEnsureResult = "subscribed" | "need-permission" | "denied" | "unsupported" | "server-off" | "error";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** SW ro'yxatdan o'tkazish (bir marta). Barcha sahifalarda chaqiriladi. */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    // yangilanishni faollashtirish
    reg.addEventListener("updatefound", () => undefined);
    return reg;
  } catch {
    return null;
  }
}

/** Ruxsat allaqachon berilgan bo'lsa — jim obuna. Yo'q bo'lsa "need-permission". */
export async function ensurePushSubscription(): Promise<PushEnsureResult> {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission === "default") return "need-permission";
  return subscribePush();
}

/** Foydalanuvchi tugmasidan (gesture) chaqiriladi — ruxsat so'raydi. */
export async function subscribePush(): Promise<PushEnsureResult> {
  if (!pushSupported()) return "unsupported";
  try {
    let perm = Notification.permission;
    if (perm === "default") perm = await Notification.requestPermission();
    if (perm !== "granted") return "denied";

    const reg = (await navigator.serviceWorker.ready) || (await registerServiceWorker());
    if (!reg || !reg.pushManager) return "unsupported";

    const keyRes = await fetch("/api/push/key", { cache: "no-store" });
    if (!keyRes.ok) return "server-off";
    const { publicKey } = (await keyRes.json()) as { publicKey: string | null };
    if (!publicKey) return "server-off";

    const existing = await reg.pushManager.getSubscription();
    const sub =
      existing ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
      }));

    const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    const res = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
    });
    if (!res.ok) return "server-off";
    return "subscribed";
  } catch {
    return "error";
  }
}

/** Obunani bekor qilish (chiqish paytida). */
export async function unsubscribePush(): Promise<void> {
  if (!pushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;
    await fetch("/api/push/subscribe", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    }).catch(() => undefined);
    await sub.unsubscribe();
  } catch {
    /* ignore */
  }
}
