/* Android Chrome PWA Share Target + W3C Web Push (VAPID) notification handler.
 * - Share Target intercepts POST /share-target screenshots locally.
 * - Web Push receives encrypted RFC 8291 split/invite notifications even when
 *   KhataFlow is completely closed, and opens the target screen when tapped.
 */
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const file = formData.get('screenshot');
          if (file && typeof file !== 'string') {
            const cache = await caches.open('khataflow-shared-image');
            await cache.put(
              'latest-screenshot',
              new Response(file, {
                headers: { 'Content-Type': file.type || 'image/png' },
              }),
            );
          }
        } catch {
          // Ignore malformed share payloads and still open the Add screen
        }
        return Response.redirect('./#/add?shared=screenshot', 303);
      })(),
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'KhataFlow',
    body: 'You have a new shared split update.',
    url: './#/history',
    tag: 'khataflow-split',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        title: typeof parsed.title === 'string' ? parsed.title : payload.title,
        body: typeof parsed.body === 'string' ? parsed.body : payload.body,
        url: typeof parsed.url === 'string' ? parsed.url : payload.url,
        tag: typeof parsed.tag === 'string' ? parsed.tag : payload.tag,
      };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      icon: './pwa-192x192.png',
      badge: './pwa-192x192.png',
      data: { url: payload.url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || './#/history';

  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of allClients) {
        if ('focus' in client) {
          await client.focus();
          if ('navigate' in client) {
            try {
              await client.navigate(targetUrl);
            } catch {
              // ignore cross-origin navigate restrictions
            }
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});
