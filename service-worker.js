// The offline helper (Idea D in PLAN.md). The browser runs it between the app
// and the network:
//   - the app's own files and Leaflet: network first, so you always get the
//     newest version when online, and the last copy you opened when offline;
//   - map tiles: cache first, keeping at most MAX_TILES you've actually seen
//     (OpenStreetMap's rules ask apps not to download areas in bulk);
//   - routes and address searches you've already made: network first, with the
//     last answer used when offline. Wheelchair routes are POST requests, which
//     browsers can't cache, so offline they say so instead of guessing.
// Your saved classes and trips are separate (browser storage), not in here.

// Replaced with the commit by publish-site.sh, so each publish is a new version.
const CACHE_VERSION = "8570e37";
const APP_CACHE = `class-routes-app-${CACHE_VERSION}`;
const TILE_CACHE = "class-routes-tiles";
const DATA_CACHE = "class-routes-data";
const MAX_TILES = 400;
const MAX_DATA_ENTRIES = 200;

const TILE_HOST = /(^|\.)tile\.openstreetmap\.org$/;
const DATA_HOSTS = ["routing.openstreetmap.de", "nominatim.openstreetmap.org"];
const LIBRARY_HOST = "cdnjs.cloudflare.com";

self.addEventListener("install", () => {
  // Use the new version right away instead of waiting for every tab to close.
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  // Remove caches from older versions of the app.
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("class-routes-app-") && name !== APP_CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return; // POST (wheelchair routes) goes straight to the network
  const url = new URL(request.url);
  if (url.origin === self.location.origin || url.hostname === LIBRARY_HOST) {
    event.respondWith(networkFirst(request, APP_CACHE));
  } else if (TILE_HOST.test(url.hostname)) {
    event.respondWith(cacheFirst(request, TILE_CACHE, MAX_TILES));
  } else if (DATA_HOSTS.includes(url.hostname)) {
    event.respondWith(networkFirst(request, DATA_CACHE, MAX_DATA_ENTRIES));
  }
});

async function networkFirst(request, cacheName, limit = null) {
  const cache = await caches.open(cacheName);
  try {
    // For the page itself, always ask the server whether there's a newer one
    // (the browser may otherwise reuse its copy for up to 10 minutes after a
    // publish, which would also bring back the old scripts it points to).
    const response = await fetch(request, request.mode === "navigate" ? { cache: "no-cache" } : undefined);
    if (response.ok) {
      await cache.put(request, response.clone());
      if (limit) await trim(cache, limit);
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: request.mode === "navigate" });
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(request, cacheName, limit) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    await trim(cache, limit);
  }
  return response;
}

// Keeps a cache to at most `limit` entries, dropping the oldest first.
async function trim(cache, limit) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - limit))) await cache.delete(key);
}
