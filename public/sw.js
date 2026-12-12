const CACHE = "lifeos-static-v2";
self.addEventListener("install", (event) => { event.waitUntil(self.skipWaiting()); });
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("lifeos-static-") && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  // Cache only public artwork and immutable build assets. Private HTML and API data stay out.
  const publicArt = url.pathname.startsWith("/visuals/") ||
    (url.pathname === "/_next/image" && url.searchParams.get("url")?.startsWith("/visuals/"));
  if (!url.pathname.startsWith("/_next/static/") && !publicArt) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(event.request);
    if (cached) return cached;
    const response = await fetch(event.request);
    if (response.ok) await cache.put(event.request, response.clone());
    return response;
  })());
});
self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let payload = {};
    try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
    const title = typeof payload.title === "string" ? payload.title : "LifeOS";
    const body = typeof payload.body === "string" ? payload.body : "You have a new notification.";
    const url = typeof payload.url === "string" && payload.url.startsWith("/") && !payload.url.startsWith("//")
      ? payload.url : "/fa/notifications";
    await self.registration.showNotification(title, { body, tag: String(payload.tag || "lifeos"), data: { url } });
  })());
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const path = event.notification.data?.url || "/fa/notifications";
    const url = new URL(path, self.location.origin);
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = open.find((client) => new URL(client.url).origin === url.origin);
    if (existing) { await existing.navigate(url.href); await existing.focus(); }
    else await self.clients.openWindow(url.href);
  })());
});
