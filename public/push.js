/* Shows notifications while the page is closed, and opens the right page on a tap. It never answers for the page itself. */
self.addEventListener('push', (event) => {
  const { title, body, path, tag } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, { body, tag, renotify: true, data: { path }, icon: '/icons/icon-192.png', lang: 'de' }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data.path, self.location.origin).href;
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // A round that is running is not taken away: the message opens beside it.
    const free = pages.find((page) => !new URL(page.url).pathname.startsWith('/room/'));
    try {
      if (free) return await (await free.navigate(url)).focus();
    } catch { /* this browser lets no page be sent elsewhere */ }
    return self.clients.openWindow(url);
  })());
});
