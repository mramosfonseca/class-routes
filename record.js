// Helpers for the Record tab (Idea B in PLAN.md): which leg to suggest, naming
// where a free trip started and ended, and reminding you to stop one.

// Which of today's legs to suggest recording: the first one going to a class
// that hasn't started yet (legs are { arriveBy: minutes since midnight, or
// null for the walk back to your starting point }). Falls back to the first leg.
function suggestLegIndex(legs, nowMinute) {
  const next = legs.findIndex((leg) => leg.arriveBy !== null && leg.arriveBy > nowMinute);
  return next === -1 ? 0 : next;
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
