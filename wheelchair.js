// Wheelchair routes and your wheelchair pace (Idea C in PLAN.md).
//
// Routes come from FOSSGIS's free Valhalla router (the one openstreetmap.org
// uses), with its walking costing set to "wheelchair": it avoids steps and
// steep slopes where OpenStreetMap has them marked. No key is needed; like the
// other free map services it's for light use, so routes are cached.
//
// Safety rule: a wheelchair route is never guessed. If no route comes back,
// the app says so instead of drawing a straight line that could cross stairs.

const WHEELCHAIR_ROUTE_URL = "https://valhalla1.openstreetmap.de/route";

// The app's building points are approximate entrances, so the router may look
// this far from each point for an accessible path to start or end on; with 0,
// a point that lands on a stairway gives "no route" for an accessible building.
const WHEELCHAIR_SEARCH_RADIUS_METERS = 30;

function wheelchairRouteBody(from, to) {
  return JSON.stringify({
    locations: [
      { lat: from.lat, lon: from.lng, radius: WHEELCHAIR_SEARCH_RADIUS_METERS },
      { lat: to.lat, lon: to.lng, radius: WHEELCHAIR_SEARCH_RADIUS_METERS },
    ],
    costing: "pedestrian",
    costing_options: { pedestrian: { type: "wheelchair" } },
    units: "kilometers",
  });
}

// Valhalla's route line: Google's encoded polyline format with 6 decimal places.
function decodeValhallaShape(shape) {
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let byte;
    do {
      byte = shape.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < shape.length) {
    lat += next();
    lng += next();
    points.push([lat / 1e6, lng / 1e6]);
  }
  return points;
}

// Valhalla's answer as { path, meters, seconds }, or null when it found no route.
function parseWheelchairRoute(json) {
  const trip = json?.trip;
  const leg = trip?.legs?.[0];
  if (!trip?.summary || typeof leg?.shape !== "string") return null;
  const path = decodeValhallaShape(leg.shape);
  if (path.length < 2) return null;
  return { path, meters: trip.summary.length * 1000, seconds: trip.summary.time };
}

// ---- Your wheelchair pace, kept apart from walks and rides ----

// Wheelchair trips look like walks: { from, to, seconds, meters, … }.
function parseWheelchairTrips(json) {
  return parseWalks(json);
}

const MIN_PACE_WHEELCHAIR_TRIPS = 3;
// Slower than this you barely moved; faster, the location probably jumped (or
// you were on a bus). Wide enough for manual and power chairs.
const MIN_WHEELCHAIR_MPH = 0.5;
const MAX_WHEELCHAIR_MPH = 8;

// Your wheelchair speed once there are 3 trips that look real; until then the
// router's time is used. Returns { mph, metersPerSecond, trips, isYours }.
function wheelchairSpeed(trips) {
  const speed = averageSpeedMph(trips, MIN_WHEELCHAIR_MPH, MAX_WHEELCHAIR_MPH);
  const counted = speed ? speed.trips : 0;
  if (counted < MIN_PACE_WHEELCHAIR_TRIPS) return { mph: null, metersPerSecond: null, trips: counted, isYours: false };
  return { mph: speed.mph, metersPerSecond: speed.mph / METERS_PER_SECOND_TO_MPH, trips: counted, isYours: true };
}

// Minutes for a wheelchair route: at your speed once you have one, otherwise
// the router's own time.
function wheelchairMinutes(routeSeconds, meters, speed) {
  const seconds = speed.isYours ? meters / speed.metersPerSecond : routeSeconds;
  return Math.max(1, Math.round(seconds / 60));
}

function describeWheelchairSpeed(speed) {
  if (speed.isYours) return `Using your wheelchair pace: ${speed.mph.toFixed(1)} mph from ${speed.trips} timed trips.`;
  const left = MIN_PACE_WHEELCHAIR_TRIPS - speed.trips;
  return `Wheelchair times use the accessible route's estimate. Time ${left} more trip${left === 1 ? "" : "s"} to use your own pace.`;
}

// Shown with wheelchair routes: what the map data can't promise.
const WHEELCHAIR_DATA_NOTE =
  "Routes avoid steps and steep slopes that OpenStreetMap knows about; ramps, curb cuts and step-free entrances may be missing from the map.";
