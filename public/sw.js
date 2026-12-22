/*
 * 50gram — yengil navigatsiya xavfsizlik tarmog'i (service worker).
 * Vazifasi FAQAT bitta: sahifa ochilishida ba'zan keladigan vaqtinchalik
 * 503 (server band) javobini foydalanuvchiga ko'rsatmasdan 2 marta
 * qayta so'rash. Hech narsa keshlanmaydi, POST so'rovlar (shakllar,
 * server-amallar) tegilmaydi — xavfsizlik buzilmaydi.
 */
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  // FAQAT GET navigatsiyalar: sahifa ochish havolalari.
  // POST (forma/server-amal), API fetch, statik fayllar — tegilmaydi.
  if (request.method !== "GET" || request.mode !== "navigate") return;
  if (!request.url.startsWith(self.location.origin)) return;

  event.respondWith(
    (async () => {
      try {
        const first = await fetch(request);
        if (first.status !== 503) return first;
        // Vaqtinchalik 503 — 2 marta qayta urinish (350ms, 700ms)
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 350 * attempt));
          const retry = await fetch(request);
          if (retry.status !== 503) return retry;
        }
        return first;
      } catch (error) {
        // Tarmoq xatosi — brauzerga o'z xolati bilan qaytaramiz
        return new Response("", { status: 504, statusText: "Tarmoq xatosi" });
      }
    })(),
  );
});
