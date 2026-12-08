// Helpers for timing a walk and comparing it with the predicted walk time.

function formatElapsed(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

// ---- Location (GPS) during a walk ----

// You count as arrived once you're this close to the next class's building.
// Phone locations are often off by 5–20 m and the app's building locations are
// approximate, so this is generous.
const ARRIVAL_RADIUS_METERS = 50;
// How many readings in a row must be inside that radius, so one jumpy reading
// can't stop the timer early.
const ARRIVAL_READINGS_NEEDED = 2;
// Moves smaller than this are treated as the location jittering, not walking.
const MIN_STEP_METERS = 10;

// Takes the arrival state and the latest distance to the building, and returns
// the new state: how many readings in a row were close, and whether you've arrived.
function arrivalStep(state, metersToBuilding) {
  const closeReadings = metersToBuilding <= ARRIVAL_RADIUS_METERS ? state.closeReadings + 1 : 0;
  return { closeReadings, arrived: closeReadings >= ARRIVAL_READINGS_NEEDED };
}

// The browser's reasons for not giving a location (GeolocationPositionError codes).
const LOCATION_BLOCKED = 1;
const LOCATION_UNAVAILABLE = 2;
const LOCATION_TIMED_OUT = 3;

// What to tell someone when their location can't be used, in plain words and
// without blaming them. It only uses the browser's reason, never a position,
// and it never pushes: the timer keeps working with I've arrived either way.
// isSecurePage is false on plain http pages (other than localhost), where
// browsers refuse location no matter what the person chose.
function locationProblemText(errorCode, isSecurePage) {
  const fallback = "or tap I've arrived when you get there.";
  if (!isSecurePage) return `Location only works on secure (https) pages, so tap I've arrived when you get there.`;
  if (errorCode === LOCATION_BLOCKED) {
    return `Location is blocked for this site. To allow it, tap the icon next to the web address, turn on Location and start again, ${fallback}`;
  }
  if (errorCode === LOCATION_UNAVAILABLE) {
    return `Your device couldn't find your location. Check that Location is on in your phone's settings, ${fallback}`;
  }
  return "Still finding your location…";
}

// Adds a new reading to the distance walked so far. Returns the new total and
// the point to measure the next step from (small jittery moves are skipped).
function addWalkStep(walked, lastPoint, point, measure) {
  if (lastPoint === null) return { meters: walked, lastPoint: point };
  const step = measure(lastPoint, point);
  if (step < MIN_STEP_METERS) return { meters: walked, lastPoint };
  return { meters: walked + step, lastPoint: point };
}

// ---- Saved walks ----

// Walks shorter than this are treated as an accidental tap and not saved.
const MIN_SAVED_WALK_SECONDS = 30;
// A walk only counts for "on time" if you arrive in this window around the class
// start, on a day the class meets; timing a walk at another hour says nothing
// about getting to class.
const ON_TIME_WINDOW_BEFORE_MINUTES = 60;
const ON_TIME_WINDOW_AFTER_MINUTES = 30;

// Whether you got there by the time class started (both in minutes since midnight).
function isOnTime(arrivalMinute, classStartMinute) {
  return arrivalMinute <= classStartMinute;
}

// true (on time) or false (late) for a walk to a class, or null when the walk
// wasn't on the way to that class: another day, or far from its start time.
function walkOnTimeResult(arrivalMinute, arrivalDay, classDays, classStartMinute) {
  if (!classDays.includes(arrivalDay)) return null;
  const minutesFromStart = arrivalMinute - classStartMinute;
  if (minutesFromStart < -ON_TIME_WINDOW_BEFORE_MINUTES || minutesFromStart > ON_TIME_WINDOW_AFTER_MINUTES) return null;
  return isOnTime(arrivalMinute, classStartMinute);
}

// Reads saved walks, dropping any that are broken instead of failing the whole list.
function parseWalks(json) {
  let saved;
  try {
    saved = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) return [];
  return saved.filter(
    (walk) =>
      walk &&
      typeof walk.from === "string" &&
      typeof walk.to === "string" &&
      Number.isFinite(walk.seconds) &&
      walk.seconds > 0 &&
      (typeof walk.onTime === "boolean" || walk.onTime === null),
  );
}

// ---- Walking speed ----

const METERS_PER_SECOND_TO_MPH = 2.23694;
// Walks too short to say much about your pace are left out of your speed.
const MIN_SPEED_WALK_SECONDS = 60;
const MIN_SPEED_WALK_METERS = 100;
// Faster than this you were probably on a bike or bus; slower, you probably
// stopped somewhere on the way. Either way it isn't your walking pace.
const MAX_WALKING_MPH = 6;
const MIN_WALKING_MPH = 1;

// How far a walk went: what the phone's location measured, or the app's walking
// route when location was off.
function walkDistanceMeters(walk) {
  return walk.meters ?? walk.routeMeters ?? null;
}

// Average speed in mph over timed trips (walks or rides) whose speed is between
// minMph and maxMph (total distance over total time), as { mph, trips }, or
// null if none count. Trips too short to say much are left out.
function averageSpeedMph(trips, minMph, maxMph) {
  let meters = 0;
  let seconds = 0;
  let counted = 0;
  for (const trip of trips) {
    const distance = walkDistanceMeters(trip);
    if (distance === null || distance < MIN_SPEED_WALK_METERS || trip.seconds < MIN_SPEED_WALK_SECONDS) continue;
    const mph = (distance / trip.seconds) * METERS_PER_SECOND_TO_MPH;
    if (mph > maxMph || mph < minMph) continue;
    meters += distance;
    seconds += trip.seconds;
    counted += 1;
  }
  return counted === 0 ? null : { mph: (meters / seconds) * METERS_PER_SECOND_TO_MPH, trips: counted };
}

// Your average walking speed in mph over the walks that look like real walks,
// as { mph, walks }, or null if there are none yet.
function walkSpeedMph(walks) {
  const speed = averageSpeedMph(walks, MIN_WALKING_MPH, MAX_WALKING_MPH);
  return speed && { mph: speed.mph, walks: speed.trips };
}

// ---- Your pace for walking times ----

// The standard pace used until you've timed enough walks (about 3 mph).
const STANDARD_WALKING_METERS_PER_SECOND = 1.35;
// One or two walks could be an unusual day, so your own pace waits for three.
const MIN_PACE_WALKS = 3;

// The walking pace for estimates: yours from walks you timed once there are
// MIN_PACE_WALKS that look like real walks, otherwise the standard pace.
// Returns { metersPerSecond, mph, walks (counted so far), isYours }.
function walkingPace(walks) {
  const speed = walkSpeedMph(walks);
  const counted = speed ? speed.walks : 0;
  if (counted < MIN_PACE_WALKS) {
    return {
      metersPerSecond: STANDARD_WALKING_METERS_PER_SECOND,
      mph: STANDARD_WALKING_METERS_PER_SECOND * METERS_PER_SECOND_TO_MPH,
      walks: counted,
      isYours: false,
    };
  }
  return { metersPerSecond: speed.mph / METERS_PER_SECOND_TO_MPH, mph: speed.mph, walks: counted, isYours: true };
}

// "Using your pace: 3.4 mph from 5 timed walks." or how many more walks it needs.
function describePace(pace) {
  const mph = pace.mph.toFixed(1);
  if (pace.isYours) return `Using your pace: ${mph} mph from ${pace.walks} timed walks.`;
  const left = MIN_PACE_WALKS - pace.walks;
  return `Using a standard ${mph} mph pace. Time ${left} more walk${left === 1 ? "" : "s"} with Start walk to use your own.`;
}

function compareWalk(predictedMinutes, actualSeconds) {
  const actualMinutes = Math.round(actualSeconds / 60);
  const difference = actualMinutes - predictedMinutes;
  const predicted = `the predicted ${predictedMinutes} min`;
  if (difference === 0) return `Took ${actualMinutes} min, right on ${predicted}.`;
  if (difference > 0) return `Took ${actualMinutes} min, ${difference} min longer than ${predicted}.`;
  return `Took ${actualMinutes} min, ${-difference} min faster than ${predicted}.`;
}
