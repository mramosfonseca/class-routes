// Two helpers used across the app: distance between two map points, and laying
// out overlapping calendar items side by side.

function metersBetween(from, to) {
  const earthRadius = 6371000;
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.sqrt(a));
}

// Splits a day's events (each with start and end minutes) into side-by-side lanes so
// that no two events in a lane overlap. Returns each event's lane and how many lanes there are.
// The Week view uses it to put your overlapping classes and blocks side by side.
function assignLanes(events) {
  const order = events.map((_, index) => index).sort((a, b) => events[a].start - events[b].start);
  const laneEnds = [];
  const lanes = new Array(events.length);
  for (const index of order) {
    let lane = laneEnds.findIndex((end) => end <= events[index].start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = events[index].end;
    lanes[index] = lane;
  }
  return { lanes, laneCount: Math.max(1, laneEnds.length) };
}
