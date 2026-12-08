// PhaseBound's service worker: makes the game installable and lets it start offline.
//
// - Pages: network first, so a new version shows as soon as you're online; the cached page
//   when you're not.
// - Built code (file names carry a content hash, like main-AB12cd34.js): cache first. A new
//   build has new names, so a cached file is never stale.
// - Navigation meshes: network first too. They are rebuilt whenever an island changes, under
//   the same name, and new code with an old mesh sends bots through walls. The browser's own
//   HTTP cache still makes an unchanged file cheap to check.
// - Everything else (logo, models): served from the cache straight away and refreshed in the
//   background for next time.
const CACHE = "phasebound-v1";
const SHELL = ["./", "manifest.webmanifest", "assets/brand/intro.jpg", "assets/brand/logo.jpg", "icons/icon-192.png"];
const HASHED = /-[A-Za-z0-9_-]{8,}\.(js|css|wasm)$/;
const NAVMESH = /\/assets\/navmesh\//;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// `key` is what the copy is kept under: every page address shares one copy of the page.
async function networkFirst(request, key = request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(key, response.clone());
    return response;
  } catch {
    return (await cache.match(key)) ?? Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const fresh = fetch(request).then(async (response) => {
    if (response.ok) await cache.put(request, response.clone());
    return response;
  });
  if (cached) {
    event.waitUntil(fresh.catch(() => undefined));
    return cached;
  }
  return fresh;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Only our own files; never other sites, and never partial (range) requests.
  if (request.method !== "GET" || url.origin !== self.location.origin || request.headers.has("range")) return;
  if (request.mode === "navigate") event.respondWith(networkFirst(request, "./"));
  else if (NAVMESH.test(url.pathname)) event.respondWith(networkFirst(request));
  else if (HASHED.test(url.pathname)) event.respondWith(cacheFirst(request));
  else event.respondWith(staleWhileRevalidate(request, event));
});
