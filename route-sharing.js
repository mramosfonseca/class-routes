// Sharing one trip's saved routes (Best, Backup, Previous best) with a friend
// by link or QR code. The friend sees what's coming and taps Import; shared
// routes are kept apart from their own and never replace them. Trips to or
// from a starting point (roughly someone's home) are never shared.
// Points are packed like the bike paths (see unpackBikePoints in bike-map.js).

const ROUTES_LINK_PREFIX = "routes=";
// "Ask a friend for routes": a list of trips only (no paths, no home trips).
const TRIPS_LINK_PREFIX = "trips=";
const MAX_TRIPS_ASKED = 20;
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

// A route carries its own extra time to the friend (5th item; older links lack it).
const packRoute = ({ seconds, meters, date, path, extraMinutes }) => [seconds, meters, date, packPath(path), cleanExtraMinutes(extraMinutes)];

// The "#routes=…" part of a link: up to MAX_ROUTES_PER_SHARE routes for one trip.
function encodeRoutesShare(key, routes) {
  return encodeRoutesForTrips([{ key, routes }]);
}

// Routes for several trips in one link ([{ key, routes }]), at most
// MAX_ROUTES_PER_SHARE routes in all, so it still fits a QR code.
function encodeRoutesForTrips(trips) {
  let room = MAX_ROUTES_PER_SHARE;
  const packed = [];
  for (const { key, routes } of trips) {
    const taken = routes.slice(0, room);
    if (taken.length === 0) continue;
    packed.push([key, taken.map(packRoute)]);
    room -= taken.length;
  }
  return `#${ROUTES_LINK_PREFIX}${toBase64Url(JSON.stringify({ version: 2, trips: packed }))}`;
}

function unpackRoutes(packedRoutes) {
  return (Array.isArray(packedRoutes) ? packedRoutes : [])
    .filter((route) => Array.isArray(route) && Array.isArray(route[3]) && route[3].length <= MAX_ROUTE_POINTS * 2)
    .map(([seconds, meters, date, packed, extraMinutes]) => ({ seconds, meters, date, path: unpackBikePoints(packed), extraMinutes: cleanExtraMinutes(extraMinutes) }))
    .filter((route) => isValidSavedRoute(route) && Number.isFinite(route.date));
}

// Reads a routes link: [{ key, routes }] (version 1 links had one trip), or
// null if it's broken or has no usable route. Home trips are dropped.
function decodeRoutesShare(hash) {
  const text = String(hash ?? "").replace(/^#/, "");
  if (!text.startsWith(ROUTES_LINK_PREFIX)) return null;
  let payload;
  try {
    payload = JSON.parse(fromBase64Url(text.slice(ROUTES_LINK_PREFIX.length)));
  } catch {
    return null;
  }
  const raw =
    payload?.version === 1 ? [[payload.key, payload.routes]] : payload?.version === 2 && Array.isArray(payload.trips) ? payload.trips : [];
  let room = MAX_ROUTES_PER_SHARE;
  const trips = [];
  for (const entry of raw) {
    if (!Array.isArray(entry) || !isShareableTrip(String(entry[0]))) continue;
    const routes = unpackRoutes(entry[1]).slice(0, room);
    if (routes.length === 0) continue;
    trips.push({ key: entry[0], routes });
    room -= routes.length;
  }
  return trips.length > 0 ? trips : null;
}

// ---- Asking a friend for routes ----

// The "#trips=…" part of a link: just which trips you'd like routes for.
function encodeTripList(keys) {
  const trips = [...new Set(keys)].filter(isShareableTrip).slice(0, MAX_TRIPS_ASKED);
  return `#${TRIPS_LINK_PREFIX}${toBase64Url(JSON.stringify({ version: 1, trips }))}`;
}

function decodeTripList(hash) {
  const text = String(hash ?? "").replace(/^#/, "");
  if (!text.startsWith(TRIPS_LINK_PREFIX)) return null;
  try {
    const payload = JSON.parse(fromBase64Url(text.slice(TRIPS_LINK_PREFIX.length)));
    const trips = Array.isArray(payload?.trips) ? payload.trips.map(String).filter(isShareableTrip).slice(0, MAX_TRIPS_ASKED) : [];
    return trips.length > 0 ? trips : null;
  } catch {
    return null;
  }
}

// The trips a friend asked about that you have a Best route for.
function commonTrips(savedRoutes, askedKeys) {
  return askedKeys.filter((key) => savedRoutes[key]?.best);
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
