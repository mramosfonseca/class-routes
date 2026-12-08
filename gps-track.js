// Cleaning a walk's or ride's GPS readings into distance and time stopped
// (Idea B in PLAN.md). Phone locations jitter by several meters and sometimes
// jump, so each reading goes through these steps:
//   1. drop readings the phone itself says are poor (accuracy worse than 25 m);
//   2. drop jumps that would need an impossible speed for walking or biking;
//   3. smooth the rest with a small Kalman filter, which blends each reading
//      with where you probably are and trusts accurate readings more;
//   4. count distance once the smoothed position has moved 5 m;
//   5. standing still (staying within a few meters for 15 s or more) adds
//      time but no distance; that time is kept as "time stopped".
// Stops still count toward pace: they're part of how long a route takes.

const MAX_READING_ACCURACY_METERS = 25;
// Faster than this between two readings is a GPS jump, not real movement.
const MAX_TRACK_SPEED_METERS_PER_SECOND = { walk: 4, bike: 13 };
// How fast the filter expects you might change speed; lower smooths more.
const TRACK_SMOOTHING_METERS_PER_SECOND = { walk: 1.5, bike: 4 };
const TRACK_STEP_METERS = 5;
// Staying within this distance of one spot counts as standing still...
const STILL_RADIUS_METERS = 8;
// ...once it lasts this long.
const STILL_SECONDS = 15;

// A new, empty track for "walk" or "bike". Tracks are plain objects; each
// function returns a new one instead of changing the old.
function createTrack(mode) {
  return {
    mode: mode === "bike" ? "bike" : "walk",
    meters: 0,
    stoppedSeconds: 0,
    // Each wait of STILL_SECONDS or more: { seconds, lat, lng }. Kept only in
    // memory; the timer turns the place into a nearby name before saving.
    stops: [],
    // The smoothed points where distance was counted, for saving a route
    // (Idea A). Kept in memory; saved only if you choose to.
    path: [],
    position: null, // the smoothed { lat, lng }
    variance: null, // how unsure the smoothed position is, in square meters
    lastReading: null, // the last raw reading kept, for spotting jumps
    lastCounted: null, // where distance was last added from
    stillAnchor: null, // where you might be standing still, and since when
    stillSince: null,
    lastTime: null,
  };
}

// Adds one reading { lat, lng, accuracy (meters), time (ms) } to a track.
// measure(a, b) gives the meters between two points.
function addReading(track, reading, measure) {
  const { lat, lng, accuracy, time } = reading;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(time)) return track;
  if (!(accuracy <= MAX_READING_ACCURACY_METERS)) return track;
  if (track.lastReading) {
    const seconds = (time - track.lastReading.time) / 1000;
    if (seconds <= 0) return track;
    if (measure(track.lastReading, reading) / seconds > MAX_TRACK_SPEED_METERS_PER_SECOND[track.mode]) return track;
  }

  // Kalman filter: grow the uncertainty with time, then move toward the
  // reading by how much more it's trusted than the current guess.
  let position;
  let variance;
  if (track.position === null) {
    position = { lat, lng };
    variance = accuracy * accuracy;
  } else {
    const seconds = (time - track.lastTime) / 1000;
    const q = TRACK_SMOOTHING_METERS_PER_SECOND[track.mode];
    const predicted = track.variance + seconds * q * q;
    const gain = predicted / (predicted + accuracy * accuracy);
    position = {
      lat: track.position.lat + gain * (lat - track.position.lat),
      lng: track.position.lng + gain * (lng - track.position.lng),
    };
    variance = (1 - gain) * predicted;
  }

  const next = { ...track, position, variance, lastReading: { lat, lng, time }, lastTime: time };

  // Standing still: while you stay near the anchor, no distance is added.
  if (next.stillAnchor && measure(next.stillAnchor, position) <= STILL_RADIUS_METERS) {
    return next;
  }
  // You moved away: a long enough wait there counts as time stopped.
  if (next.stillAnchor && (time - next.stillSince) / 1000 >= STILL_SECONDS) {
    const seconds = (time - next.stillSince) / 1000;
    next.stoppedSeconds += seconds;
    next.stops = [...next.stops, { seconds, lat: next.stillAnchor.lat, lng: next.stillAnchor.lng }];
  }
  next.stillAnchor = position;
  next.stillSince = time;

  if (next.lastCounted === null) {
    next.lastCounted = position;
    next.path = [position];
  } else {
    const step = measure(next.lastCounted, position);
    if (step >= TRACK_STEP_METERS) {
      next.meters += step;
      next.lastCounted = position;
      next.path = [...next.path, position];
    }
  }
  return next;
}

// The track's totals at the end of a trip, counting a wait that's still going
// on: { meters, stoppedSeconds, stops, path }.
function finishTrack(track, endTime) {
  let { stoppedSeconds, stops } = track;
  if (track.stillSince !== null && (endTime - track.stillSince) / 1000 >= STILL_SECONDS) {
    const seconds = (endTime - track.stillSince) / 1000;
    stoppedSeconds += seconds;
    stops = [...stops, { seconds, lat: track.stillAnchor.lat, lng: track.stillAnchor.lng }];
  }
  return { meters: track.meters, stoppedSeconds, stops, path: track.path };
}
