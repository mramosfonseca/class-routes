// Sharing one trip's saved routes (Best, Backup, Previous best) with a friend
// by link or QR code. The friend sees what's coming and taps Import; shared
// routes are kept apart from their own and never replace them. Trips to or
// from a starting point (roughly someone's home) are never shared.
// Points are packed like the bike paths (see unpackBikePoints in bike-map.js).

const ROUTES_LINK_PREFIX = "routes=";
const MAX_ROUTES_PER_SHARE = 3;
const MAX_SHARED_ROUTES_STORED = 100;
const MAX_ROUTE_POINTS = 2000;
const SHAREABLE_TRIP_KEY = /^(walk|bike|wheelchair):[a-z0-9-]+>[a-z0-9-]+$/;

function isShareableTrip(key) {
  return SHAREABLE_TRIP_KEY.test(key) && !/(^|[:>])start(>|$)/.test(key);
}

// [[lat, lng], …] → [lat, lng, Δlat, Δlng, …] in whole 0.00001° steps.
function packPath(path) {
  const packed = [];
  let lastLat = 0;
  let lastLng = 0;
  for (const [lat, lng] of path) {
    const scaledLat = Math.round(lat * 100000);
    const scaledLng = Math.round(lng * 100000);
    packed.push(scaledLat - lastLat, scaledLng - lastLng);
    lastLat = scaledLat;
    lastLng = scaledLng;
  }
  return packed;
}

// The "#routes=…" part of a link: up to MAX_ROUTES_PER_SHARE routes for one trip.
function encodeRoutesShare(key, routes) {
  const payload = {
    version: 1,
    key,
    routes: routes.slice(0, MAX_ROUTES_PER_SHARE).map(({ seconds, meters, date, path }) => [seconds, meters, date, packPath(path)]),
  };
  return `#${ROUTES_LINK_PREFIX}${toBase64Url(JSON.stringify(payload))}`;
}

// Reads a routes link: { key, routes } or null if it's broken, for a home
// trip, or has no usable route.
function decodeRoutesShare(hash) {
  const text = String(hash ?? "").replace(/^#/, "");
  if (!text.startsWith(ROUTES_LINK_PREFIX)) return null;
  let payload;
  try {
    payload = JSON.parse(fromBase64Url(text.slice(ROUTES_LINK_PREFIX.length)));
  } catch {
    return null;
  }
  if (!payload || payload.version !== 1 || !isShareableTrip(String(payload.key)) || !Array.isArray(payload.routes)) return null;
  const routes = payload.routes
    .slice(0, MAX_ROUTES_PER_SHARE)
    .filter((route) => Array.isArray(route) && Array.isArray(route[3]) && route[3].length <= MAX_ROUTE_POINTS * 2)
    .map(([seconds, meters, date, packed]) => ({ seconds, meters, date, path: unpackBikePoints(packed) }))
    .filter((route) => isValidSavedRoute(route) && Number.isFinite(route.date));
  return routes.length > 0 ? { key: payload.key, routes } : null;
}

// Shared routes you imported: [{ key, seconds, meters, date, path, receivedAt }].
function parseSharedRoutes(json) {
  let saved;
  try {
    saved = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) return [];
  return saved.filter((route) => route && isShareableTrip(String(route.key)) && isValidSavedRoute(route)).slice(-MAX_SHARED_ROUTES_STORED);
}

// Adds imported routes for a trip, skipping ones already there (importing a
// link twice adds nothing). Returns { sharedRoutes, added }.
function addSharedRoutes(sharedRoutes, key, routes, now = Date.now()) {
  const known = new Set(sharedRoutes.map((route) => `${route.key}|${route.date}|${route.meters}`));
  const fresh = routes
    .filter((route) => !known.has(`${key}|${route.date}|${route.meters}`))
    .map((route) => ({ ...route, key, receivedAt: now }));
  return { sharedRoutes: [...sharedRoutes, ...fresh].slice(-MAX_SHARED_ROUTES_STORED), added: fresh.length };
}
