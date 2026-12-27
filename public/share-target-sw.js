/* Android Chrome PWA Share Target handler for payment screenshots.
 * Intercepts POST multipart/form-data to /share-target, caches the shared image
 * locally in Cache Storage, and redirects to /#/add?shared=screenshot.
 * Zero data leaves the device during handoff.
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
