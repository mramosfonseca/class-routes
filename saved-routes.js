// Saved routes (Idea A in PLAN.md): up to three recorded paths per trip, so
// the map can show the way you actually go. A trip is a building pair and a
// mode ("walk:siebel>altgeld"). Its slots:
//   best     – the route you chose as optimal (drawn on the map)
//   backup   – your second choice
//   previous – what was Best before, for undoing or changing your mind
// Saved only on this device, never in share links.
// Each route: { path: [[lat, lng], …], seconds, meters, date }.

const SAVED_ROUTE_SLOTS = ["best", "backup", "previous"];
// Points closer than this to the line between their neighbors are dropped.
const SAVED_ROUTE_SIMPLIFY_METERS = 2;

function savedRouteKey(fromId, toId, mode) {
  return `${mode === "bike" || mode === "wheelchair" ? mode : "walk"}:${fromId}>${toId}`;
}

function isValidSavedRoute(route) {
  return (
    route &&
    Array.isArray(route.path) &&
    route.path.length >= 2 &&
    route.path.every((point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)) &&
    Number.isFinite(route.seconds) &&
    Number.isFinite(route.meters)
  );
}

// Reads saved routes, keeping only valid ones and dropping empty trips.
function parseSavedRoutes(json) {
  let saved;
  try {
    saved = JSON.parse(json);
  } catch {
    return {};
  }
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  const result = {};
  for (const [key, slots] of Object.entries(saved)) {
    if (!/^(walk|bike|wheelchair):/.test(key) || !slots || typeof slots !== "object") continue;
    const kept = {};
    for (const slot of SAVED_ROUTE_SLOTS) {
      if (isValidSavedRoute(slots[slot])) kept[slot] = { ...slots[slot], extraMinutes: cleanExtraMinutes(slots[slot].extraMinutes) };
    }
    if (Object.keys(kept).length > 0) result[key] = kept;
  }
  return result;
}

// Each saved route's own extra time (0–15 whole minutes) for that stretch;
// anything else counts as 0.
function cleanExtraMinutes(minutes) {
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= MAX_EXTRA_MINUTES ? minutes : 0;
}

// The extra minutes for a trip: its Best route's own delay, or `fallback`
// (the default slider) when the trip has no saved Best route.
function tripExtraMinutes(slots, fallback) {
  return slots?.best ? cleanExtraMinutes(slots.best.extraMinutes) : fallback;
}

// Changes one saved route's extra time by `change` minutes (kept in 0–15).
function changeRouteExtra(routes, key, slot, change) {
  const route = routes[key]?.[slot];
  if (!route) return routes;
  const extraMinutes = Math.min(MAX_EXTRA_MINUTES, Math.max(0, cleanExtraMinutes(route.extraMinutes) + change));
  return withTripSlots(routes, key, { ...routes[key], [slot]: { ...route, extraMinutes } });
}

// Returns a copy of `routes` with one trip's slots replaced (an empty trip is removed).
function withTripSlots(routes, key, slots) {
  const copy = { ...routes };
  const kept = Object.fromEntries(Object.entries(slots).filter(([, route]) => route));
  if (Object.keys(kept).length === 0) delete copy[key];
  else copy[key] = kept;
  return copy;
}

// Save as best: the old Best becomes Previous best (the old Previous is dropped).
function saveAsBest(routes, key, route) {
  const slots = routes[key] ?? {};
  return withTripSlots(routes, key, { best: route, backup: slots.backup, previous: slots.best ?? slots.previous });
}

// Save as backup: replaces Backup. The first route saved for a trip becomes Best.
function saveAsBackup(routes, key, route) {
  const slots = routes[key] ?? {};
  if (!slots.best) return saveAsBest(routes, key, route);
  return withTripSlots(routes, key, { ...slots, backup: route });
}

// Use previous best: Best and Previous best trade places.
function usePreviousBest(routes, key) {
  const slots = routes[key];
  if (!slots?.previous) return routes;
  return withTripSlots(routes, key, { best: slots.previous, backup: slots.backup, previous: slots.best });
}

// Make backup best: Best and Backup trade places; Previous best is unchanged.
function promoteBackup(routes, key) {
  const slots = routes[key];
  if (!slots?.backup) return routes;
  return withTripSlots(routes, key, { best: slots.backup, backup: slots.best, previous: slots.previous });
}

function deleteSavedSlot(routes, key, slot) {
  const slots = routes[key];
  if (!slots?.[slot]) return routes;
  return withTripSlots(routes, key, { ...slots, [slot]: undefined });
}

// Douglas–Peucker: keeps only the points needed to stay within `meters` of the
// path. points: [{ lat, lng }, …]; returns [[lat, lng], …] rounded to ~1 m.
function simplifyPath(points, meters, measure) {
  const keep = (from, to) => {
    if (to - from < 2) return [from, to];
    let farthest = -1;
    let farthestMeters = 0;
    for (let i = from + 1; i < to; i++) {
      const distance = metersFromSegment(points[i], points[from], points[to], measure);
      if (distance > farthestMeters) {
        farthest = i;
        farthestMeters = distance;
      }
    }
    if (farthestMeters <= meters) return [from, to];
    return [...keep(from, farthest).slice(0, -1), ...keep(farthest, to)];
  };
  if (points.length < 2) return points.map(({ lat, lng }) => [round5(lat), round5(lng)]);
  return keep(0, points.length - 1).map((index) => [round5(points[index].lat), round5(points[index].lng)]);
}

function round5(number) {
  return Math.round(number * 100000) / 100000;
}

// Meters from a point to the segment a–b, using a flat approximation (fine on campus).
function metersFromSegment(point, a, b, measure) {
  const ab = measure(a, b);
  if (ab === 0) return measure(a, point);
  const ap = measure(a, point);
  const bp = measure(b, point);
  // Heron's formula for the triangle's area, then height over the base a–b.
  const s = (ab + ap + bp) / 2;
  const area = Math.sqrt(Math.max(0, s * (s - ab) * (s - ap) * (s - bp)));
  const height = (2 * area) / ab;
  // Past either end of the segment, the nearest point is that end.
  if (ap * ap > ab * ab + bp * bp) return bp;
  if (bp * bp > ab * ab + ap * ap) return ap;
  return height;
}
