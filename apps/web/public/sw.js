/* TheQueue app service worker: makes the site installable and shows a
   friendly page when there's no connection. Pages and data always come from
   the network, so nothing goes stale; only the offline page is stored. */
const CACHE = "thequeue-offline-v1";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll([OFFLINE_URL, "/icons/icon-192.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.mode !== "navigate") return; // API, sockets, images: untouched
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/overlay")) return;
  event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
});
