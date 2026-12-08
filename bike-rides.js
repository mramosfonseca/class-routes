// Rides you timed with Start ride, and your bike speed from them. Rides are
// saved in their own list, apart from walks, so they never count toward your
// walking pace or the walking leaderboard.

// Rides look like walks: { from, to, seconds, meters, routeMeters, onTime, date }.
function parseRides(json) {
  return parseWalks(json);
}

// One or two rides could be an unusual day, so your own speed waits for three.
const MIN_PACE_RIDES = 3;
// Stops count toward speed (lights and waits are part of a ride), so slower
// than this only drops trips where you barely moved; faster, the location
// probably jumped. Either way it isn't your riding speed.
const MIN_RIDING_MPH = 1.5;
const MAX_RIDING_MPH = 20;

// Your door-to-door bike speed (unlocking and locking up included, since the
// timer runs the whole way) once there are MIN_PACE_RIDES that look like real
// rides. Returns { mph, metersPerSecond, rides (counted so far), isYours }.
function bikingSpeed(rides) {
  // Fair-weather rides only, so a rain buffer isn't counted twice (weather.js).
  const speed = averageSpeedMph(fairWeather(rides), MIN_RIDING_MPH, MAX_RIDING_MPH);
  const counted = speed ? speed.trips : 0;
  if (counted < MIN_PACE_RIDES) return { mph: null, metersPerSecond: null, rides: counted, isYours: false };
  return { mph: speed.mph, metersPerSecond: speed.mph / METERS_PER_SECOND_TO_MPH, rides: counted, isYours: true };
}

// Door-to-door minutes by bike: at your speed once you have one (no extra
// lock-up time, since your timed rides already include it), otherwise the bike
// router's ride plus time to lock up.
function bikeTripMinutes(rideSeconds, meters, speed) {
  if (!speed.isYours) return bikeMinutes(rideSeconds);
  return Math.max(1, Math.round(meters / speed.metersPerSecond / 60));
}

// "Using your bike speed: 9.8 mph from 4 timed rides." or how many more rides it needs.
function describeBikeSpeed(speed) {
  if (speed.isYours) return `Using your bike speed: ${speed.mph.toFixed(1)} mph from ${speed.rides} timed rides, locking up included.`;
  const left = MIN_PACE_RIDES - speed.rides;
  return `Bike times use the bike router plus ${BIKE_PARKING_MINUTES} min to lock up. Time ${left} more ride${left === 1 ? "" : "s"} with Start ride to use your own speed.`;
}
