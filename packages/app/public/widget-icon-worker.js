self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.destination !== "image" || request.mode !== "no-cors")
    return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const match = /^\/_messenger\/widget-icons\/([^/]+)\/[a-f0-9]{64}\.opaque$/.exec(url.pathname);
  if (!match) return;
  event.respondWith(
    caches
      .match(request, { cacheName: "messenger-widget-icons:" + match[1] })
      .then((response) => (response?.type === "opaque" ? response : Response.error())),
  );
});
