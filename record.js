// Helpers for the Record tab (Idea B in PLAN.md): which leg to suggest, naming
// where a free trip started and ended, and reminding you to stop one.

// Every key this app saves in the browser starts with this, so "Delete all my
// data" can find them all, including ones from features since removed.
const APP_STORAGE_PREFIX = "class-routes.";

function appStorageKeys(allKeys) {
  return allKeys.filter((key) => key.startsWith(APP_STORAGE_PREFIX));
}

// Which of today's legs to suggest recording: the first one going to a class
// that hasn't started yet (legs are { arriveBy: minutes since midnight, or
// null for the walk back to your starting point }). Falls back to the first leg.
function suggestLegIndex(legs, nowMinute) {
  const next = legs.findIndex((leg) => leg.arriveBy !== null && leg.arriveBy > nowMinute);
  return next === -1 ? 0 : next;
}

// A class trip counts only if you start within this distance of where it
// begins; farther away, the timer offers to record a free trip instead.
const START_RADIUS_METERS = 100;

// How far you are from where a trip begins, and whether that's close enough.
function startCheck(point, origin, measure) {
  const meters = measure(point, origin);
  return { meters, isNear: meters <= START_RADIUS_METERS };
}

// A free trip's start or end is named after the closest known place within
// this distance; farther away it's just "Somewhere".
const FREE_TRIP_PLACE_METERS = 150;

function nearestPlaceName(point, places, measure) {
  let best = null;
  let bestMeters = FREE_TRIP_PLACE_METERS;
  for (const place of places) {
    const meters = measure(point, place);
    if (meters <= bestMeters) {
      best = place;
      bestMeters = meters;
    }
  }
  return best ? best.name : "Somewhere";
}

// A free trip ends only when you press Stop; after standing still this long,
// the timer asks whether you meant to stop.
const FREE_TRIP_REMINDER_SECONDS = 10 * 60;

function shouldRemindToStop(track, now) {
  return track.stillSince !== null && (now - track.stillSince) / 1000 >= FREE_TRIP_REMINDER_SECONDS;
}

// What made you stop, picked after a trip. "My choice" stops (coffee, talking)
// aren't roadblocks, so they don't count toward your usual delays.
const STOP_REASONS = {
  light: "Traffic light",
  crowd: "Crowd",
  construction: "Construction",
  weather: "Weather",
  choice: "My choice",
};

// Your usual roadblocks from labeled stops, most frequent first:
// [{ near, averageSeconds, count }], at most `limit`.
function usualDelays(trips, limit = 3) {
  const byPlace = new Map();
  for (const trip of trips) {
    for (const stop of trip.stops ?? []) {
      if (!stop.reason || stop.reason === "choice" || !Object.hasOwn(STOP_REASONS, stop.reason)) continue;
      const entry = byPlace.get(stop.near) ?? { near: stop.near, total: 0, count: 0 };
      entry.total += stop.seconds;
      entry.count += 1;
      byPlace.set(stop.near, entry);
    }
  }
  return [...byPlace.values()]
    .sort((a, b) => b.count - a.count || b.total - a.total)
    .slice(0, limit)
    .map(({ near, total, count }) => ({ near, averageSeconds: total / count, count }));
}
