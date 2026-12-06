const CACHE = "lung-lice-alert-v6";
const APP_FILES = ["./", "./index.html", "./styles.css", "./app.js", "./manifest.webmanifest"];
const ASSETS = ["./assets/logo.png", "./assets/linda-treatment.png", "./assets/linda-portrait.png", "./assets/icon-192.png", "./assets/icon-512.png"];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll([...APP_FILES, ...ASSETS]);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("lung-lice-alert-") && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Always check the network first for pages and code so GitHub updates appear
// without users having to manually clear Safari's website data.
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isAppFile = request.mode === "navigate" || /\.(html|css|js|webmanifest)$/.test(url.pathname);
  if (isAppFile) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request, { cache: "no-store" });
        if (response && response.ok) cache.put(request, response.clone());
        return response;
      } catch (error) {
        return (await cache.match(request)) || (await cache.match("./index.html"));
      }
    })());
    return;
  }

  // Images and other static assets can use cache-first for faster loading.
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response && response.ok) (await caches.open(CACHE)).put(request, response.clone());
    return response;
  })());
});
