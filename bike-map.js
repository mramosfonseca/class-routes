// The "Bike paths" layer: campus bike paths and lanes from OpenStreetMap
// (the data is in bike-paths.js, built by tools/build-bike-paths.py; the map
// drawing is in app.js).

// Below this zoom the whole campus is on screen and the lines become a tangle.
const BIKE_PATHS_MIN_ZOOM = 15;
// Fuchsia: not used by any class color, crowd level or the amber walkways.
const BIKE_PATH_COLOR = "#c026d3";
// Thin and see-through so street names show underneath. Paths away from
// traffic are solid; lanes on a street are dashed.
const BIKE_PATH_STYLES = {
  path: { color: BIKE_PATH_COLOR, weight: 3, opacity: 0.75, interactive: false },
  lane: { color: BIKE_PATH_COLOR, weight: 3, opacity: 0.75, dashArray: "6 6", interactive: false },
  // Walkways where you must walk your bike: short amber dots, so they read as
  // "stop riding" rather than another bike route.
  dismount: { color: "#d97706", weight: 4, opacity: 0.9, dashArray: "1 7", lineCap: "round", interactive: false },
};
// Points are stored as whole numbers of 0.00001 degrees.
const BIKE_POINT_SCALE = 100000;

// [lat, lng, Δlat, Δlng, …] (the first point, then each next point as its
// change from the one before) → [[lat, lng], …].
function unpackBikePoints(packed) {
  const points = [];
  let lat = 0;
  let lng = 0;
  for (let i = 0; i + 1 < packed.length; i += 2) {
    lat += packed[i];
    lng += packed[i + 1];
    points.push([lat / BIKE_POINT_SCALE, lng / BIKE_POINT_SCALE]);
  }
  return points;
}

// Whether the lines are drawn: the switch is on and the map is zoomed in enough.
function bikePathsVisible(switchOn, zoom) {
  return switchOn && zoom >= BIKE_PATHS_MIN_ZOOM;
}
