/* 50gram minimal service worker: faqat kiruvchi qo'ng'iroq bildirishnomasi. */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let incoming = {};
  if (event.data) {
    try {
      incoming = event.data.json();
    } catch {
      incoming = { body: event.data.text() };
    }
  }
  const title = incoming.title || 'Kiruvchi video qo‘ng‘iroq';
  const body = incoming.body || 'Qo‘ng‘iroqni qabul qilish uchun 50gramni oching.';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag: '50gram-incoming-call',
      renotify: true,
      requireInteraction: true,
      data: { url: incoming.url || '/chats/' },
      actions: [
        { action: 'open', title: 'Qabul qilish' },
        { action: 'dismiss', title: 'Rad etish' },
      ],
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const url = event.notification.data?.url || '/chats/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          if (client.url !== new URL(url, self.location.origin).href) {
            void client.navigate(url);
          }
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
