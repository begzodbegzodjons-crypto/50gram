/**
 * 50gram Service Worker (sw.js)
 *
 * Vazifalari:
 *  1. Web Push — kiruvchi QO'NG'IROQ va XABAR bildirishnomalari
 *     (ilova yopiq yoki fonda turganda ham tizim darajasida jiringlaydi).
 *  2. notificationclick — bildirishnomadan bosilganda ilovani ochadi/fokuslaydi
 *     (qo'ng'iroq "Javob" tugmasi — darhol qabul qilish bilan).
 *  3. Statik resurslar keshi — takroriy yuklashlar tezlashadi.
 *
 * Faqat statik keshlanadi; /api/* HECH QACHON keshlanmaydi.
 */

const VERSION = "g50-sw-v3";
const STATIC_CACHE = `${VERSION}-static`;

/* Keshlanadigan statik yo'llar (prefiks bo'yicha) */
const CACHEABLE = [
  "/_next/static/",
  "/_next/image",
  "/logo-",
  "/icon-",
  "/hero-",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n !== STATIC_CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

/* ------------------------------------------------------------------ */
/*  Fetch: statik — stale-while-revalidate, /api — hech qachon          */
/* ------------------------------------------------------------------ */

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/api/")) return; // har doim tarmoq
    if (!CACHEABLE.some((p) => url.pathname.startsWith(p))) return;
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        const cached = await cache.match(req);
        const network = fetch(req)
          .then((res) => {
            if (res && res.ok) cache.put(req, res.clone()).catch(() => undefined);
            return res;
          })
          .catch(() => undefined);
        if (cached) {
          event.waitUntil(network);
          return cached;
        }
        const res = await network;
        return res || new Response("", { status: 504 });
      })(),
    );
    return;
  }

  // Google Fonts va boshqa CORS statik — kesh-first (tezlik)
  if (url.hostname === "fonts.gstatic.com" || url.hostname === "fonts.googleapis.com") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone()).catch(() => undefined);
          return res;
        } catch {
          return cached || new Response("", { status: 504 });
        }
      })(),
    );
  }
});

/* ------------------------------------------------------------------ */
/*  Push                                                               */
/* ------------------------------------------------------------------ */

const ICON = "/icon-192.png";

async function visibleClients() {
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return all.filter((c) => c.visibilityState === "visible");
}

async function allClients() {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true });
}

async function postToPages(data) {
  const all = await allClients();
  for (const c of all) {
    try {
      c.postMessage(data);
    } catch {
      /* yopilgan klient */
    }
  }
}

self.addEventListener("push", (event) => {
  let data = null;
  try {
    if (event.data) data = event.data.json();
  } catch {
    data = null;
  }
  if (!data || !data.type) return; // test/bosh push

  event.waitUntil(
    (async () => {
      const visible = await visibleClients();
      // Ilova ekranda ochiq — tizim bildirishnomasi shart emas, sahifaga xabar beramiz
      // (sahifa darhol ko'rsatadi: qo'ng'iroq oynasi / toast / badge).
      await postToPages({ type: "push", push: data });
      if (visible.length > 0) return;

      if (data.type === "call") {
        const name = data.callerName || "50gram";
        const kindLabel = data.callKind === "video" ? "Video" : "Ovozli";
        await self.registration.showNotification(`${kindLabel} qo'ng'iroq · ${name}`, {
          body: "Javob berish uchun bosing",
          tag: `call-${data.callId}`,
          renotify: true,
          requireInteraction: true,
          icon: ICON,
          badge: ICON,
          vibrate: [400, 150, 400, 150, 400, 800],
          data: { url: `/app/chats?call=${encodeURIComponent(data.callId)}`, callId: data.callId },
          actions: [
            { action: "accept", title: "Javob berish" },
            { action: "decline", title: "Rad etish" },
          ],
        });
        return;
      }

      if (data.type === "call-cancelled") {
        await self.registration.getNotifications({ tag: `call-${data.callId}` }).then((ns) => ns.forEach((n) => n.close()));
        return;
      }

      if (data.type === "message") {
        await self.registration.showNotification(data.senderName || "50gram", {
          body: data.text || "Yangi xabar",
          tag: `chat-${data.chatId}`,
          renotify: true,
          icon: ICON,
          badge: ICON,
          data: { url: `/app/chats?c=${encodeURIComponent(data.chatId)}` },
        });
      }
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  const n = event.notification;
  n.close();
  const base = (n.data && n.data.url) || "/app/chats";
  let url = base;
  if (event.action === "accept" && n.data && n.data.callId) {
    url = `${base}${base.includes("?") ? "&" : "?"}act=accept`;
  }
  if (event.action === "decline") return; // rad — shunchaki yopiladi

  event.waitUntil(
    (async () => {
      const all = await allClients();
      const target = url.startsWith("/") ? new URL(url, self.location.origin).toString() : url;
      for (const c of all) {
        try {
          const cUrl = new URL(c.url);
          if (cUrl.pathname.startsWith("/app")) {
            await c.focus();
            c.postMessage({ type: "navigate", url });
            return;
          }
        } catch {
          /* ignore */
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
