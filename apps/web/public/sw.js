/* 50gram service worker: ilova yopiq bo'lganda qo'ng'iroq va xabar bildirishnomasi. */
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
  const isCall = incoming.kind === 'call' || (!incoming.kind && /qo.?ng.?iroq/i.test(incoming.title || ''));
  const title = incoming.title || (isCall ? 'Kiruvchi video qo‘ng‘iroq' : 'Yangi xabar');
  const body = incoming.body || (isCall ? 'Qo‘ng‘iroqni qabul qilish uchun 50gramni oching.' : '50gramni ochib xabarni o‘qing.');
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon.svg',
      badge: '/icon.svg',
      tag: incoming.tag || (isCall ? '50gram-incoming-call' : `50gram-message-${incoming.chatId || 'chat'}`),
      renotify: true,
      requireInteraction: isCall,
      vibrate: isCall ? [200, 100, 200] : [100],
      data: {
        url: incoming.url || '/chats/',
        kind: isCall ? 'call' : 'message',
        chatId: incoming.chatId || null,
      },
      actions: isCall
        ? [
            { action: 'open', title: 'Qabul qilish' },
            { action: 'dismiss', title: 'Rad etish' },
          ]
        : [
            { action: 'open', title: 'Ochish' },
            { action: 'dismiss', title: 'Yopish' },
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
