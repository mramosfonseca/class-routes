// "Time between two points": turning what someone types into a place on the
// map (the map drawing and panel are in app.js).
//
// Names of places the app already knows (buildings, study spots, dining halls)
// are matched right here. Anything else, like a street address, is looked up
// with OpenStreetMap's free address search (Nominatim), limited to
// Champaign–Urbana. Its rules ask for at most one search per second and no
// search-as-you-type, so the app searches only when you press Find times.

const TRIP_QUERY_MAX_LENGTH = 100;
const ADDRESS_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
// Champaign–Urbana: west, north, east, south.
const CAMPUS_AREA_BOX = "-88.33,40.16,-88.14,40.05";
const ADDRESS_SEARCH_GAP_MS = 1100;

// How you get around: "walk", "bike" or "wheelchair". Anything else saved
// (including "bus", which the app used to offer) is treated as walking.
const TRAVEL_MODES = ["walk", "bike", "wheelchair"];
function parseTravelMode(json) {
  let mode;
  try {
    mode = JSON.parse(json);
  } catch {
    mode = null;
  }
  return TRAVEL_MODES.includes(mode) ? mode : "walk";
}

// Your starting point (where you begin and end your day), picked on the map and
// saved as { lat, lng }. Returns null if nothing valid was saved.
function parseStartingPoint(json) {
  let saved;
  try {
    saved = JSON.parse(json);
  } catch {
    return null;
  }
  if (!saved || typeof saved !== "object") return null;
  const { lat, lng } = saved;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

// The stops of a day in order: your starting point, your classes, and back to
// your starting point, when there's a starting point and at least one class.
// Each walk goes from one stop to the next.
function dayStops(classesInOrder, startingStop) {
  if (!startingStop || classesInOrder.length === 0) return classesInOrder;
  return [startingStop, ...classesInOrder, startingStop];
}

// Biking: OpenStreetMap's bike router gives the route and how long the ride
// takes; a couple of minutes are added to unlock the bike and lock it up again.
const BIKE_PARKING_MINUTES = 2;
// Used for a straight-line guess when the bike router can't be reached (about 9 mph).
const BIKE_FALLBACK_METERS_PER_SECOND = 4;

// Door-to-door minutes by bike: the ride, plus time to unlock and lock up.
function bikeMinutes(rideSeconds) {
  return Math.max(1, Math.round(rideSeconds / 60)) + BIKE_PARKING_MINUTES;
}

// "9 min by bike, including 2 min to lock up · walking takes 28 min", or "at
// your speed" once bike times come from your timed rides (see bike-rides.js).
function bikeTotalText(minutesByBike, walkMinutes, isYourSpeed) {
  const how = isYourSpeed ? "at your speed" : `including ${BIKE_PARKING_MINUTES} min to lock up`;
  return `${minutesByBike} min by bike, ${how} · walking takes ${walkMinutes} min`;
}

// A point picked by tapping the map ("📍"): it has no name, so it's called a
// dropped pin. Rounded to about 1 m.
const DROPPED_PIN_NAME = "Dropped pin";
function droppedPin(lat, lng) {
  return { lat: Math.round(lat * 100000) / 100000, lng: Math.round(lng * 100000) / 100000, name: DROPPED_PIN_NAME };
}

// What's wrong with a typed place, or "" if it's fine to look up.
function tripQueryError(query, which) {
  const text = query.trim();
  if (text === "") return `Type where you're ${which === "from" ? "starting" : "going"}.`;
  if (text.length > TRIP_QUERY_MAX_LENGTH) return `That's too long; keep it under ${TRIP_QUERY_MAX_LENGTH} characters.`;
  return "";
}

// Lowercase without punctuation or extra spaces, so "Siebel Center!" matches "siebel center".
function simplifyName(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9& ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// A place the app knows whose name matches what was typed: an exact name
// first, then one starting with it, then one containing it (3+ letters).
// places: [{ name, lat, lng }, …]. Returns the place or null.
function findKnownPlace(query, places) {
  const wanted = simplifyName(query);
  if (wanted.length < 3) return null;
  const named = places.map((place) => ({ place, name: simplifyName(place.name) }));
  const match =
    named.find(({ name }) => name === wanted) ??
    named.find(({ name }) => name.startsWith(wanted)) ??
    named.find(({ name }) => name.includes(wanted));
  return match ? match.place : null;
}

// The address search's web address for a typed place.
function addressSearchUrl(query) {
  const params = new URLSearchParams({
    q: query.trim(),
    format: "jsonv2",
    limit: "1",
    countrycodes: "us",
    viewbox: CAMPUS_AREA_BOX,
    bounded: "1",
  });
  return `${ADDRESS_SEARCH_URL}?${params}`;
}

// The search's long place names, shortened to their first two parts, with a
// house number kept on its street:
// "201, North Goodwin Avenue, Urbana, Champaign County, …" → "201 North Goodwin Avenue, Urbana"
function shortAddress(displayName) {
  const parts = [];
  for (const part of displayName.split(",").map((text) => text.trim())) {
    const last = parts[parts.length - 1];
    if (last !== undefined && /^\d+[a-z]?$/i.test(last)) parts[parts.length - 1] = `${last} ${part}`;
    else parts.push(part);
  }
  return parts.slice(0, 2).join(", ");
}

// The address search's answer as { lat, lng, name }, or null if it found nothing.
function parseAddressResults(results) {
  if (!Array.isArray(results) || results.length === 0) return null;
  const lat = Number(results[0].lat);
  const lng = Number(results[0].lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng, name: shortAddress(String(results[0].display_name ?? "")) };
}
