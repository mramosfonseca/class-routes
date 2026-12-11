const STORAGE_KEY = "class-routes.classes";
const ADDED_SPOTS_STORAGE_KEY = "class-routes.added-spots";
const SPOT_HOURS_STORAGE_KEY = "class-routes.spot-hours";
const SPOT_FULLNESS_STORAGE_KEY = "class-routes.spot-fullness";
const SPOT_DETAILS_STORAGE_KEY = "class-routes.spot-details";
const FOLDED_SECTIONS_STORAGE_KEY = "class-routes.folded-sections";
const WALKS_STORAGE_KEY = "class-routes.walks";
const RIDES_STORAGE_KEY = "class-routes.rides";
const WHEELCHAIR_TRIPS_STORAGE_KEY = "class-routes.wheelchair-trips";
const SAVED_ROUTES_STORAGE_KEY = "class-routes.saved-routes";
const SHARED_ROUTES_STORAGE_KEY = "class-routes.shared-routes";
const BLOCKS_STORAGE_KEY = "class-routes.blocks";
const TRAVEL_MODE_STORAGE_KEY = "class-routes.travel-mode";
const TRAVEL_BUFFER_STORAGE_KEY = "class-routes.extra-minutes";
const STARTING_POINT_STORAGE_KEY = "class-routes.starting-point";
const SPOT_REPORTS_STORAGE_KEY = "class-routes.spot-reports";
const SPOT_RATINGS_STORAGE_KEY = "class-routes.spot-ratings";
const SHARER_ID_STORAGE_KEY = "class-routes.sharer-id";
const SPOT_SORT_STORAGE_KEY = "class-routes.spot-sort";
const MINUTES_FROM_ENTRANCE_TO_ROOM = 2;
const HOUR_HEIGHT_PX = 48;
const FIRST_VISIBLE_HOUR = 8;
// Matches the phone-width layout in style.css (max-width: 599px).
const PHONE_SCREEN = window.matchMedia("(max-width: 599px)");
const COLORS = ["#2563eb", "#db2777", "#16a34a", "#ea580c", "#7c3aed", "#0891b2", "#ca8a04"];

// Days use JavaScript's numbering (0 = Sunday), shown Monday first.
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const SAMPLE_CLASSES = [
  { course: "CS 124", buildingId: "foellinger", room: "", days: [1, 3, 5], time: "10:00", lengthMinutes: 50 },
  { course: "MATH 241", buildingId: "altgeld", room: "314", days: [1, 3, 5], time: "11:00", lengthMinutes: 50 },
  { course: "CS 128", buildingId: "siebel", room: "1404", days: [2, 4], time: "09:30", lengthMinutes: 75 },
  { course: "ECE 110", buildingId: "ece", room: "1002", days: [2, 4], time: "13:00", lengthMinutes: 80 },
];

// When a popup opens near the map's edge, the map moves to fit it. This keeps
// popups clear of the zoom buttons (top left) and the add-spot button (top right).
L.Popup.mergeOptions({ autoPanPaddingTopLeft: L.point(50, 20), autoPanPaddingBottomRight: L.point(20, 20) });
// The map stays within Champaign County (with a little margin): you can't drag
// past its edges or zoom out much farther than the whole county.
const CHAMPAIGN_COUNTY_BOUNDS = L.latLngBounds([39.86, -88.48], [40.42, -87.91]);
const map = L.map("map", {
  maxBounds: CHAMPAIGN_COUNTY_BOUNDS,
  maxBoundsViscosity: 1.0,
  minZoom: 10,
  // A trackpad swipe sends dozens of small scroll events; these make it take
  // more scrolling per zoom level and gather a burst before zooming, so one
  // swipe doesn't jump several levels. A mouse wheel still zooms at least one
  // level per notch, and touch pinching doesn't use these.
  wheelPxPerZoomLevel: 150,
  wheelDebounceTime: 100,
}).setView([40.1085, -88.2272], 16);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors",
  // Ask for tiles with CORS so the offline helper can store them properly
  // (opaque responses would count as huge in the browser's storage limit).
  crossOrigin: true,
}).addTo(map);
// Bike paths get their own pane (drawing level) under the usual one, so walking
// routes and study spots always stay on top of them, even though the lines are
// drawn later, when the switch is turned on. Leaflet's usual pane is at 400.
map.createPane("bike-paths").style.zIndex = 350;
const bikePathLayer = L.layerGroup().addTo(map);
// Emergency (blue-light) phones: always shown, above bike paths and below
// spots and walks (Leaflet's usual pane is at 400).
map.createPane("phones").style.zIndex = 380;
const phoneLayer = L.layerGroup().addTo(map);
const routeLayer = L.layerGroup().addTo(map);
// The "Time between two points" trip, kept apart so redrawing class walks doesn't erase it.
const tripLayer = L.layerGroup().addTo(map);
const spotLayer = L.layerGroup().addTo(map);
const diningLayer = L.layerGroup().addTo(map);
// Every clickable place on the map by id (study spots, added spots and dining
// halls), so a popup can be reopened after an edit.
const spotMarkers = new Map();

let classes = loadClasses();
let addedSpots = loadAddedSpots();
// Opening hours the user changed, by spot id. Built-in spots take them on right away.
let editedHours = loadSaved(SPOT_HOURS_STORAGE_KEY, parseSpotHours);
applySpotHours(editedHours);
// How full the user set each built-in spot, by spot id. Spots without one use the sample model.
let editedFullness = loadSaved(SPOT_FULLNESS_STORAGE_KEY, parseSpotFullness);
// Bathrooms, seats and outlets the user filled in, by spot id (spot-details.js).
let editedDetails = loadSaved(SPOT_DETAILS_STORAGE_KEY, parseSpotDetails);
applySpotDetails(editedDetails);
applySpotFullness(editedFullness);
// "How full is it now" reports (spot-reports.js), oldest first, and whether the
// map shows what they predict instead of the usual estimate.
let spotReports = loadSaved(SPOT_REPORTS_STORAGE_KEY, parseSpotReports);
// Star ratings: yours and ones friends shared (spot-ratings.js).
let spotRatings = loadSaved(SPOT_RATINGS_STORAGE_KEY, parseRatings);
// This device's anonymous id for shared ratings, made the first time you share.
let sharerId = loadSaved(SHARER_ID_STORAGE_KEY, parseSharerId);
// How the Spots tab orders study spots: "room" (most free seats) or "rating".
let spotSort = loadSaved(SPOT_SORT_STORAGE_KEY, (json) => (json === '"rating"' ? "rating" : "room"));
let showPredicted = false;
// Custom blocks on the Week calendar, and the one being edited in the form (if any).
let blocks = loadSaved(BLOCKS_STORAGE_KEY, parseBlocks);
// Walks you timed with Start walk, oldest first.
let walks = loadSaved(WALKS_STORAGE_KEY, parseWalks);
// Rides you timed with Start ride, oldest first, kept apart from walks.
let rides = loadSaved(RIDES_STORAGE_KEY, parseRides);
// Trips you timed in wheelchair mode, kept apart from walks and rides (wheelchair.js).
let wheelchairTrips = loadSaved(WHEELCHAIR_TRIPS_STORAGE_KEY, parseWheelchairTrips);
// Your saved Best / Backup / Previous best routes per trip (saved-routes.js).
let savedRoutes = loadSaved(SAVED_ROUTES_STORAGE_KEY, parseSavedRoutes);
// Routes friends shared with you, kept apart from yours (route-sharing.js).
let sharedRoutes = loadSaved(SHARED_ROUTES_STORAGE_KEY, parseSharedRoutes);
// Saved routes you chose to also show on the map: "key|slot".
const shownSavedSlots = new Set();
// Trips whose Saved routes section is open, so it stays open when redrawn.
const openSavedRouteTrips = new Set();
// How the Walks section gets you between classes ("walk" or "bike").
let travelMode = loadSaved(TRAVEL_MODE_STORAGE_KEY, parseTravelMode);
// Extra minutes added to every walk or ride between classes (buffers.js).
let extraMinutes = loadSaved(TRAVEL_BUFFER_STORAGE_KEY, parseExtraMinutes);
let editingBlockId = null;
// The name and color of a spot waiting for a map click to place it.
let pendingSpot = null;
// Where you start and end your day ({ lat, lng }), picked on the map, and
// whether the next map tap sets it.
let startingPoint = loadSaved(STARTING_POINT_STORAGE_KEY, parseStartingPoint);
let pickingStartingPoint = false;
let selectedDay = new Date().getDay();
let spotFilters = { openOnly: true, quiet: false, outlets: false, food: false };

// Older saves only had a building and a start time, so fill in the newer fields.
function upgradeClass(entry) {
  return {
    course: typeof entry.course === "string" ? entry.course : "",
    buildingId: entry.buildingId,
    room: typeof entry.room === "string" ? entry.room : "",
    days: Array.isArray(entry.days) ? entry.days : [1, 3, 5],
    time: entry.time,
    lengthMinutes: Number(entry.lengthMinutes) > 0 ? Number(entry.lengthMinutes) : 50,
  };
}

function loadClasses() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(saved)) {
      return saved.filter((entry) => findBuilding(entry.buildingId) && entry.time).map(upgradeClass);
    }
  } catch {
    // Storage unavailable or corrupted: fall back to the sample week.
  }
  return SAMPLE_CLASSES.map(upgradeClass);
}

function saveClasses() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(classes));
  } catch {
    // Storage unavailable: the schedule still works for this visit.
  }
}

function loadAddedSpots() {
  try {
    return parseAddedSpots(localStorage.getItem(ADDED_SPOTS_STORAGE_KEY));
  } catch {
    // Storage unavailable: start with no added spots.
    return [];
  }
}

// Reads saved edits with their parser. If storage is unavailable (some private
// windows), the parser's empty result means every spot keeps its usual values.
function loadSaved(key, parse) {
  let json = null;
  try {
    json = localStorage.getItem(key);
  } catch {
    // Storage unavailable: parse(null) gives the empty result.
  }
  return parse(json);
}

function saveToStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: the edit still applies for this visit.
  }
}

function saveSpotHours() {
  saveToStorage(SPOT_HOURS_STORAGE_KEY, editedHours);
}

function saveSpotFullness() {
  saveToStorage(SPOT_FULLNESS_STORAGE_KEY, editedFullness);
}

function saveAddedSpots() {
  try {
    localStorage.setItem(ADDED_SPOTS_STORAGE_KEY, JSON.stringify(addedSpots));
  } catch {
    // Storage unavailable: added spots still show for this visit.
  }
}

function findBuilding(id) {
  return BUILDINGS.find((building) => building.id === id);
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function toMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function formatMinutes(totalMinutes) {
  const clamped = Math.max(0, totalMinutes) % (24 * 60);
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  const suffix = hours >= 12 ? "PM" : "AM";
  return `${((hours + 11) % 12) + 1}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

function formatTime(time) {
  return formatMinutes(toMinutes(time));
}

function classLabel(entry) {
  if (entry.isStartingPoint) return "your starting point";
  return entry.course || findBuilding(entry.buildingId).name;
}

function classPlace(entry) {
  if (entry.isStartingPoint) return "Starting point";
  const building = findBuilding(entry.buildingId).name;
  return entry.room ? `${building} ${entry.room}` : building;
}

function colorFor(entry) {
  const key = entry.isStartingPoint ? "starting point" : entry.course || entry.buildingId;
  let hash = 0;
  for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length];
}

function classesOn(day) {
  return classes
    .filter((entry) => entry.days.includes(day))
    .sort((a, b) => a.time.localeCompare(b.time));
}

// Walking and biking routes already found, by building pair, so switching
// between Walk and Bike doesn't ask the routing service again.
const routeCache = new Map();
function cachedRoute(from, to, profile = "foot") {
  const key = `${profile}:${from.id}>${to.id}`;
  if (!routeCache.has(key)) {
    const route = profile === "wheelchair" ? fetchWheelchairRoute(from, to) : fetchRoute(from, to, profile);
    routeCache.set(key, route);
    // Straight-line guesses (the service was unreachable) are tried again next time.
    route.then((leg) => (leg.isEstimate || leg.unreachable) && routeCache.delete(key));
  }
  return routeCache.get(key);
}

// Minutes to walk a distance at your pace (see walkingPace in walk-timer.js):
// yours once you've timed enough walks, otherwise the standard 3 mph.
function walkMinutesFor(meters) {
  return Math.max(1, Math.round(meters / walkingPace(walks).metersPerSecond / 60));
}

// Asks OpenStreetMap's router for a walking ("foot") or biking ("bike") route:
// its path, length in meters, and (for biking) how many seconds the ride takes.
// Walking time comes from your pace instead (walkMinutesFor). Falls back to a
// straight-line estimate.
async function fetchRoute(from, to, profile = "foot") {
  const url =
    `https://routing.openstreetmap.de/routed-${profile}/route/v1/${profile}/` +
    `${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Routing failed: ${response.status}`);
    const data = await response.json();
    const route = data.routes[0];
    return {
      path: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      meters: route.distance,
      seconds: route.duration,
      isEstimate: false,
    };
  } catch {
    // Paths are rarely straight, so pad the estimate by 30%.
    const meters = metersBetween(from, to) * 1.3;
    return {
      path: [
        [from.lat, from.lng],
        [to.lat, to.lng],
      ],
      meters,
      seconds: meters / BIKE_FALLBACK_METERS_PER_SECOND,
      isEstimate: true,
    };
  }
}

// A wheelchair route from the Valhalla router (wheelchair.js). Never guessed:
// returns { noRoute: true } when there is none, with unreachable: true when
// the router couldn't be reached (so it's tried again next time).
async function fetchWheelchairRoute(from, to) {
  try {
    const response = await fetch(WHEELCHAIR_ROUTE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: wheelchairRouteBody(from, to),
    });
    // Valhalla answers 400 when it can't find any accessible path.
    if (response.status === 400) return { noRoute: true };
    if (!response.ok) return { noRoute: true, unreachable: true };
    const route = parseWheelchairRoute(await response.json());
    return route ? { ...route, isEstimate: false } : { noRoute: true };
  } catch {
    return { noRoute: true, unreachable: true };
  }
}

function describeDays(days) {
  return WEEK_ORDER.filter((day) => days.includes(day))
    .map((day) => DAY_SHORT[day])
    .join(" ");
}

function renderClassList() {
  const list = document.getElementById("class-list");
  list.innerHTML = "";
  if (classes.length === 0) {
    list.innerHTML = '<li class="empty">No classes yet. Add one below.</li>';
    return;
  }
  const sorted = classes.slice().sort((a, b) => classLabel(a).localeCompare(classLabel(b)));
  for (const entry of sorted) {
    const item = document.createElement("li");
    item.style.borderLeftColor = colorFor(entry);
    const start = toMinutes(entry.time);
    item.innerHTML =
      `<span class="class-info"><strong>${escapeHtml(classLabel(entry))}</strong>` +
      `<span>${describeDays(entry.days)} · ${formatMinutes(start)}–${formatMinutes(start + entry.lengthMinutes)}</span>` +
      `<span>${escapeHtml(classPlace(entry))}</span></span>`;
    const removeButton = document.createElement("button");
    removeButton.className = "remove";
    removeButton.textContent = "Remove";
    removeButton.setAttribute("aria-label", `Remove ${classLabel(entry)}`);
    removeButton.addEventListener("click", () => {
      classes = classes.filter((other) => other !== entry);
      saveClasses();
      render();
    });
    item.appendChild(removeButton);
    list.appendChild(item);
  }
}

function renderDayTabs() {
  const tabs = document.getElementById("day-tabs");
  tabs.innerHTML = "";
  for (const day of WEEK_ORDER) {
    const tab = document.createElement("button");
    tab.className = "day-tab";
    tab.textContent = DAY_SHORT[day];
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(day === selectedDay));
    tab.addEventListener("click", () => selectDay(day));
    tabs.appendChild(tab);
  }
  document.getElementById("selected-day-name").textContent = DAY_LONG[selectedDay];
}

// Saves a finished walk on this device; the Leaderboard uses saved walks for your row.
function saveWalk(walk) {
  const paceBefore = walkingPace(walks).mph;
  walks = [...walks, walk];
  saveToStorage(WALKS_STORAGE_KEY, walks);
  renderLeaderboard();
  // Redrawing the walks now would erase the timer's "Took 7 min…" message, so
  // the new times show the next time they're drawn.
  showPaceNote(walkingPace(walks).mph !== paceBefore);
}

// Saves a finished ride on this device, in its own list so it never changes
// your walking pace or the leaderboard.
function saveRide(ride) {
  const speedBefore = bikingSpeed(rides).mph;
  rides = [...rides, ride];
  saveToStorage(RIDES_STORAGE_KEY, rides);
  showPaceNote(bikingSpeed(rides).mph !== speedBefore);
}

// Saves a finished wheelchair trip, in its own list so it never changes your
// walking pace, bike speed or the leaderboard.
function saveWheelchairTrip(wheelchairTrip) {
  const speedBefore = wheelchairSpeed(wheelchairTrips).mph;
  wheelchairTrips = [...wheelchairTrips, wheelchairTrip];
  saveToStorage(WHEELCHAIR_TRIPS_STORAGE_KEY, wheelchairTrips);
  showPaceNote(wheelchairSpeed(wheelchairTrips).mph !== speedBefore);
}

// Each travel mode's saved trips, how to save one, and where they're stored.
const TRIP_LISTS = {
  walk: { get: () => walks, set: (list) => (walks = list), key: WALKS_STORAGE_KEY, save: (trip) => saveWalk(trip) },
  bike: { get: () => rides, set: (list) => (rides = list), key: RIDES_STORAGE_KEY, save: (trip) => saveRide(trip) },
  wheelchair: {
    get: () => wheelchairTrips,
    set: (list) => (wheelchairTrips = list),
    key: WHEELCHAIR_TRIPS_STORAGE_KEY,
    save: (trip) => saveWheelchairTrip(trip),
  },
};

// Says which pace the times use, above the walks: walking, bike or wheelchair.
function showPaceNote(paceJustChanged = false) {
  const names = { walk: "Walk", bike: "Bike", wheelchair: "Wheelchair" };
  const later = paceJustChanged ? ` ${names[travelMode]} times update when you change the day or reload.` : "";
  const note =
    travelMode === "bike"
      ? describeBikeSpeed(bikingSpeed(rides))
      : travelMode === "wheelchair"
        ? describeWheelchairSpeed(wheelchairSpeed(wheelchairTrips))
        : describePace(walkingPace(walks));
  document.getElementById("pace-note").textContent = note + later;
}

// A "Start walk" (or "Start ride" by bike) button that times the trip from one
// class to the next. If the phone shares its location, it also shows how far is
// left and stops by itself when you reach the next class's building. A web page
// only gets location while it's open on screen, so "I've arrived" always works
// too. Finished walks and rides are saved, each in their own list.
// A free trip (from and to null) goes anywhere: it ends only with Stop, has no
// prediction or on time, and is named after the nearest places at its ends.
function createTripTimer({ predictedMinutes, routeMeters, from, to, mode = "walk", onRunningChange = () => {} }) {
  const byBike = mode === "bike";
  // A class trip can become a free trip if you start far from where it begins.
  let isFree = to === null;
  let destination = isFree ? null : placeOf(to);
  let startChecked = false;
  let firstPoint = null;
  let lastPoint = null;
  const timer = document.createElement("div");
  timer.className = "walk-timer";
  const button = document.createElement("button");
  button.type = "button";
  const readout = document.createElement("span");
  readout.setAttribute("aria-live", "polite");
  timer.append(button, readout);

  let startedAt = null;
  let tick = null;
  let watchId = null;
  let arrival = null;
  // The cleaned GPS readings: distance and time stopped (see gps-track.js).
  let track = createTrack(mode);
  let metersLeft = null;
  let locationNote = "";

  function showIdle() {
    button.textContent = isFree || mode === "wheelchair" ? "Start trip" : byBike ? "Start ride" : "Start walk";
  }

  function showProgress() {
    const left = metersLeft === null ? "" : ` · ${Math.round(metersLeft)} m to go`;
    const { stoppedSeconds } = finishTrack(track, Date.now());
    const stopped = stoppedSeconds > 0 ? ` · ${formatElapsed(stoppedSeconds)} stopped` : "";
    const reminder = isFree && shouldRemindToStop(track, Date.now()) ? " · Still recording: tap Stop if you're done." : "";
    // While the phone is being asked for location, say so plainly.
    const badge = watchId !== null ? "📍 Location on · " : "";
    readout.textContent = `${badge}${byBike ? "Riding" : mode === "wheelchair" ? "Going" : "Walking"}… ${formatElapsed((Date.now() - startedAt) / 1000)}${left}${stopped}${reminder}${locationNote}`;
  }

  function stopWatchingLocation() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  // Ends the trip, saves it, and says how it went. arrivedBy is "location" or "button".
  function finish(arrivedBy) {
    clearInterval(tick);
    tick = null;
    onRunningChange(false);
    stopWatchingLocation();
    const seconds = (Date.now() - startedAt) / 1000;
    showIdle();
    if (seconds < MIN_SAVED_WALK_SECONDS) {
      readout.textContent = `That was under ${MIN_SAVED_WALK_SECONDS} seconds, so it wasn't saved.`;
      return;
    }
    const now = new Date();
    const { meters, stoppedSeconds, stops, path } = finishTrack(track, Date.now());
    const stoppedNote = stoppedSeconds > 0 ? ` Includes ${formatElapsed(stoppedSeconds)} stopped.` : "";
    const save = (TRIP_LISTS[mode] ?? TRIP_LISTS.walk).save;
    const places = [...BUILDINGS, ...STUDY_SPOTS, ...DINING_HALLS];
    // Stops are saved by a nearby place's name, never by position.
    const savedStops = stops.map((stop) => ({
      seconds: Math.round(stop.seconds),
      near: nearestPlaceName(stop, places, metersBetween),
      reason: null,
    }));
    const date = now.toISOString();
    if (isFree) {
      // With nothing measured there's no route to fall back on.
      if (!(meters > 0)) {
        readout.textContent = "Location wasn't available, so nothing was measured and the trip wasn't saved.";
        return;
      }
      const tripFrom = nearestPlaceName(firstPoint, places, metersBetween);
      const tripTo = nearestPlaceName(lastPoint, places, metersBetween);
      save({
        from: tripFrom,
        to: tripTo,
        seconds: Math.round(seconds),
        meters: Math.round(meters),
        stoppedSeconds: Math.round(stoppedSeconds),
        movingSeconds: Math.round(seconds - stoppedSeconds),
        routeMeters: null,
        onTime: null,
        free: true,
        stops: savedStops,
        date,
      });
      readout.textContent = `${tripFrom} → ${tripTo}: ${formatElapsed(seconds)}, ${Math.round(meters)} m.${stoppedNote} Saved.`;
      showStopLabels(savedStops, date);
      return;
    }
    // Walks back to your starting point aren't on the way to a class.
    const onTime = to.isStartingPoint
      ? null
      : walkOnTimeResult(now.getHours() * 60 + now.getMinutes(), now.getDay(), to.days, toMinutes(to.time));
    save({
      from: classLabel(from),
      to: classLabel(to),
      seconds: Math.round(seconds),
      meters: meters > 0 ? Math.round(meters) : null,
      // Time standing still (lights, crowds…). It still counts toward pace.
      stoppedSeconds: Math.round(stoppedSeconds),
      movingSeconds: Math.round(seconds - stoppedSeconds),
      // The route's length, used for your speed when location was off.
      routeMeters: Math.round(routeMeters),
      onTime,
      stops: savedStops,
      date,
    });
    const verdict =
      onTime === null
        ? `Saved, but not counted for on time since it wasn't near ${classLabel(to)}'s start.`
        : `${onTime ? "On time" : "Late"} for ${classLabel(to)}. Saved.`;
    readout.textContent =
      `${arrivedBy === "location" ? "You've arrived. " : ""}${compareWalk(predictedMinutes, seconds)}${stoppedNote} ${verdict}`;
    showStopLabels(savedStops, date);
    showRouteSave(path, seconds, meters, date);
  }

  // After a class trip: offer to keep its path as the Best or Backup route
  // for this trip (Idea A). Nothing is kept unless you choose.
  function showRouteSave(path, seconds, meters, date) {
    timer.querySelector(".route-save")?.remove();
    if (path.length < 2) return;
    const key = legRouteKey(from, to, mode);
    const box = document.createElement("div");
    box.className = "route-save spot-filters";
    box.innerHTML =
      '<button type="button" class="chip" data-slot="best">Save as best route</button>' +
      '<button type="button" class="chip" data-slot="backup">Save as backup</button>' +
      '<span class="route-save-note">Only if you choose; saved on this device only.</span>';
    box.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-slot]");
      if (!button) return;
      // A new route starts with the current default extra time, so times don't jump.
      const route = { path: simplifyPath(path, SAVED_ROUTE_SIMPLIFY_METERS, metersBetween), seconds: Math.round(seconds), meters: Math.round(meters), date, extraMinutes };
      const hadBest = Boolean(savedRoutes[key]?.best);
      savedRoutes = button.dataset.slot === "best" ? saveAsBest(savedRoutes, key, route) : saveAsBackup(savedRoutes, key, route);
      saveToStorage(SAVED_ROUTES_STORAGE_KEY, savedRoutes);
      const saidBackup = button.dataset.slot === "backup" && hadBest;
      box.textContent = saidBackup ? "Saved as your backup route." : "Saved as your best route; the map shows it for this trip.";
      renderRoutes();
    });
    timer.appendChild(box);
  }

  // You started far from where this trip begins: offer to record it as a free
  // trip (no prediction or on time) or keep it as the class trip.
  function showStartWarning(meters) {
    const box = document.createElement("div");
    box.className = "start-warning spot-filters";
    box.innerHTML =
      `<span>You're about ${Math.round(meters)} m from ${escapeHtml(classPlace(from))}, more than ${START_RADIUS_METERS} m from where this trip starts.</span>` +
      '<button type="button" class="chip" data-choice="free">Record as a free trip</button>' +
      '<button type="button" class="chip" data-choice="keep">Keep this trip</button>';
    box.addEventListener("click", (event) => {
      const choice = event.target.closest("button[data-choice]");
      if (!choice) return;
      if (choice.dataset.choice === "free") {
        isFree = true;
        destination = null;
        metersLeft = null;
        if (tick !== null) button.textContent = "Stop";
        showProgress();
      }
      box.remove();
    });
    timer.appendChild(box);
  }

  // After a trip: each stop with one-tap reasons, so the app can learn your
  // usual delays. Labels are saved into the trip right away.
  function showStopLabels(savedStops, date) {
    timer.querySelector(".stop-labels")?.remove();
    if (savedStops.length === 0) return;
    const box = document.createElement("div");
    box.className = "stop-labels";
    box.innerHTML = "<p>What slowed you down?</p>";
    savedStops.forEach((stop, index) => {
      const row = document.createElement("div");
      row.className = "stop-label-row spot-filters";
      row.innerHTML =
        `<span>${formatElapsed(stop.seconds)} near ${escapeHtml(stop.near)}</span>` +
        Object.entries(STOP_REASONS)
          .map(([reason, label]) => `<button type="button" class="chip" data-reason="${reason}" aria-pressed="false">${label}</button>`)
          .join("");
      row.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-reason]");
        if (!button) return;
        labelSavedStop(mode, date, index, button.dataset.reason);
        row.querySelectorAll("button").forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
      });
      box.appendChild(row);
    });
    timer.appendChild(box);
  }

  // Follows the phone's location: adds up distance walked, shows how far is
  // left, and finishes the walk once you're at the next class's building.
  function startWatchingLocation() {
    if (!("geolocation" in navigator)) {
      locationNote = " · Location isn't available here; tap I've arrived when you get there.";
      return;
    }
    arrival = { closeReadings: 0, arrived: false };
    track = createTrack(mode);
    metersLeft = null;
    firstPoint = null;
    lastPoint = null;
    watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (tick === null) return; // a reading that arrives after the walk ended
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        const reading = { ...point, accuracy: position.coords.accuracy, time: position.timestamp };
        track = addReading(track, reading, metersBetween);
        firstPoint ??= point;
        lastPoint = point;
        locationNote = "";
        if (!isFree && !startChecked) {
          startChecked = true;
          const { meters, isNear } = startCheck(point, placeOf(from), metersBetween);
          if (!isNear) showStartWarning(meters);
        }
        if (isFree) {
          showProgress();
          return;
        }
        metersLeft = metersBetween(point, destination);
        arrival = arrivalStep(arrival, metersLeft);
        if (arrival.arrived) finish("location");
        else showProgress();
      },
      (error) => {
        locationNote = ` · ${locationProblemText(error.code, window.isSecureContext)}`;
        showProgress();
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
  }

  button.addEventListener("click", () => {
    if (tick === null) {
      // Timing from a timestamp keeps it right even if the phone sleeps mid-walk.
      startedAt = Date.now();
      locationNote = "";
      button.textContent = isFree ? "Stop" : "I've arrived";
      timer.querySelector(".stop-labels")?.remove();
      timer.querySelector(".route-save")?.remove();
      timer.querySelector(".start-warning")?.remove();
      startChecked = false;
      onRunningChange(true);
      startWatchingLocation();
      showProgress();
      tick = setInterval(() => {
        // Stop if this timer was removed from the page.
        if (!timer.isConnected) {
          clearInterval(tick);
          stopWatchingLocation();
          return;
        }
        showProgress();
      }, 1000);
    } else {
      finish("button");
    }
  });
  showIdle();
  return timer;
}

// The walk from one class to the next as a list item: time, distance, when to
// leave, and the Start walk timer.
// Where a stop is on the map: a class's building, or your starting point.
function placeOf(entry) {
  return entry.isStartingPoint ? entry : findBuilding(entry.buildingId);
}

// Your starting point as a stop in the day, next to your classes.
function startingStop() {
  return {
    isStartingPoint: true,
    id: `start@${startingPoint.lat.toFixed(5)},${startingPoint.lng.toFixed(5)}`,
    lat: startingPoint.lat,
    lng: startingPoint.lng,
  };
}

// When to leave for a stop that takes `minutes` to reach, as list-item HTML:
// "Leave by …" for a class (with a warning if the class before ends too
// late), or when you'd get back to your starting point after your last class.
function legTimingHtml(from, to, minutes) {
  if (to.isStartingPoint) {
    const ends = toMinutes(from.time) + from.lengthMinutes;
    return `<span>Leave after ${escapeHtml(classLabel(from))} ends at ${formatMinutes(ends)}, back by about ${formatMinutes(ends + minutes)}</span>`;
  }
  const roomMinutes = to.room ? MINUTES_FROM_ENTRANCE_TO_ROOM : 0;
  const leaveBy = toMinutes(to.time) - minutes - roomMinutes;
  let timing = `Leave by ${formatMinutes(leaveBy)} for ${escapeHtml(classLabel(to))} at ${formatTime(to.time)}`;
  if (roomMinutes) timing += ` (includes ${roomMinutes} min to reach room ${escapeHtml(to.room)})`;
  let html = `<span>${timing}</span>`;
  const previousEnds = from.isStartingPoint ? null : toMinutes(from.time) + from.lengthMinutes;
  if (previousEnds !== null && previousEnds > leaveBy) {
    html += `<span class="warning">${escapeHtml(classLabel(from))} ends at ${formatMinutes(previousEnds)}, so you'll be about ${previousEnds - leaveBy} min late.</span>`;
  }
  return html;
}

function walkLegItem(from, to, leg, walkMinutes) {
  const { extra, note } = legBuffer(from, to, "walk");
  const item = document.createElement("li");
  item.style.borderLeftColor = colorFor(to);
  item.innerHTML =
    `<strong>${escapeHtml(classPlace(from))} → ${escapeHtml(classPlace(to))}</strong>` +
    `<span>${walkMinutes + extra} min walk · ${Math.round(leg.meters)} m${leg.isEstimate ? " (estimate)" : ""}${note}</span>` +
    legTimingHtml(from, to, walkMinutes + extra);
  item.appendChild(timeThisLegButton(from, to, "walk"));
  appendSavedRoutesControls(item, from, to, "walk");
  return item;
}

// The trip from one class to the next by bike, drawn on the map, as a list item:
// riding time (at your speed, or with time to lock up), distance, when to
// leave, and the Start ride timer.
function bikeLegItem(from, to, bikeLeg, walkMinutes) {
  const speed = bikingSpeed(rides);
  const minutes = bikeTripMinutes(bikeLeg.seconds, bikeLeg.meters, speed);
  const { extra, note } = legBuffer(from, to, "bike");
  const best = drawSavedRoutes(from, to, "bike");
  L.polyline(best?.path ?? bikeLeg.path, { color: colorFor(to), weight: 5, opacity: 0.85 })
    .bindTooltip(`${minutes + extra} min by bike${best ? " (your route)" : ""}`, { permanent: true, direction: "center" })
    .addTo(routeLayer);
  const item = document.createElement("li");
  item.style.borderLeftColor = colorFor(to);
  item.innerHTML =
    `<strong>${escapeHtml(classPlace(from))} → ${escapeHtml(classPlace(to))}</strong>` +
    `<span>${bikeTotalText(minutes, walkMinutes, speed.isYours)} · ${Math.round(bikeLeg.meters)} m${bikeLeg.isEstimate ? " (estimate)" : ""}${note}</span>` +
    legTimingHtml(from, to, minutes + extra);
  if (minutes >= walkMinutes) item.innerHTML += `<span class="leg-note">Walking is just as fast for this one.</span>`;
  item.appendChild(timeThisLegButton(from, to, "ride"));
  appendSavedRoutesControls(item, from, to, "bike");
  return item;
}

// A wheelchair leg as a list item: the accessible route's time (or your pace),
// when to leave, and a note on what the map data can't promise. With no
// accessible route, it says so and draws nothing.
function wheelchairLegItem(from, to, leg) {
  const item = document.createElement("li");
  item.style.borderLeftColor = colorFor(to);
  const title = `<strong>${escapeHtml(classPlace(from))} → ${escapeHtml(classPlace(to))}</strong>`;
  if (leg.noRoute) {
    item.innerHTML =
      title +
      `<span class="warning">${
        leg.unreachable
          ? "Couldn't reach the accessible route service. Check your connection and try again."
          : "No accessible route found between these. The map may be missing a ramp or step-free path."
      }</span>`;
    return item;
  }
  const minutes = wheelchairMinutes(leg.seconds, leg.meters, wheelchairSpeed(wheelchairTrips));
  const { extra, note } = legBuffer(from, to, "wheelchair");
  const best = drawSavedRoutes(from, to, "wheelchair");
  L.polyline(best?.path ?? leg.path, { color: colorFor(to), weight: 5, opacity: 0.85 })
    .bindTooltip(`${minutes + extra} min ♿${best ? " (your route)" : ""}`, { permanent: true, direction: "center" })
    .addTo(routeLayer);
  item.innerHTML =
    title +
    `<span>${minutes + extra} min by wheelchair · ${Math.round(leg.meters)} m · accessible route${note}</span>` +
    legTimingHtml(from, to, minutes + extra);
  item.appendChild(timeThisLegButton(from, to, "trip"));
  appendSavedRoutesControls(item, from, to, "wheelchair");
  return item;
}

// The Get around by dropdown above the map and the Walk / Bike buttons above
// the walks and in the "Time between two points" panel. They share one setting.
function setUpTravelMode() {
  const buttons = document.querySelectorAll(".travel-mode .chip");
  const dropdown = document.getElementById("travel-mode-select");
  function showMode() {
    buttons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.mode === travelMode)));
    dropdown.value = travelMode;
  }
  function chooseMode(mode) {
    travelMode = mode;
    saveToStorage(TRAVEL_MODE_STORAGE_KEY, travelMode);
    showMode();
    renderRoutes();
    renderTrip();
    renderBikePaths();
  }
  buttons.forEach((button) => button.addEventListener("click", () => chooseMode(button.dataset.mode)));
  dropdown.addEventListener("change", () => chooseMode(parseTravelMode(JSON.stringify(dropdown.value))));
  showMode();
}

// ---- Bike paths (see bike-map.js and bike-paths.js) ----

// The lines, unpacked from bike-paths.js the first time they're drawn.
let bikePathLines = null;

// Bike paths show only when you get around by bike, with their legend (and a
// "zoom in" hint when the map is too far out to draw them).
function renderBikePaths() {
  const byBike = travelMode === "bike";
  const visible = bikePathsVisible(byBike, map.getZoom());
  document.querySelectorAll(".bike-legend").forEach((item) => (item.hidden = !byBike));
  document.getElementById("bike-paths-hint").hidden = !byBike || visible;
  bikePathLayer.clearLayers();
  if (!visible) return;
  bikePathLines ??= BIKE_PATHS.map(([kind, packed]) => ({ kind, points: unpackBikePoints(packed) }));
  for (const { kind, points } of bikePathLines) {
    L.polyline(points, { ...BIKE_PATH_STYLES[kind], pane: "bike-paths" }).addTo(bikePathLayer);
  }
}


// The switch starts on when you get around by bike; choosing Bike turns it on.
function setUpBikePaths() {
  map.on("zoomend", renderBikePaths);
  renderBikePaths();
}

// ---- Emergency phones (see emergency-phones.js) ----

// Small blue dots for campus emergency phones; a tap says what they are.
function drawEmergencyPhones() {
  for (const [lat, lng] of EMERGENCY_PHONES) {
    L.circleMarker([lat, lng], { pane: "phones", radius: 5, color: "#ffffff", weight: 2, fillColor: "#1d4ed8", fillOpacity: 1 })
      .bindTooltip("Emergency phone")
      .bindPopup("<strong>Emergency phone</strong><br>Press the button to reach police.<br><small>Location from OpenStreetMap, which may not show every phone.</small>")
      .addTo(phoneLayer);
  }
}

// ---- Travel buffers (see buffers.js) ----

// The extra minutes for a leg, and the note shown with it.
// A leg's extra minutes and note: its Best saved route's own delay, or the
// default slider for trips without a saved route.
function legBuffer(from, to, mode) {
  const extra = tripExtraMinutes(savedRoutes[legRouteKey(from, to, mode)], extraMinutes);
  return { extra, note: extraMinutesNote(extra) };
}

// Saves the reason for a stop into its trip, then updates your usual delays.
function labelSavedStop(mode, date, index, reason) {
  const list = TRIP_LISTS[mode] ?? TRIP_LISTS.walk;
  const relabeled = list
    .get()
    .map((trip) =>
      trip.date === date && trip.stops?.[index]
        ? { ...trip, stops: trip.stops.map((stop, i) => (i === index ? { ...stop, reason } : stop)) }
        : trip,
    );
  list.set(relabeled);
  saveToStorage(list.key, relabeled);
  renderUsualDelays();
}

// "Your usual delays" in the Record tab, from stops you labeled.
function renderUsualDelays() {
  const delays = usualDelays([...walks, ...rides, ...wheelchairTrips]);
  document.getElementById("usual-delays").textContent =
    delays.length === 0
      ? "Label the stops after a trip and your usual delays show up here."
      : "Your usual delays: " +
        delays.map(({ near, averageSeconds, count }) => `${formatElapsed(averageSeconds)} near ${near} (${count}×)`).join(", ") +
        ".";
}

// The Extra time slider above the walks: 0–15 minutes added to every leg.
function setUpTravelBuffer() {
  const slider = document.getElementById("extra-minutes");
  const label = document.getElementById("extra-minutes-value");
  const show = () => {
    slider.value = String(extraMinutes);
    label.textContent = `${extraMinutes} min`;
  };
  slider.addEventListener("input", () => {
    extraMinutes = Number(slider.value);
    label.textContent = `${extraMinutes} min`;
  });
  // Redraw once the slider is let go, not on every step of dragging.
  slider.addEventListener("change", () => {
    saveToStorage(TRAVEL_BUFFER_STORAGE_KEY, extraMinutes);
    renderRoutes();
  });
  show();
}

// ---- Saved routes (Idea A, see saved-routes.js) ----

// A trip's key: its two places (a building, or "start" for your starting point) and mode.
function legRouteKey(from, to, mode) {
  const id = (entry) => (entry.isStartingPoint ? "start" : entry.buildingId);
  return savedRouteKey(id(from), id(to), mode);
}

// Draws the Backup and Previous best you chose to show (thin dashed lines) and
// returns the Best route to draw in place of the router's, if there is one.
function drawSavedRoutes(from, to, mode) {
  const key = legRouteKey(from, to, mode);
  const slots = savedRoutes[key] ?? {};
  sharedRoutes.forEach((route, index) => {
    if (route.key === key && shownSavedSlots.has(`${key}|shared-${index}`)) {
      L.polyline(route.path, { color: "#7c3aed", weight: 4, opacity: 0.9, dashArray: "2 8", lineCap: "round" })
        .bindTooltip("A route shared with you")
        .addTo(routeLayer);
    }
  });
  for (const slot of ["backup", "previous"]) {
    if (slots[slot] && shownSavedSlots.has(`${key}|${slot}`)) {
      L.polyline(slots[slot].path, { color: "#64748b", weight: 4, opacity: 0.9, dashArray: "6 6" })
        .bindTooltip(slot === "backup" ? "Your backup route" : "Your previous best route")
        .addTo(routeLayer);
    }
  }
  return slots.best ?? null;
}

const SAVED_SLOT_LABELS = { best: "Best", backup: "Backup", previous: "Previous best" };

// A leg's "Saved routes" section: each saved slot with its buttons.
function appendSavedRoutesControls(item, from, to, mode) {
  const key = legRouteKey(from, to, mode);
  const slots = savedRoutes[key] ?? {};
  const received = sharedRoutes.map((route, index) => ({ route, index })).filter(({ route }) => route.key === key);
  if (Object.keys(slots).length === 0 && received.length === 0) return;
  const details = document.createElement("details");
  details.className = "saved-routes";
  details.open = openSavedRouteTrips.has(key);
  details.addEventListener("toggle", () => (details.open ? openSavedRouteTrips.add(key) : openSavedRouteTrips.delete(key)));
  let html = "<summary>Saved routes</summary>";
  for (const slot of SAVED_ROUTE_SLOTS) {
    const route = slots[slot];
    if (!route) continue;
    const when = new Date(route.date).toLocaleDateString([], { month: "short", day: "numeric" });
    const actions = [];
    if (slot !== "best") {
      actions.push(`<button type="button" class="chip" data-act="show" data-slot="${slot}" aria-pressed="${shownSavedSlots.has(`${key}|${slot}`)}">Show on map</button>`);
      actions.push(`<button type="button" class="chip" data-act="${slot === "backup" ? "promote" : "previous"}">${slot === "backup" ? "Make best" : "Use previous best"}</button>`);
    }
    actions.push(
      `<span class="route-extra">Extra ${cleanExtraMinutes(route.extraMinutes)} min</span>` +
        `<button type="button" class="chip" data-act="extra-down" data-slot="${slot}" aria-label="Less extra time">−</button>` +
        `<button type="button" class="chip" data-act="extra-up" data-slot="${slot}" aria-label="More extra time">+</button>`,
    );
    actions.push(`<button type="button" class="chip" data-act="delete" data-slot="${slot}">Delete</button>`);
    html += `<div class="saved-route-row spot-filters"><span>${SAVED_SLOT_LABELS[slot]} · ${formatElapsed(route.seconds)} · ${Math.round(route.meters)} m · ${when}</span>${actions.join("")}</div>`;
  }
  for (const { route, index } of received) {
    const when = new Date(route.date).toLocaleDateString([], { month: "short", day: "numeric" });
    html +=
      `<div class="saved-route-row spot-filters"><span>Shared route · ${formatElapsed(route.seconds)} · ${Math.round(route.meters)} m · ${when} · extra ${cleanExtraMinutes(route.extraMinutes)} min</span>` +
      `<button type="button" class="chip" data-act="show" data-slot="shared-${index}" aria-pressed="${shownSavedSlots.has(`${key}|shared-${index}`)}">Show on map</button>` +
      `<button type="button" class="chip" data-act="delete-shared" data-index="${index}">Delete</button></div>`;
  }
  // Share this trip's own routes (never a trip to or from your starting point).
  if (Object.keys(slots).length > 0 && isShareableTrip(key)) {
    html +=
      `<div class="saved-route-row spot-filters">` +
      `<button type="button" class="chip" data-act="share-qr">Share routes (QR code)</button>` +
      `<button type="button" class="chip" data-act="share-link">Share routes (link)</button></div>`;
  }
  details.innerHTML = html;
  details.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-act]");
    if (!button) return;
    const { act, slot } = button.dataset;
    const mine = SAVED_ROUTE_SLOTS.map((name) => slots[name]).filter(Boolean);
    const what = `${mine.length} route${mine.length === 1 ? "" : "s"} for ${classPlace(from)} → ${classPlace(to)}`;
    if (act === "share-qr") {
      showQrCode({ hash: encodeRoutesShare(key, mine), title: "My saved routes", what });
      return;
    }
    if (act === "share-link") {
      sendLink({ hash: encodeRoutesShare(key, mine), title: "My saved routes", what, showMessage: showShareMessage });
      return;
    }
    if (act === "delete-shared") {
      sharedRoutes = sharedRoutes.filter((_, index) => index !== Number(button.dataset.index));
      saveToStorage(SHARED_ROUTES_STORAGE_KEY, sharedRoutes);
      shownSavedSlots.clear();
      renderRoutes();
      return;
    }
    if (act === "show") {
      const shown = `${key}|${slot}`;
      if (shownSavedSlots.has(shown)) shownSavedSlots.delete(shown);
      else shownSavedSlots.add(shown);
    } else {
      if (act === "promote") savedRoutes = promoteBackup(savedRoutes, key);
      if (act === "previous") savedRoutes = usePreviousBest(savedRoutes, key);
      if (act === "delete") savedRoutes = deleteSavedSlot(savedRoutes, key, slot);
      if (act === "extra-up") savedRoutes = changeRouteExtra(savedRoutes, key, slot, 1);
      if (act === "extra-down") savedRoutes = changeRouteExtra(savedRoutes, key, slot, -1);
      saveToStorage(SAVED_ROUTES_STORAGE_KEY, savedRoutes);
    }
    renderRoutes();
  });
  item.appendChild(details);
}

// Deletes everything this app saved on this device, after asking, then reloads.
function setUpDeleteAllData() {
  document.getElementById("delete-all-data").addEventListener("click", async () => {
    let keys;
    try {
      keys = appStorageKeys(Object.keys(localStorage));
    } catch {
      document.getElementById("delete-data-note").textContent = "This browser isn't letting the app use storage, so there's nothing saved to delete.";
      return;
    }
    if (keys.length === 0) {
      document.getElementById("delete-data-note").textContent = "Nothing is saved on this device.";
      return;
    }
    const message =
      "Delete everything Class Routes saved on this device: your classes, blocks, starting point, timed walks and rides, " +
      "saved routes, study spots you added, reports, settings and the offline copy? This can't be undone.";
    if (!confirm(message)) return;
    for (const key of keys) localStorage.removeItem(key);
    // The offline copy too: cached route requests include your starting point.
    if ("caches" in window) {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name.startsWith("class-routes-")).map((name) => caches.delete(name)));
    }
    location.reload();
  });
}

function setUpSavedRoutes() {
  document.getElementById("delete-saved-routes").addEventListener("click", () => {
    const count = Object.keys(savedRoutes).length;
    if (count === 0) {
      document.getElementById("saved-routes-note").textContent = "You have no saved routes.";
      return;
    }
    if (!confirm(`Delete all saved routes for ${count} trip${count === 1 ? "" : "s"}? This can't be undone.`)) return;
    savedRoutes = {};
    saveToStorage(SAVED_ROUTES_STORAGE_KEY, savedRoutes);
    shownSavedSlots.clear();
    document.getElementById("saved-routes-note").textContent = "All saved routes deleted.";
    renderRoutes();
  });
}

// ---- Leave reminders (see reminders.js) ----

const REMINDER_MINUTES_STORAGE_KEY = "class-routes.reminder-minutes";
let reminderMinutes = loadSaved(REMINDER_MINUTES_STORAGE_KEY, parseReminderMinutes);
// Banners already shown, as "date|label", so each shows once a day.
const shownReminders = new Set();

// The picked day's leave-by times, for reminders: every trip to a class
// (not the walk back to your starting point), with its extra time.
function reminderItems() {
  return recordLegs
    .filter((leg) => !leg.to.isStartingPoint)
    .map((leg) => {
      const { extra } = legBuffer(leg.from, leg.to, leg.mode);
      const travelMinutes = leg.minutes + extra;
      const roomMinutes = leg.to.room ? MINUTES_FROM_ENTRANCE_TO_ROOM : 0;
      const how = { bike: "by bike", wheelchair: "by wheelchair" }[leg.mode] ?? "walk";
      return {
        leg,
        label: `${classLabel(leg.to)}, ${classPlace(leg.to)}`,
        leaveBy: toMinutes(leg.to.time) - travelMinutes - roomMinutes,
        travel: `${travelMinutes} min ${how} from ${classPlace(leg.from)}${extra ? ` (includes ${extra} min extra)` : ""}`,
      };
    });
}

// The date of the day picked above: today, or that weekday later this week.
function dateForSelectedDay() {
  const date = new Date();
  date.setDate(date.getDate() + ((selectedDay - date.getDay() + 7) % 7));
  return date;
}

// Downloads a calendar file with this day's leave reminders.
function downloadReminders() {
  const note = document.getElementById("reminder-note");
  const items = reminderItems();
  if (items.length === 0) {
    note.textContent = `No trips to classes on ${DAY_LONG[selectedDay]}, so there's nothing to remind you about.`;
    return;
  }
  const date = dateForSelectedDay();
  const file = new Blob([remindersIcs(items, date, reminderMinutes)], { type: "text/calendar" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `class-routes-${DAY_LONG[selectedDay].toLowerCase()}.ics`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  note.textContent =
    `Saved ${items.length} reminder${items.length === 1 ? "" : "s"} for ${date.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}. ` +
    "Open the file to add them to your calendar. If your classes or extra time change, add them again.";
}

// While the app is open: a banner when it's nearly time to leave for a class today.
function checkLeaveReminder() {
  const now = new Date();
  if (selectedDay !== now.getDay()) return;
  const today = now.toDateString();
  const shown = new Set([...shownReminders].filter((key) => key.startsWith(today)).map((key) => key.slice(today.length + 1)));
  const item = dueReminder(reminderItems(), now.getHours() * 60 + now.getMinutes(), reminderMinutes, shown);
  if (!item) return;
  shownReminders.add(`${today}|${item.label}`);
  const minutesLeft = item.leaveBy - (now.getHours() * 60 + now.getMinutes());
  document.getElementById("leave-text").textContent =
    minutesLeft > 0 ? `Leave in ${minutesLeft} min for ${item.label}: ${item.travel}.` : `Time to leave for ${item.label}: ${item.travel}.`;
  const banner = document.getElementById("leave-banner");
  banner.hidden = false;
  document.getElementById("leave-start").onclick = () => {
    banner.hidden = true;
    const index = recordLegs.indexOf(item.leg);
    if (!recordRunning && index !== -1) {
      document.getElementById("record-leg").value = String(index);
      recordPickedLabel = legLabel(item.leg);
      buildRecordTimer();
    }
    showView("record");
  };
}

function setUpLeaveReminders() {
  const minutes = document.getElementById("reminder-minutes");
  minutes.value = String(reminderMinutes);
  minutes.addEventListener("change", () => {
    reminderMinutes = parseReminderMinutes(minutes.value);
    saveToStorage(REMINDER_MINUTES_STORAGE_KEY, reminderMinutes);
  });
  document.getElementById("add-reminders").addEventListener("click", downloadReminders);
  document.getElementById("leave-dismiss").addEventListener("click", () => {
    document.getElementById("leave-banner").hidden = true;
  });
  setInterval(checkLeaveReminder, 30 * 1000);
  setTimeout(checkLeaveReminder, 3000); // once the day's routes have loaded
}

// ---- Options toggle (phones) ----

const OPTIONS_OPEN_STORAGE_KEY = "class-routes.options-open";

// On phones the controls above the map fold into "▾ Options" so the map gets
// more room; the choice is remembered. (Laptops don't show the toggle.)
function setUpOptionsToggle() {
  const bar = document.getElementById("spot-bar");
  const toggle = document.getElementById("options-toggle");
  const show = (open) => {
    bar.classList.toggle("options-folded", !open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? "▴ Fewer options" : "▾ Options";
  };
  let open = loadSaved(OPTIONS_OPEN_STORAGE_KEY, (json) => json === "true");
  show(open);
  toggle.addEventListener("click", () => {
    open = !open;
    saveToStorage(OPTIONS_OPEN_STORAGE_KEY, open);
    show(open);
    map.invalidateSize();
  });
}

// ---- Record tab (see record.js and gps-track.js) ----

// Today's legs, for picking what to record: { from, to, mode, meters, minutes }.
let recordLegs = [];
// The timer shown in the Record tab, and whether it's running. A running timer
// is never replaced, so changing the day or classes can't cancel it.
let recordTimer = null;
let recordRunning = false;
// The trip you picked yourself (its label), kept when the list is redrawn;
// otherwise the next leg is suggested.
let recordPickedLabel = null;

function legLabel(leg) {
  return `${classPlace(leg.from)} → ${classPlace(leg.to)} (${leg.minutes} min ${{ bike: "by bike", wheelchair: "by wheelchair" }[leg.mode] ?? "walk"})`;
}

// "Time this walk →" in the Walks list: opens the Record tab with that leg picked.
function timeThisLegButton(from, to, noun) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "secondary time-leg";
  button.textContent = `Time this ${noun} →`;
  button.addEventListener("click", () => {
    const index = recordLegs.findIndex((leg) => leg.from === from && leg.to === to);
    if (!recordRunning && index !== -1) {
      document.getElementById("record-leg").value = String(index);
      recordPickedLabel = legLabel(recordLegs[index]);
      buildRecordTimer();
    }
    showView("record");
  });
  return button;
}

// Fills the trip picker with today's legs plus a free trip, keeping your pick
// when it's still there, or suggesting the next leg on today's schedule.
// rebuild false keeps the current timer (and its result) on screen.
function renderRecordView(rebuild = true) {
  const select = document.getElementById("record-leg");
  const previous = recordRunning ? select.selectedOptions[0]?.textContent : recordPickedLabel;
  select.innerHTML =
    recordLegs.map((leg, index) => `<option value="${index}">${escapeHtml(legLabel(leg))}</option>`).join("") +
    `<option value="free">Free trip (go anywhere, stop when you're done)</option>`;
  const kept = [...select.options].find((option) => option.textContent === previous);
  if (kept) {
    select.value = kept.value;
  } else if (recordLegs.length > 0) {
    const now = new Date();
    const arriving = recordLegs.map((leg) => ({ arriveBy: leg.to.isStartingPoint ? null : toMinutes(leg.to.time) }));
    const index = selectedDay === now.getDay() ? suggestLegIndex(arriving, now.getHours() * 60 + now.getMinutes()) : 0;
    select.value = String(index);
  } else {
    select.value = "free";
  }
  select.disabled = recordRunning;
  const note = document.getElementById("record-note");
  if (recordRunning) note.textContent = "Recording… finish this trip before picking another.";
  else if (recordLegs.length === 0) note.textContent = `No class walks on ${DAY_LONG[selectedDay]}; you can still record a free trip.`;
  else note.textContent = `${DAY_LONG[selectedDay]}'s walks. Changing the day, Walk / Bike or your classes won't stop a trip you're recording.`;
  if (rebuild && !recordRunning) buildRecordTimer();
}

function buildRecordTimer() {
  const value = document.getElementById("record-leg").value;
  const onRunningChange = (running) => {
    recordRunning = running;
    renderRecordView(false);
  };
  const leg = recordLegs[Number(value)];
  recordTimer =
    value === "free" || !leg
      ? createTripTimer({ predictedMinutes: null, routeMeters: null, from: null, to: null, mode: travelMode, onRunningChange })
      : createTripTimer({ predictedMinutes: leg.minutes, routeMeters: leg.meters, from: leg.from, to: leg.to, mode: leg.mode, onRunningChange });
  document.getElementById("record-timer").replaceChildren(recordTimer);
}

function setUpRecordView() {
  renderUsualDelays();
  document.getElementById("record-leg").addEventListener("change", (event) => {
    recordPickedLabel = event.target.selectedOptions[0].textContent;
    if (!recordRunning) buildRecordTimer();
  });
  renderRecordView();
}

// ---- Starting point ----

// The "Starting point" line above the walks: where it is, and buttons to pick,
// change or remove it.
function showStartingPoint() {
  document.getElementById("start-text").textContent = startingPoint
    ? "Starting point set (🏠 on the map). Walks go from it to your first class and back."
    : "No starting point yet. Pick one to add walks to your first class and back.";
  document.getElementById("start-pick").textContent = startingPoint ? "Change" : "Pick on map";
  document.getElementById("start-clear").hidden = !startingPoint;
}

// Waits for a tap on the map to set the starting point. While picking, taps on
// study spots and routes reach the map instead of opening their popups.
function setUpStartingPoint() {
  const banner = document.getElementById("start-banner");
  const mapElement = document.getElementById("map");
  L.DomEvent.disableClickPropagation(banner);
  const BannerControl = L.Control.extend({ onAdd: () => banner });
  new BannerControl({ position: "topright" }).addTo(map);

  function setPicking(isPicking) {
    pickingStartingPoint = isPicking;
    banner.hidden = !isPicking;
    mapElement.classList.toggle("picking-start", isPicking);
  }

  document.getElementById("start-pick").addEventListener("click", () => {
    // Placing a new study spot also waits for a map tap, so only one can wait at a time.
    if (pendingSpot) document.getElementById("cancel-placing").click();
    setPicking(true);
    revealMap();
  });
  document.getElementById("start-cancel").addEventListener("click", () => setPicking(false));
  document.getElementById("add-spot-toggle").addEventListener("click", () => setPicking(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && pickingStartingPoint) setPicking(false);
  });
  document.getElementById("start-clear").addEventListener("click", () => {
    startingPoint = null;
    try {
      localStorage.removeItem(STARTING_POINT_STORAGE_KEY);
    } catch {
      // Storage unavailable: it's cleared for this visit.
    }
    renderRoutes();
  });
  map.on("click", (event) => {
    if (!pickingStartingPoint || pendingSpot) return;
    startingPoint = { lat: Number(event.latlng.lat.toFixed(6)), lng: Number(event.latlng.lng.toFixed(6)) };
    saveToStorage(STARTING_POINT_STORAGE_KEY, startingPoint);
    setPicking(false);
    renderRoutes();
  });
}

// ---- Time between two points (lookup logic in trip-planner.js) ----

const TRIP_COLOR = "#7c3aed";
// The trip being timed: the two places found for what was typed, and the
// walking route between them.
const trip = { from: null, to: null, walk: null, bike: null, wheelchair: null };
let tripGeneration = 0;
// Whether the panel shows the full trip or only its total time. Phones start
// with only the total, so the panel doesn't cover the whole map.
let tripDetailsShown = true;

function tripPlaces() {
  return [...BUILDINGS, ...STUDY_SPOTS, ...addedSpots, ...DINING_HALLS];
}

function showTripDetails() {
  const hasResult = trip.from !== null && trip.to !== null;
  const button = document.getElementById("trip-details");
  button.hidden = !hasResult;
  button.textContent = tripDetailsShown ? "Less" : "Details";
  button.setAttribute("aria-expanded", String(tripDetailsShown));
  const panel = document.getElementById("trip-panel");
  panel.classList.toggle("trip-collapsed", hasResult && !tripDetailsShown);
  // The Walk / Bike switch only means something once there's a trip to time.
  panel.classList.toggle("trip-unset", !hasResult);
}

function tripPin(point, letter) {
  const icon = L.divIcon({ className: "trip-pin", html: letter, iconSize: [26, 26], iconAnchor: [13, 13] });
  return L.marker([point.lat, point.lng], { icon, interactive: false, keyboard: false });
}

// Addresses already looked up this visit, so searching again doesn't ask twice.
const addressCache = new Map();
let lastAddressSearchAt = 0;

// Finds what was typed: a place the app knows by name, or an address in
// Champaign–Urbana. Returns { lat, lng, name } or null if nothing matched;
// throws if the address search couldn't be reached.
async function findTripPlace(query) {
  const known = findKnownPlace(query, tripPlaces());
  if (known) return { lat: known.lat, lng: known.lng, name: known.name };
  const key = simplifyName(query);
  if (!addressCache.has(key)) {
    // The address search allows one search per second.
    const wait = lastAddressSearchAt + ADDRESS_SEARCH_GAP_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastAddressSearchAt = Date.now();
    const response = await fetch(addressSearchUrl(query), { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`Address search failed: ${response.status}`);
    addressCache.set(key, parseAddressResults(await response.json()));
  }
  return addressCache.get(key);
}

// The walk or bike ride between the two places, on the map and in the panel.
async function renderTrip() {
  const generation = ++tripGeneration;
  tripLayer.clearLayers();
  const step = document.getElementById("trip-step");
  const result = document.getElementById("trip-result");
  result.innerHTML = "";
  showTripDetails();
  if (!trip.from || !trip.to) {
    step.textContent = "";
    return;
  }
  tripPin(trip.from, "A").addTo(tripLayer);
  tripPin(trip.to, "B").addTo(tripLayer);
  step.textContent = `A: ${trip.from.name} → B: ${trip.to.name}`;
  result.innerHTML = '<p class="status">Finding the time…</p>';

  trip.walk ??= fetchRoute(trip.from, trip.to, "foot");
  const byBike = travelMode === "bike";
  const byWheelchair = travelMode === "wheelchair";
  if (byBike) trip.bike ??= fetchRoute(trip.from, trip.to, "bike");
  if (byWheelchair) trip.wheelchair ??= fetchWheelchairRoute(trip.from, trip.to);
  const [walk, bike, chair] = await Promise.all([trip.walk, byBike ? trip.bike : null, byWheelchair ? trip.wheelchair : null]);
  if (generation !== tripGeneration) return;
  const walkMinutes = walkMinutesFor(walk.meters);
  const lines = [];
  if (chair?.unreachable) trip.wheelchair = null; // try again next time
  if (chair?.noRoute) {
    lines.push(
      chair.unreachable
        ? "<strong>Couldn't reach the accessible route service.</strong> Check your connection and try again."
        : "<strong>No accessible route found.</strong> The map may be missing a ramp or step-free path between these places.",
    );
  } else if (chair) {
    const chairMinutes = wheelchairMinutes(chair.seconds, chair.meters, wheelchairSpeed(wheelchairTrips));
    L.polyline(chair.path, { color: TRIP_COLOR, weight: 5, opacity: 0.9 })
      .bindTooltip(`${chairMinutes} min ♿`, { permanent: true, direction: "center" })
      .addTo(tripLayer);
    lines.push(`<strong>${chairMinutes} min by wheelchair</strong> · ${Math.round(chair.meters)} m, accessible route`, `<small>${WHEELCHAIR_DATA_NOTE}</small>`);
  } else if (bike) {
    const speed = bikingSpeed(rides);
    const bikeTime = bikeTripMinutes(bike.seconds, bike.meters, speed);
    L.polyline(bike.path, { color: TRIP_COLOR, weight: 5, opacity: 0.9 })
      .bindTooltip(`${bikeTime} min by bike`, { permanent: true, direction: "center" })
      .addTo(tripLayer);
    lines.push(
      `<strong>${bikeTotalText(bikeTime, walkMinutes, speed.isYours)}</strong>`,
      `${Math.round(bike.meters)} m by bike route${bike.isEstimate ? " (straight-line estimate)" : ""}.`,
    );
    if (bikeTime >= walkMinutes) lines.push("<em>Walking is just as fast for this one.</em>");
  } else {
    L.polyline(walk.path, { color: TRIP_COLOR, weight: 5, opacity: 0.9 })
      .bindTooltip(`${walkMinutes} min walk`, { permanent: true, direction: "center" })
      .addTo(tripLayer);
    lines.push(
      `<strong>${walkMinutes} min walk</strong> · ${Math.round(walk.meters)} m${walk.isEstimate ? " (straight-line estimate)" : ""}`,
    );
    const pace = walkingPace(walks);
    lines.push(`<small>At ${pace.isYours ? "your" : "a standard"} pace of ${pace.mph.toFixed(1)} mph.</small>`);
  }
  result.innerHTML = lines.map((line) => `<p>${line}</p>`).join("");
  // Leave room on the right for the panel, so it doesn't cover the trip.
  const panelWidth = document.getElementById("trip-control").offsetWidth;
  map.fitBounds(L.featureGroup(tripLayer.getLayers()).getBounds(), {
    paddingTopLeft: [40, 40],
    paddingBottomRight: [Math.min(panelWidth + 30, map.getSize().x / 2), 40],
  });
}

// The "Time between two points" panel in the map's corner: type a start and an
// end (or pick each with 📍 and a tap on the map), press Find times, then
// switch between Walk and Bike.
function setUpTripControl() {
  const control = document.getElementById("trip-control");
  const toggle = document.getElementById("trip-toggle");
  const panel = document.getElementById("trip-panel");
  const form = document.getElementById("trip-form");
  const fromInput = document.getElementById("trip-from");
  const toInput = document.getElementById("trip-to");
  const findButton = document.getElementById("trip-find");
  const message = document.getElementById("trip-message");
  // Same as the add-spot panel: clicks and scrolls on the panel stay off the map.
  L.DomEvent.disableClickPropagation(control);
  L.DomEvent.disableScrollPropagation(control);
  const TripControl = L.Control.extend({ onAdd: () => control });
  new TripControl({ position: "topright" }).addTo(map);

  function showMessage(text, isError = false) {
    message.textContent = text;
    message.className = isError ? "form-error" : "status";
  }

  // Points picked by tapping the map, by box ("from" / "to"). Typing in a
  // box replaces its pin.
  const pinned = { from: null, to: null };
  let picking = null;
  const inputs = { from: fromInput, to: toInput };
  const mapElement = document.getElementById("map");

  // Waits for a tap on the map for From or To (null stops waiting). While
  // waiting, the panel steps aside (hidden, not closed, so nothing typed is
  // lost) and a banner with Cancel takes its place; taps on study spots reach
  // the map instead of opening popups. Every way of stopping goes through
  // here, so the panel always comes back.
  const pickBanner = document.getElementById("trip-pick-banner");
  L.DomEvent.disableClickPropagation(pickBanner);
  const PickBannerControl = L.Control.extend({ onAdd: () => pickBanner });
  new PickBannerControl({ position: "topright" }).addTo(map);

  function setPicking(which) {
    picking = which;
    mapElement.classList.toggle("picking-start", which !== null);
    control.querySelectorAll(".trip-pick").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.pick === which)));
    control.hidden = which !== null;
    pickBanner.hidden = which === null;
    if (which) document.getElementById("trip-pick-text").textContent = `Tap the map to set ${which === "from" ? "From" : "To"}.`;
  }

  document.getElementById("trip-pick-cancel").addEventListener("click", () => setPicking(null));

  control.querySelectorAll(".trip-pick").forEach((button) =>
    button.addEventListener("click", () => {
      // Placing a study spot or a starting point also waits for a tap; only one can wait.
      if (pendingSpot) document.getElementById("cancel-placing").click();
      if (pickingStartingPoint) document.getElementById("start-cancel").click();
      setPicking(picking === button.dataset.pick ? null : button.dataset.pick);
    }),
  );
  // Shows the pins dropped so far while the other place is still missing, so
  // you can see where you tapped (A for From, B for To).
  function showDroppedPins() {
    if (fromInput.value.trim() && toInput.value.trim()) return; // the trip draws its own pins
    tripLayer.clearLayers();
    if (pinned.from) tripPin(pinned.from, "A").addTo(tripLayer);
    if (pinned.to) tripPin(pinned.to, "B").addTo(tripLayer);
  }

  for (const which of ["from", "to"]) {
    inputs[which].addEventListener("input", () => {
      pinned[which] = null;
      showDroppedPins();
    });
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && picking) {
      setPicking(null);
      showMessage("");
    }
  });
  document.getElementById("add-spot-toggle").addEventListener("click", () => setPicking(null));
  document.getElementById("start-pick").addEventListener("click", () => setPicking(null));
  map.on("click", (event) => {
    if (!picking || pendingSpot || pickingStartingPoint) return;
    const which = picking;
    pinned[which] = droppedPin(event.latlng.lat, event.latlng.lng);
    inputs[which].value = DROPPED_PIN_NAME;
    setPicking(null);
    showMessage("");
    // Both places set: find the times right away; otherwise show the pin so far.
    if (fromInput.value.trim() && toInput.value.trim()) form.requestSubmit();
    else showDroppedPins();
  });

  function showPanel(isOpen) {
    panel.hidden = !isOpen;
    toggle.setAttribute("aria-expanded", String(isOpen));
    renderTrip();
  }

  toggle.addEventListener("click", () => {
    if (!panel.hidden) {
      fromInput.focus();
      return;
    }
    showMessage("");
    showPanel(true);
    revealMap();
    fromInput.focus();
  });
  document.getElementById("trip-close").addEventListener("click", () => {
    Object.assign(trip, { from: null, to: null, walk: null, bike: null, wheelchair: null });
    form.reset();
    pinned.from = null;
    pinned.to = null;
    setPicking(null);
    showMessage("");
    showPanel(false);
  });
  document.getElementById("trip-details").addEventListener("click", () => {
    tripDetailsShown = !tripDetailsShown;
    showTripDetails();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const problem = tripQueryError(fromInput.value, "from") || tripQueryError(toInput.value, "to");
    if (problem) {
      showMessage(problem, true);
      return;
    }
    findButton.disabled = true;
    showMessage("Looking up the places…");
    try {
      const from = pinned.from ?? (await findTripPlace(fromInput.value));
      const to = from ? (pinned.to ?? (await findTripPlace(toInput.value))) : null;
      const missing = !from ? fromInput.value : !to ? toInput.value : null;
      if (missing !== null) {
        showMessage(
          `Couldn't find "${missing.trim()}" in Champaign–Urbana. Check the spelling, or try a street address like 201 N Goodwin Ave or a building name like Siebel.`,
          true,
        );
        return;
      }
      Object.assign(trip, { from, to, walk: null, bike: null, wheelchair: null });
      tripDetailsShown = !PHONE_SCREEN.matches;
      showMessage("");
      renderTrip();
    } catch {
      showMessage("Couldn't reach the address search. Check your connection and try again, or type a building name.", true);
    } finally {
      findButton.disabled = false;
    }
  });
}

let routeGeneration = 0;

async function renderRoutes() {
  const generation = ++routeGeneration;
  const status = document.getElementById("route-status");
  const legList = document.getElementById("leg-list");
  routeLayer.clearLayers();
  legList.innerHTML = "";
  showPaceNote();

  showStartingPoint();
  const day = classesOn(selectedDay);
  day.forEach((entry, index) => {
    const building = findBuilding(entry.buildingId);
    L.marker([building.lat, building.lng])
      .bindTooltip(`${index + 1}. ${escapeHtml(classLabel(entry))} · ${formatTime(entry.time)}`)
      .addTo(routeLayer);
  });
  if (startingPoint) {
    const icon = L.divIcon({ className: "start-marker", html: "🏠", iconSize: [30, 30] });
    L.marker([startingPoint.lat, startingPoint.lng], { icon, keyboard: false })
      .bindTooltip("Your starting point")
      .addTo(routeLayer);
  }

  // Each walk goes from one stop to the next: your starting point (if set),
  // your classes in order, and back to your starting point.
  const stops = dayStops(day, startingPoint ? startingStop() : null);
  recordLegs = [];
  renderRecordView();
  if (stops.length < 2) {
    const pickHint = startingPoint ? "" : " Pick a starting point above to see walks to and from it.";
    status.textContent =
      day.length === 0
        ? `No classes on ${DAY_LONG[selectedDay]}.`
        : `Only one class on ${DAY_LONG[selectedDay]}, so there are no walks between classes.${pickHint}`;
    if (day.length === 1) {
      const building = findBuilding(day[0].buildingId);
      map.setView([building.lat, building.lng], 17);
    }
    return;
  }
  const byBike = travelMode === "bike";
  const byWheelchair = travelMode === "wheelchair";
  status.textContent = byBike ? "Finding bike routes…" : byWheelchair ? "Finding accessible routes…" : "Finding walking routes…";

  const routesFor = (profile) =>
    Promise.all(stops.slice(1).map((entry, index) => cachedRoute(placeOf(stops[index]), placeOf(entry), profile)));
  const [legs, bikeLegs, wheelchairLegs] = await Promise.all([
    routesFor("foot"),
    byBike ? routesFor("bike") : null,
    byWheelchair ? routesFor("wheelchair") : null,
  ]);
  if (generation !== routeGeneration) return;

  const speed = bikingSpeed(rides);
  const chairSpeed = wheelchairSpeed(wheelchairTrips);
  legs.forEach((leg, index) => {
    const from = stops[index];
    const to = stops[index + 1];
    const walkMinutes = walkMinutesFor(leg.meters);
    if (byWheelchair) {
      const chairLeg = wheelchairLegs[index];
      if (!chairLeg.noRoute) {
        recordLegs.push({ from, to, mode: "wheelchair", meters: chairLeg.meters, minutes: wheelchairMinutes(chairLeg.seconds, chairLeg.meters, chairSpeed) });
      }
      legList.appendChild(wheelchairLegItem(from, to, chairLeg));
      return;
    }
    recordLegs.push(
      byBike
        ? { from, to, mode: "bike", meters: bikeLegs[index].meters, minutes: bikeTripMinutes(bikeLegs[index].seconds, bikeLegs[index].meters, speed) }
        : { from, to, mode: "walk", meters: leg.meters, minutes: walkMinutes },
    );
    if (byBike) {
      legList.appendChild(bikeLegItem(from, to, bikeLegs[index], walkMinutes));
      return;
    }
    const best = drawSavedRoutes(from, to, "walk");
    L.polyline(best?.path ?? leg.path, { color: colorFor(to), weight: 5, opacity: 0.85 })
      .bindTooltip(`${walkMinutes + legBuffer(from, to, "walk").extra} min walk${best ? " (your route)" : ""}`, { permanent: true, direction: "center" })
      .addTo(routeLayer);
    legList.appendChild(walkLegItem(from, to, leg, walkMinutes));
  });

  renderRecordView();

  const anyEstimates = [...legs, ...(bikeLegs ?? [])].some((leg) => leg.isEstimate);
  const notes = [];
  if (anyEstimates) notes.push("Couldn't reach the routing service, so some routes are straight-line estimates.");
  if (byWheelchair) notes.push(WHEELCHAIR_DATA_NOTE);
  status.textContent = notes.join(" ");
  // Frame the walks together with the study spots, so both are visible at once.
  const visibleLayers = [...routeLayer.getLayers(), ...spotLayer.getLayers()];
  frameDay(L.featureGroup(visibleLayers).getBounds());
}

// Automatic framing never zooms out past this, so the map doesn't open on the
// whole city; you can still zoom out further by hand.
const DAY_FRAME_MIN_ZOOM = 14;
// The day's framing, waiting for the map to be shown when it was hidden (a map
// with no size can't be measured, and fitting then picks a wrong zoom).
let pendingDayFrame = null;

function frameDay(bounds) {
  const size = map.getSize();
  if (document.getElementById("map").hidden || size.x === 0 || size.y === 0) {
    pendingDayFrame = bounds;
    return;
  }
  pendingDayFrame = null;
  const zoom = Math.max(DAY_FRAME_MIN_ZOOM, map.getBoundsZoom(bounds, false, L.point(30, 30)));
  map.setView(bounds.getCenter(), zoom);
}

// The Week view shows your own classes and blocks.
// The day the phone's Week view was last swiped to, so redrawing the week (for
// example after an edit) doesn't jump away from where you swiped.
let weekScrolledToDay = null;

// On phones, swipes the Week view so the picked day is at the left edge.
// Does nothing while the Week view is hidden; showView calls it when it opens.
function scrollWeekToSelectedDay() {
  const week = document.getElementById("week");
  if (!PHONE_SCREEN.matches || week.hidden) return;
  const firstDay = WEEK_ORDER[firstVisibleWeekIndex(WEEK_ORDER, selectedDay)];
  const dayName = week.querySelector(`.week-day-name[data-day="${firstDay}"]`);
  const hourColumn = week.querySelector(".week-header > div");
  week.scrollLeft = dayName.offsetLeft - hourColumn.offsetWidth;
  weekScrolledToDay = selectedDay;
}

function renderWeek() {
  const week = document.getElementById("week");
  const today = new Date().getDay();
  // Every day is drawn; on phones they sit in a row you swipe through.
  const days = WEEK_ORDER;
  let html = '<div class="week-header"><div></div>';
  for (const day of days) {
    const classNames = ["week-day-name"];
    if (day === today) classNames.push("today");
    if (day === selectedDay) classNames.push("selected");
    html += `<button class="${classNames.join(" ")}" data-day="${day}" title="Show walks for ${DAY_LONG[day]}">${DAY_SHORT[day]}</button>`;
  }
  html += '</div><div class="week-body"><div class="week-hours">';
  for (let hour = 0; hour < 24; hour++) {
    html += `<div class="week-hour-label">${formatMinutes(hour * 60).replace(":00", "")}</div>`;
  }
  html += "</div>";
  const placement = (entry) => {
    const start = toMinutes(entry.time);
    const end = Math.min(24 * 60, start + entry.lengthMinutes);
    const top = (start / 60) * HOUR_HEIGHT_PX;
    const height = Math.max(18, ((end - start) / 60) * HOUR_HEIGHT_PX);
    return { start, end, top, height };
  };
  for (const day of days) {
    html += `<div class="week-day${day === today ? " today" : ""}">`;
    // Classes and blocks share lanes, so anything that overlaps sits side by side.
    const items = [
      ...classesOn(day).map((entry) => ({ entry, isBlock: false })),
      ...blocksOn(blocks, day).map((entry) => ({ entry, isBlock: true })),
    ];
    const { lanes, laneCount } = assignLanes(items.map(({ entry }) => placement(entry)));
    const laneWidth = 100 / laneCount;
    items.forEach(({ entry, isBlock }, index) => {
      const { start, end, top, height } = placement(entry);
      const position =
        `top:${top}px;height:${height}px;` +
        `left:calc(${lanes[index] * laneWidth}% + 2px);width:calc(${laneWidth}% - 4px)`;
      const times = `<span>${formatMinutes(start)}–${formatMinutes(end)}</span>`;
      html += isBlock
        ? `<button type="button" class="week-event custom-block${entry.color === DEFAULT_BLOCK_COLOR ? " white-block" : ""}" ` +
          `data-block-id="${escapeHtml(entry.id)}" ` +
          `title="Edit ${escapeHtml(entry.name)}" style="${position};background-color:${entry.color}">` +
          `<strong>${escapeHtml(entry.name)}</strong>${times}</button>`
        : `<button type="button" class="week-event" data-index="${classes.indexOf(entry)}" ` +
          `title="Show details for ${escapeHtml(classLabel(entry))}" style="${position};background:${colorFor(entry)}">` +
          `<strong>${escapeHtml(classLabel(entry))}</strong>${times}` +
          `<span>${escapeHtml(classPlace(entry))}</span></button>`;
    });
    html += "</div>";
  }
  html += "</div>";
  week.innerHTML = html;
  week.querySelectorAll(".week-event:not(.custom-block)").forEach((button) => {
    button.addEventListener("click", () => showClassDetails(classes[Number(button.dataset.index)]));
  });
  week.querySelectorAll(".custom-block").forEach((button) => {
    button.addEventListener("click", () => editBlock(button.dataset.blockId));
  });
  week.querySelectorAll(".week-day-name").forEach((button) => {
    button.addEventListener("click", () => {
      selectDay(Number(button.dataset.day));
      showView("map");
    });
  });
  if (weekScrolledToDay !== selectedDay) scrollWeekToSelectedDay();
}

function showClassDetails(entry) {
  const dialog = document.getElementById("class-details");
  const start = toMinutes(entry.time);
  document.getElementById("class-details-title").textContent = classLabel(entry);
  document.getElementById("class-details-body").innerHTML =
    `<dt>Where</dt><dd>${escapeHtml(classPlace(entry))}</dd>` +
    `<dt>Meets on</dt><dd>${describeDays(entry.days)}</dd>` +
    `<dt>Time</dt><dd>${formatMinutes(start)}–${formatMinutes(start + entry.lengthMinutes)} ` +
    `(${entry.lengthMinutes} min)</dd>`;
  dialog.showModal();
}

function selectDay(day) {
  selectedDay = day;
  renderDayTabs();
  renderWeek();
  renderRoutes();
  renderSpots();
  renderTrip();
}

// The hour the study-spot time picker is set to, on the spots' 0–30 hour scale.
function selectedSpotHour() {
  const [hours, minutes] = document.getElementById("spot-time").value.split(":").map(Number);
  return spotHour(hours, minutes);
}

function setSpotTimeToNow() {
  const now = new Date();
  const pad = (number) => String(number).padStart(2, "0");
  document.getElementById("spot-time").value = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

// One collapsible editor in a spot's popup ("Edit hours", "How full is it?" or "Details").
// Every editor shares this shape, so one set of page-wide listeners handles them all.
function spotEditor(kind, spotId, title, fieldsHtml, canReset, isOpen, submitLabel = "Save", extraButtonsHtml = "") {
  return (
    `<details class="spot-edit"${isOpen ? " open" : ""}><summary>${title}</summary>` +
    `<form class="spot-editor" data-kind="${kind}" data-spot-id="${escapeHtml(spotId)}" novalidate>` +
    fieldsHtml +
    `<p class="editor-message" role="status"></p>` +
    `<div class="editor-actions"><button type="submit">${submitLabel}</button>` +
    (canReset ? `<button type="button" class="secondary" data-reset>Reset</button>` : "") +
    extraButtonsHtml +
    `</div></form></details>`
  );
}

// Hours may be missing for spots the user added. A note explains anything
// unusual, such as a weekly schedule being replaced by one set of hours.
function hoursEditor(spotId, hours, canReset, note) {
  const fields =
    `<div class="hours-row">` +
    `<label>Opens <input type="time" name="open" value="${hours ? timeValueOf(hours.open) : ""}" /></label>` +
    `<label>Closes <input type="time" name="close" value="${hours ? timeValueOf(hours.close) : ""}" /></label>` +
    `</div>` +
    (note ? `<p class="editor-note">${note}</p>` : "");
  return spotEditor("hours", spotId, "Edit hours", fields, canReset);
}

// "70% full · Filling up" with its color, shown next to the slider as it moves.
function percentPreview(percent) {
  const level = CROWD_LEVELS[crowdLevelFor(percent / 100)];
  return `<span class="swatch" style="background:${level.color}"></span>${percent}% full · ${level.label}`;
}

// "How full is it?": one slider with two ways to save it. "Report for now"
// records what you see right now and teaches the Predicted view; "Set as
// usual" makes the spot show that percent at every hour (Reset undoes it).
function howFullEditor(spotId, percent, canReset, isOpen) {
  const count = spotReports.filter((report) => report.spotId === spotId).length;
  const reports = count === 0 ? "no reports yet" : `${count} report${count === 1 ? "" : "s"} so far`;
  const fields =
    `<label>How full is it? <input type="range" name="percent" min="0" max="100" step="5" value="${percent}" /></label>` +
    `<p class="percent-preview">${percentPreview(percent)}</p>` +
    `<p class="editor-note">Report for now saves what you see at this time and teaches Predicted (${reports}). ` +
    `Set as usual makes this spot always show that percent.</p>`;
  // Only your own reports can be undone, newest first; imported ones stay.
  const last = lastReportByYou(spotReports, spotId);
  const buttons =
    `<button type="submit" class="secondary" data-action="usual">Set as usual</button>` +
    (last
      ? `<button type="button" class="secondary" data-undo-report>Undo last report (${last.percent}%, ${reportTime(last)})</button>`
      : "");
  return spotEditor("fullness", spotId, "How full is it?", fields, canReset, isOpen, "Report for now", buttons);
}

// "Details": a spot's bathrooms, seats and outlets, with boxes to fill them in
// or correct them. Blank boxes mean "not known"; for built-in spots the seat
// count the app already has shows as a hint in its box.
function detailsEditor(spotId, details, known) {
  const boxes = SPOT_DETAIL_FIELDS.map((field) => {
    const { label, min, max } = SPOT_DETAIL_LIMITS[field];
    const hint = field === "seats" && known.seats ? ` placeholder="${known.seats}"` : "";
    return (
      `<label>${label} <input type="number" name="${field}" min="${min}" max="${max}" step="1" inputmode="numeric"` +
      ` value="${details[field] ?? ""}"${hint} /></label>`
    );
  }).join("");
  const fields =
    infoListHtml(describeSpotDetails(details, known)) +
    `<div class="details-row">${boxes}</div>` +
    `<p class="editor-note">Leave a box blank if you don't know.</p>`;
  return spotEditor("details", spotId, "Details", fields, Object.keys(details).length > 0, false);
}

// "Mon 2:05 PM", when a report was made.
function reportTime(report) {
  return `${DAY_SHORT[report.day]} ${formatMinutes(report.minute)}`;
}

// The editors at the bottom of every spot's popup. The confirmation line sits
// above them so it stays visible after an editor closes. openFullness starts
// "How full is it?" open, for a spot that was just added. Study spots also get
// "Details" (known is what the app knows without the user, see spot-details.js).
// includeFullness is false for dining halls, which only have hours.
function popupEditors(
  spotId,
  { hours, canResetHours, hoursNote, percent, canResetPercent, openFullness = false, includeFullness = true, known = {} },
) {
  return (
    `<p class="spot-saved" role="status"></p>` +
    hoursEditor(spotId, hours, canResetHours, hoursNote) +
    (includeFullness
      ? howFullEditor(spotId, percent, canResetPercent, openFullness) + detailsEditor(spotId, editedDetails[spotId] ?? {}, known)
      : "")
  );
}

const DINING_STATUS_LABELS = { open: "Open now", closed: "Closed now", unset: "Hours not set", break: "Closed" };

// A fork (left) and knife (right), drawn on a 24×24 grid. It takes its color
// from the surrounding text color, so CSS can color it by the hall's status.
const DINING_ICON_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
  '<path d="M5 2h1.4v6h1.1V2h1.4v6H10V2h1.4v6.5c0 1.6-1 2.8-2.4 3.2V22H7.4V11.7C6 11.3 5 10.1 5 8.5Z"/>' +
  '<path d="M17.8 2C15.9 2.6 14.5 5 14.5 8v5.5h1.8V22h1.6V2Z"/>' +
  "</svg>";

function diningPopup(hall, status, closure) {
  const hours = editedHours[hall.id];
  let statusLine = `<span class="dining-status dining-status-${status}">${DINING_STATUS_LABELS[status]}</span>`;
  if (closure) {
    // During a closure the usual hours (if set) are shown as what to expect afterward.
    statusLine +=
      ` through ${formatShortDate(closure.until)}` +
      (hours ? ` · Usually ${hoursText(hours).toLowerCase()}` : "") +
      `<br><small>${escapeHtml(closure.source)}</small>`;
  } else {
    statusLine += hours ? ` · ${hoursText(hours)}` : " · Set them with Edit hours below";
  }
  return (
    `<strong>${escapeHtml(hall.name)}</strong><br>` +
    statusLine +
    `<br><small>${escapeHtml(hall.meals)} · ${escapeHtml(hall.address)}</small>` +
    popupEditors(hall.id, {
      hours,
      canResetHours: Boolean(hours),
      hoursNote: "One opening and closing time per day; gaps between meals aren't shown yet.",
      includeFullness: false,
    })
  );
}

// Dining halls are their own map layer with a fork-and-knife marker: green when
// open at the chosen time, gray when closed (including dated closures such as a
// break), blue until their hours are set.
function renderDiningHalls() {
  diningLayer.clearLayers();
  for (const hall of DINING_HALLS) spotMarkers.delete(hall.id);
  const hour = selectedSpotHour();
  const date = dateInWeekOf(new Date(), selectedDay);
  for (const hall of DINING_HALLS) {
    const closure = closureOn(hall, date);
    const status = diningHallStatus(editedHours[hall.id], hour, closure);
    const icon = L.divIcon({
      className: `dining-marker dining-marker-${status}`,
      html: DINING_ICON_SVG,
      iconSize: [30, 30],
    });
    const marker = L.marker([hall.lat, hall.lng], { icon, title: hall.name })
      .bindPopup(diningPopup(hall, status, closure))
      .bindTooltip(`${escapeHtml(hall.name)}: ${DINING_STATUS_LABELS[status]}`)
      .addTo(diningLayer);
    spotMarkers.set(hall.id, marker);
  }
}

function hoursText(hours) {
  return hours ? `Open ${formatSpotHour(hours.open)}–${formatSpotHour(hours.close)}` : "Hours not set";
}

// A list of [label, text] pairs as "label … value" rows. Used by a popup's
// Details section and by the Info dropdowns in the spot lists.
function infoListHtml(rows) {
  const items = rows.map(([label, text]) => `<li><span>${label}</span><strong>${escapeHtml(text)}</strong></li>`).join("");
  return `<ul class="spot-details">${items}</ul>`;
}

// What kind of spot it is: "Library · Quiet · Outlets · Food here". Used by
// the popup and the Info dropdown.
function spotFeatures(spot) {
  const features = [SPOT_TYPE_LABELS[spot.type], spot.quiet ? "Quiet" : "Lively", spot.outlets ? "Outlets" : "No outlets"];
  if (spot.food) features.push("Food here");
  return features.join(" · ");
}

// Everything the app knows about a built-in spot at the chosen day and time,
// as [label, text] pairs for its Info dropdown.
function spotInfoRows(spot, status) {
  const hours = spotHoursOn(spot, selectedDay);
  const level = CROWD_LEVELS[status.level].label;
  const howFull =
    status.level === "closed"
      ? `${level} · opens ${formatSpotHour(hours.open)}`
      : `${level} · ${status.percentFull}% full · ${status.freeSeats} of ${spot.seats} seats free`;
  const rows = [["How full", howFull]];
  if (status.reportCount !== null) rows.push(["Prediction", describePrediction(status.reportCount, selectedDay)]);
  rows.push(
    [`${DAY_LONG[selectedDay]} hours`, hoursText(hours)],
    ["Kind", spotFeatures(spot)],
    ...describeSpotDetails(editedDetails[spot.id] ?? {}, { seats: spot.defaultSeats, hasOutlets: spot.defaultOutlets }),
    ["Rating", describeRating(ratingSummary(spotRatings, spot.id), yourRating(spotRatings, spot.id))],
    ["About", spot.note],
  );
  return rows;
}

// The same for a spot you added, which only knows what you told it.
function addedSpotInfoRows(spot, view) {
  const kinds = [spot.study ? "Study spot" : null, spot.food ? "A place to get food" : null].filter(Boolean);
  const rows = [
    ["How full", addedSpotFullness(view)],
    ["Kind", kinds.join(" · ")],
    ["Rating", describeRating(ratingSummary(spotRatings, spot.id), yourRating(spotRatings, spot.id))],
  ];
  if (view.reportCount !== null) rows.push(["Prediction", describePrediction(view.reportCount, selectedDay)]);
  rows.push(["Hours", hoursText(editedHours[spot.id])], ...describeSpotDetails(editedDetails[spot.id] ?? {}));
  return rows;
}

// Spot ids whose Info dropdown is open, so they stay open when the lists are
// redrawn (for example when the time changes).
const openSpotInfo = new Set();

// An "Info" dropdown under a spot in a list.
function spotInfoDropdown(spotId, rows) {
  const info = document.createElement("details");
  info.className = "spot-info";
  info.open = openSpotInfo.has(spotId);
  info.innerHTML = `<summary>Info</summary>${infoListHtml(rows)}`;
  info.addEventListener("toggle", () => {
    if (info.open) openSpotInfo.add(spotId);
    else openSpotInfo.delete(spotId);
  });
  return info;
}

function spotPopup(spot, status) {
  const level = CROWD_LEVELS[status.level];
  const hours = spotHoursOn(spot, selectedDay);
  const setByYou = Number.isFinite(spot.fixedPercentFull) && status.reportCount === null ? " (set by you)" : "";
  const seats =
    status.level === "closed"
      ? `Opens ${formatSpotHour(hours.open)}`
      : `${status.freeSeats} of ${spot.seats} seats free · ${status.percentFull}% full${setByYou}`;
  const followsWeek = spot.weeklyHours && !spot.hasEditedHours;
  const hoursNote = editedHours[spot.id] ? " (edited)" : followsWeek ? ` on ${DAY_LONG[selectedDay]}s (varies by day)` : "";
  // While closed there is no current percent, so the slider starts in the middle.
  const percent = spot.fixedPercentFull ?? status.percentFull ?? 50;
  return (
    `<strong>${escapeHtml(spot.name)}</strong><br>` +
    `<span style="color:${level.color};font-weight:600">${level.label}</span> · ${seats}<br>` +
    predictionNote(status) +
    `<small>${spotFeatures(spot)} · ${hoursText(hours)}${hoursNote}</small>` +
    `<p class="spot-note">${escapeHtml(spot.note)}</p>` +
    ratingHtml(spot.id) +
    popupEditors(spot.id, {
      hours,
      canResetHours: Boolean(editedHours[spot.id]),
      hoursNote: followsWeek ? "Saving sets these hours for every day of the week. Reset brings back the weekly schedule." : "",
      percent,
      canResetPercent: Number.isFinite(spot.fixedPercentFull),
      known: { seats: spot.defaultSeats, hasOutlets: spot.defaultOutlets },
    })
  );
}

// "Predicted from 3 reports…" under a spot's status while Predicted is on.
function predictionNote(view) {
  if (view.reportCount === null) return "";
  return `<small class="prediction-note">${describePrediction(view.reportCount, selectedDay)}</small><br>`;
}

// What a built-in spot shows: its usual status (sample model, or the percent
// set with "Set as usual"), or with Predicted on, that blended with reports.
// reportCount is null when not predicting. Closed spots stay closed.
function spotView(spot, day, hour) {
  const status = spotStatus(spot, day, hour);
  if (!showPredicted || status.level === "closed") return { ...status, reportCount: null };
  const { percent, reportCount } = predictPercent(spotReports, spot.id, day, hour, status.percentFull);
  return {
    level: crowdLevelFor(percent / 100),
    freeSeats: Math.round(spot.seats * (1 - percent / 100)),
    percentFull: percent,
    reportCount,
  };
}

// A spot the user added is colored by how full they said it is (or, with
// Predicted on, what reports predict) while it is open, and gray outside the
// hours they set (if they set any). Returns { levelName, percent, reportCount }.
function addedSpotView(spot, hour) {
  const hours = editedHours[spot.id];
  if (hours && !isSpotOpen(hours, hour)) return { levelName: "closed", percent: null, reportCount: null };
  const { percent, reportCount } = showPredicted
    ? predictPercent(spotReports, spot.id, selectedDay, hour, spot.percentFull)
    : { percent: spot.percentFull, reportCount: null };
  return { levelName: crowdLevelFor(percent / 100), percent, reportCount };
}

// "Filling up · 70% full", or just "Closed" outside its hours.
function addedSpotFullness(view) {
  const label = CROWD_LEVELS[view.levelName].label;
  return view.levelName === "closed" ? label : `${label} · ${view.percent}% full`;
}

function addedSpotPopup(spot, view, openFullness = false) {
  const level = CROWD_LEVELS[view.levelName];
  const hours = editedHours[spot.id];
  return (
    `<strong>${escapeHtml(spot.name)}</strong><br>` +
    `<span style="color:${level.color};font-weight:600">${addedSpotFullness(view)}</span> (added by you)<br>` +
    predictionNote(view) +
    `<small>${hoursText(hours)}</small>` +
    ratingHtml(spot.id) +
    // An added spot always has its own percent, so there is nothing to reset it to.
    popupEditors(spot.id, {
      hours,
      canResetHours: Boolean(hours),
      percent: spot.percentFull,
      canResetPercent: false,
      openFullness,
    })
  );
}

// A copy of an object without one key, used to forget a spot's edits on Reset.
function withoutKey(object, key) {
  const { [key]: _removed, ...rest } = object;
  return rest;
}

// Saves or clears a spot's hours, then redraws and reopens its popup.
function updateSpotHours(spotId, hours, message) {
  editedHours = hours ? { ...editedHours, [spotId]: hours } : withoutKey(editedHours, spotId);
  saveSpotHours();
  applySpotHours(editedHours);
  afterSpotEdit(spotId, message);
}

// Saves how full a spot is (null resets a built-in spot to the sample model),
// then redraws and reopens its popup.
function updateSpotFullness(spotId, percent, message) {
  const added = addedSpots.find((spot) => spot.id === spotId);
  if (added) {
    added.percentFull = percent;
    saveAddedSpots();
  } else {
    editedFullness = percent === null ? withoutKey(editedFullness, spotId) : { ...editedFullness, [spotId]: percent };
    saveSpotFullness();
    applySpotFullness(editedFullness);
  }
  afterSpotEdit(spotId, message);
}

// Saves or clears (null) a spot's details, then redraws and reopens its popup.
// ---- Star ratings (see spot-ratings.js) ----

// What Share my spots and its QR code send: your spot data and only your own
// ratings, with this device's anonymous id (made the first time you share).
function mySpotShare() {
  if (!sharerId) {
    sharerId = newSharerId();
    saveToStorage(SHARER_ID_STORAGE_KEY, sharerId);
  }
  const yourRatings = spotRatings.filter((rating) => rating.from === "you");
  return { addedSpots, editedHours, editedFullness, spotReports, spotDetails: editedDetails, spotRatings: yourRatings, sharerId };
}

// The rating part of a spot's popup: the summary, five stars to set yours (tap
// your current rating again to clear it), and Remove last received rating.
function ratingHtml(spotId) {
  const mine = yourRating(spotRatings, spotId);
  const last = lastReceivedRating(spotRatings, spotId);
  const stars = [1, 2, 3, 4, 5]
    .map(
      (count) =>
        `<button type="button" class="star${mine && count <= mine ? " on" : ""}" data-rate="${count}" ` +
        `aria-label="Rate ${count} star${count === 1 ? "" : "s"}" aria-pressed="${mine === count}">★</button>`,
    )
    .join("");
  const remove = last
    ? `<button type="button" class="secondary" data-remove-received>Remove last received rating (${starsText(last.stars)})</button>`
    : "";
  return (
    `<div class="spot-rating" data-spot-id="${escapeHtml(spotId)}">` +
    `<small>${escapeHtml(describeRating(ratingSummary(spotRatings, spotId), mine))}</small>` +
    `<div class="star-row" role="group" aria-label="Your rating">${stars}</div>${remove}</div>`
  );
}

function saveRatings(spotId, message) {
  saveToStorage(SPOT_RATINGS_STORAGE_KEY, spotRatings);
  afterSpotEdit(spotId, message);
}

function setUpRatings() {
  document.addEventListener("click", (event) => {
    const box = event.target.closest(".spot-rating");
    if (!box) return;
    const spotId = box.dataset.spotId;
    const star = event.target.closest("[data-rate]");
    if (star) {
      const stars = Number(star.dataset.rate);
      const clearing = yourRating(spotRatings, spotId) === stars;
      spotRatings = rateSpot(spotRatings, spotId, clearing ? null : stars);
      saveRatings(spotId, clearing ? "Your rating was cleared." : `You rated it ${starsText(stars)}.`);
    } else if (event.target.closest("[data-remove-received]")) {
      const last = lastReceivedRating(spotRatings, spotId);
      if (!last) return;
      spotRatings = withoutRating(spotRatings, last);
      saveRatings(spotId, "Removed the last rating you received for this spot.");
    }
  });
  const sort = document.getElementById("spot-sort");
  sort.value = spotSort;
  sort.addEventListener("change", () => {
    spotSort = sort.value === "rating" ? "rating" : "room";
    saveToStorage(SPOT_SORT_STORAGE_KEY, spotSort);
    renderSpots();
  });
}

function updateSpotDetails(spotId, details, message) {
  editedDetails = details && Object.keys(details).length > 0 ? { ...editedDetails, [spotId]: details } : withoutKey(editedDetails, spotId);
  saveToStorage(SPOT_DETAILS_STORAGE_KEY, editedDetails);
  applySpotDetails(editedDetails);
  afterSpotEdit(spotId, message);
}

// Saves a report of how full a spot is right now, then redraws and reopens its popup.
function addSpotReport(spotId, percent) {
  const report = makeReport(spotId, percent);
  spotReports = [...spotReports, report].slice(-MAX_SAVED_REPORTS);
  saveToStorage(SPOT_REPORTS_STORAGE_KEY, spotReports);
  const predictedHint = showPredicted ? "" : " Turn on Predicted above the map to see what your reports predict.";
  afterSpotEdit(spotId, `Reported ${percent}% full for ${reportTime(report)}.${predictedHint}`);
}

// Removes your newest report for a spot (say, one made by mistake), then redraws and reopens its popup.
function undoLastReport(spotId) {
  const last = lastReportByYou(spotReports, spotId);
  if (!last) return;
  spotReports = withoutReport(spotReports, last.id);
  saveToStorage(SPOT_REPORTS_STORAGE_KEY, spotReports);
  afterSpotEdit(spotId, `Undid your report of ${last.percent}% full from ${reportTime(last)}.`);
}

// How many reports the Predicted view is using, for the line above the spot list.
function predictedSummary() {
  if (spotReports.length === 0) {
    return "Predicted is on, but there are no reports yet: open a spot and use Report for now under How full is it?";
  }
  return `Predicted from ${spotReports.length} report${spotReports.length === 1 ? "" : "s"} in all.`;
}

// Redraws everything that depends on a spot, and reopens its popup with the
// editors closed and a message saying the change worked.
function afterSpotEdit(spotId, message) {
  renderSpots();

  const marker = spotMarkers.get(spotId);
  let popup;
  if (marker) {
    marker.openPopup();
    popup = marker.getPopup();
  } else {
    // Filters can hide the dot, for example "Open only" once the spot is closed.
    const spot = STUDY_SPOTS.find((other) => other.id === spotId);
    if (!spot) return;
    popup = L.popup()
      .setLatLng([spot.lat, spot.lng])
      .setContent(spotPopup(spot, spotView(spot, selectedDay, selectedSpotHour())))
      .openOn(map);
  }
  // The popup was redrawn with the editors closed; show what changed above them.
  popup.getElement().querySelector(".spot-saved").textContent = message;
}

// Leaflet redraws a popup's contents whenever it reopens, sometimes without any
// event, so the popup editors are handled by listeners on the whole page instead
// of on each form. That way a redrawn form always works.
function setUpSpotEditing() {
  document.addEventListener("submit", (event) => {
    const form = event.target.closest(".spot-editor");
    if (!form) return;
    event.preventDefault();
    const spotId = form.dataset.spotId;
    if (form.dataset.kind === "fullness") {
      const percent = Number(form.elements.percent.value);
      // Enter in the form counts as Report for now, the first button.
      if (event.submitter?.dataset.action === "usual") updateSpotFullness(spotId, percent, `Set as usual: ${percent}% full.`);
      else addSpotReport(spotId, percent);
      return;
    }
    if (form.dataset.kind === "details") {
      const { details, error } = detailsFromInputs(
        Object.fromEntries(SPOT_DETAIL_FIELDS.map((field) => [field, form.elements[field].value])),
      );
      if (error) {
        const message = form.querySelector(".editor-message");
        message.textContent = error;
        message.classList.add("form-error");
        return;
      }
      updateSpotDetails(spotId, details, "Details saved.");
      return;
    }
    const hours = hoursFromTimes(form.elements.open.value, form.elements.close.value);
    if (hours.error) {
      const message = form.querySelector(".editor-message");
      message.textContent = hours.error;
      message.classList.add("form-error");
      return;
    }
    updateSpotHours(spotId, hours, `Saved: ${hoursText(hours)}.`);
  });
  document.addEventListener("click", (event) => {
    const form = event.target.closest(".spot-editor");
    if (!form) return;
    if (event.target.closest("[data-undo-report]")) {
      undoLastReport(form.dataset.spotId);
    } else if (event.target.closest("[data-reset]")) {
      if (form.dataset.kind === "fullness") updateSpotFullness(form.dataset.spotId, null, "How full reset to the usual pattern.");
      else if (form.dataset.kind === "details") updateSpotDetails(form.dataset.spotId, null, "Details reset.");
      else updateSpotHours(form.dataset.spotId, null, "Hours reset.");
    } else if (event.target.matches('input[type="time"]')) {
      showTimePicker(event.target);
    }
  });
  // Moving the slider updates the color preview next to it.
  document.addEventListener("input", (event) => {
    if (!event.target.matches('.spot-editor input[name="percent"]')) return;
    event.target.closest(".spot-editor").querySelector(".percent-preview").innerHTML = percentPreview(
      Number(event.target.value),
    );
  });
}

function spotMatchesFilters(spot, status) {
  if (spotFilters.openOnly && status.level === "closed") return false;
  if (spotFilters.quiet && !spot.quiet) return false;
  if (spotFilters.outlets && !spot.outlets) return false;
  // Food: places where you can get food.
  if (spotFilters.food && !spot.food) return false;
  return true;
}

// Switches to the map and, on narrow screens where the map sits above the
// side panel, scrolls up to it so the user sees what changed.
function revealMap() {
  showView("map");
  const mapTop = document.getElementById("map").getBoundingClientRect().top;
  if (mapTop < 0 || mapTop > window.innerHeight / 2) {
    document.querySelector(".views").scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function showSpotOnMap(spotId) {
  revealMap();
  const marker = spotMarkers.get(spotId);
  if (!marker) return;
  map.setView(marker.getLatLng(), Math.max(map.getZoom(), 17));
  marker.openPopup();
}

// A study spot's dot on the map: a circle in its crowd level's color with the
// level's symbol inside, sized by radius. Spots you added get a dashed outline.
// They sit under the class pins (zIndexOffset).
function spotMarkerOptions(levelName, radius, isAdded) {
  const level = CROWD_LEVELS[levelName];
  const size = Math.round(radius * 2);
  const icon = L.divIcon({
    className: `spot-icon${isAdded ? " added" : ""}`,
    html: `<span style="background:${level.color};font-size:${Math.round(size * 0.6)}px" aria-hidden="true">${level.symbol}</span>`,
    iconSize: [size, size],
  });
  return { icon, zIndexOffset: -1000, keyboard: false };
}

function renderSpots() {
  const hour = selectedSpotHour();
  spotLayer.clearLayers();
  spotMarkers.clear();

  const statuses = STUDY_SPOTS.map((spot) => ({ spot, status: spotView(spot, selectedDay, hour) }));
  for (const { spot, status } of statuses) {
    if (!spotMatchesFilters(spot, status)) continue;
    // Bigger spots get slightly bigger dots, so the huge libraries stand out.
    const radius = 7 + Math.min(6, Math.sqrt(spot.seats) / 5);
    const marker = L.marker([spot.lat, spot.lng], spotMarkerOptions(status.level, radius, false))
      .bindPopup(spotPopup(spot, status))
      .bindTooltip(`${escapeHtml(spot.name)}: ${CROWD_LEVELS[status.level].label}`)
      .addTo(spotLayer);
    spotMarkers.set(spot.id, marker);
  }
  renderAddedSpots();
  renderDiningHalls();

  const shown = statuses
    .filter(({ spot, status }) => spotMatchesFilters(spot, status))
    .sort((a, b) =>
      spotSort === "rating"
        ? compareByRating(ratingSummary(spotRatings, a.spot.id), ratingSummary(spotRatings, b.spot.id)) || b.status.freeSeats - a.status.freeSeats
        : b.status.freeSeats - a.status.freeSeats,
    );
  const openCount = statuses.filter(({ status }) => status.level === "open").length;
  document.getElementById("spot-summary").textContent =
    `${DAY_LONG[selectedDay]} at ${formatSpotHour(hour)}: ${openCount} of ${STUDY_SPOTS.length} spots have plenty of room. ` +
    "Seat counts are sample data." +
    (showPredicted ? ` ${predictedSummary()}` : "");

  const list = document.getElementById("spot-list");
  list.innerHTML = "";
  if (shown.length === 0) {
    list.innerHTML = '<li class="empty">No spots match these filters at this time. Try turning a filter off.</li>';
    return;
  }
  for (const { spot, status } of shown) {
    const level = CROWD_LEVELS[status.level];
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "spot-item";
    button.style.borderLeftColor = level.color;
    button.innerHTML =
      `<strong>${escapeHtml(spot.name)}</strong>` +
      `<span>${level.label}${status.level === "closed" ? "" : ` · ${status.freeSeats} seats free`}</span>` +
      `<span>${SPOT_TYPE_LABELS[spot.type]}${spot.quiet ? " · Quiet" : ""}${spot.outlets ? " · Outlets" : ""}</span>`;
    button.addEventListener("click", () => showSpotOnMap(spot.id));
    item.append(button, spotInfoDropdown(spot.id, spotInfoRows(spot, status)));
    list.appendChild(item);
  }
}

// Spots the user added are colored by how full they said it is (gray outside any
// hours they set). They ignore Open only, Quiet and Outlets, since the app knows
// nothing about those; Food hides the ones not marked as a place to get food.
function renderAddedSpots() {
  const hour = selectedSpotHour();
  for (const spot of addedSpots) {
    // The Food filter is the one filter added spots have an answer for. Their
    // list below stays complete, so they can still be found and removed.
    if (spotFilters.food && !spot.food) continue;
    const view = addedSpotView(spot, hour);
    const marker = L.marker([spot.lat, spot.lng], spotMarkerOptions(view.levelName, 9, true))
      .bindPopup(addedSpotPopup(spot, view))
      .bindTooltip(`${escapeHtml(spot.name)}: ${addedSpotFullness(view)} (added by you)`)
      .addTo(spotLayer);
    spotMarkers.set(spot.id, marker);
  }

  const list = document.getElementById("added-spot-list");
  list.innerHTML = "";
  if (addedSpots.length === 0) {
    list.innerHTML = '<li class="empty">None yet. Use "+ Add a spot" on the map.</li>';
    return;
  }
  for (const spot of addedSpots) {
    const view = addedSpotView(spot, hour);
    const item = document.createElement("li");
    item.className = "added-spot";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "spot-item";
    button.style.borderLeftColor = CROWD_LEVELS[view.levelName].color;
    button.innerHTML = `<strong>${escapeHtml(spot.name)}</strong><span>${addedSpotFullness(view)}</span>`;
    button.addEventListener("click", () => showSpotOnMap(spot.id));
    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove";
    removeButton.textContent = "Remove";
    removeButton.setAttribute("aria-label", `Remove ${spot.name}`);
    removeButton.addEventListener("click", () => {
      addedSpots = addedSpots.filter((other) => other !== spot);
      saveAddedSpots();
      if (editedHours[spot.id]) {
        editedHours = withoutKey(editedHours, spot.id);
        saveSpotHours();
      }
      if (editedDetails[spot.id]) {
        editedDetails = withoutKey(editedDetails, spot.id);
        saveToStorage(SPOT_DETAILS_STORAGE_KEY, editedDetails);
      }
      renderSpots();
    });
    item.append(button, removeButton, spotInfoDropdown(spot.id, addedSpotInfoRows(spot, view)));
    list.appendChild(item);
  }
}

// The add-spot form floats in the map's top-right corner. It has three states:
// closed (just the "+ Add a spot" button), open (the form), and placing
// (a one-line banner, so the rest of the map is free to click).
function setUpAddSpotForm() {
  const control = document.getElementById("add-spot-control");
  const toggle = document.getElementById("add-spot-toggle");
  const form = document.getElementById("add-spot-form");
  const banner = document.getElementById("placing-banner");
  const message = document.getElementById("spot-form-message");
  const mapElement = document.getElementById("map");

  // Without these, clicking or scrolling on the panel would also reach the map
  // underneath: it would pan or zoom the map, or drop the spot under the panel.
  L.DomEvent.disableClickPropagation(control);
  L.DomEvent.disableScrollPropagation(control);
  const AddSpotControl = L.Control.extend({ onAdd: () => control });
  new AddSpotControl({ position: "topright" }).addTo(map);

  function showState(state) {
    toggle.hidden = state !== "closed";
    toggle.setAttribute("aria-expanded", String(state === "open"));
    form.hidden = state !== "open";
    banner.hidden = state !== "placing";
    mapElement.classList.toggle("placing-spot", state === "placing");
  }

  function showMessage(text, isError) {
    message.textContent = text;
    message.className = isError ? "form-error" : "status";
  }

  function cancelPlacing() {
    pendingSpot = null;
    showState("open");
  }

  toggle.addEventListener("click", () => {
    showMessage("", false);
    showState("open");
    document.getElementById("new-spot-name").focus();
  });
  document.getElementById("add-spot-close").addEventListener("click", () => showState("closed"));
  document.getElementById("cancel-placing").addEventListener("click", cancelPlacing);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && pendingSpot) cancelPlacing();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = document.getElementById("new-spot-name").value.trim().slice(0, ADDED_SPOT_NAME_MAX);
    const problem = addedSpotError(name, DEFAULT_ADDED_PERCENT);
    if (problem) {
      showMessage(problem, true);
      return;
    }
    const study = document.getElementById("new-spot-study").checked;
    const food = document.getElementById("new-spot-food").checked;
    if (!study && !food) {
      showMessage("Pick Study spot, A place to get food, or both.", true);
      return;
    }
    pendingSpot = { name, percentFull: DEFAULT_ADDED_PERCENT, study, food };
    document.getElementById("placing-text").textContent = `Click the map where ${name} is.`;
    showState("placing");
    revealMap();
  });

  map.on("click", (event) => {
    if (!pendingSpot) return;
    const spot = {
      id: `added-${Date.now()}`,
      ...pendingSpot,
      lat: Number(event.latlng.lat.toFixed(6)),
      lng: Number(event.latlng.lng.toFixed(6)),
    };
    addedSpots.push(spot);
    saveAddedSpots();
    pendingSpot = null;
    form.reset();
    showState("closed");
    renderSpots();
    // Opening the new spot's details shows right away that it was added, with
    // "How full is it?" already open so the user can set it next. The popup is
    // built open (not opened afterward) so the map makes room for its full height.
    const marker = spotMarkers.get(spot.id);
    if (marker) {
      marker.setPopupContent(addedSpotPopup(spot, addedSpotView(spot, selectedSpotHour()), true));
      marker.openPopup();
    }
  });
}

// Opens the browser's time menu when the user clicks anywhere in a time box,
// not only on its small clock icon.
function openPickerOnClick(input) {
  input.addEventListener("click", () => showTimePicker(input));
}

function showTimePicker(input) {
  try {
    input.showPicker();
  } catch {
    // Some browsers have no picker menu; typing the time still works there.
  }
}

function renderLeaderboard() {
  // Only real data: your row appears once you've timed walks that look like
  // real walks (see walkSpeedMph in walk-timer.js).
  const speed = walkSpeedMph(walks);
  const list = document.getElementById("leaderboard-list");
  list.innerHTML = "";
  if (!speed) {
    document.getElementById("leaderboard-note").textContent =
      "No timed walks yet. Time a walk to class with Start walk (at least a minute and 100 m) and your walking speed shows up here.";
    return;
  }
  document.getElementById("leaderboard-note").textContent =
    `Your speed from the ${speed.walks} walk${speed.walks === 1 ? "" : "s"} you timed with Start walk.`;

  const people = [{ id: "you", name: "You", color: "var(--accent)", stats: { mph: speed.mph, walks: speed.walks } }];
  const ranked = rankWalkers(people);
  const best = ranked[0].score || 1;
  for (const person of ranked) {
    const item = document.createElement("li");
    if (person.id === "you") item.className = "me";
    item.innerHTML =
      `<span class="place">${person.place}</span>` +
      `<span class="who"><span class="swatch" style="background:${person.color}"></span>${escapeHtml(person.name)}</span>` +
      `<span class="value">${describeSpeed(person.stats)}</span>` +
      `<span class="bar" style="width:${Math.round((person.score / best) * 100)}%;background:${person.color}"></span>`;
    list.appendChild(item);
  }
}

function setUpSpotControls() {
  setSpotTimeToNow();
  openPickerOnClick(document.getElementById("spot-time"));
  const legend = document.getElementById("spot-legend");
  for (const level of Object.values(CROWD_LEVELS)) {
    const item = document.createElement("li");
    item.innerHTML = `<span class="swatch symbol" style="background:${level.color}" aria-hidden="true">${level.symbol}</span>${level.label}`;
    legend.appendChild(item);
  }
  const diningItem = document.createElement("li");
  diningItem.innerHTML = `<span class="dining-legend">${DINING_ICON_SVG}</span>Dining hall`;
  legend.appendChild(diningItem);
  const phoneItem = document.createElement("li");
  phoneItem.innerHTML = `<span class="phone-dot" aria-hidden="true"></span>Emergency phone`;
  legend.appendChild(phoneItem);
  // Bike mode only: what the bike path lines mean (see renderBikePaths).
  const bikeItems = [
    ["bike-line", "Bike path"],
    ["bike-line dashed", "Bike lane"],
    ["bike-line dots", "Walk your bike"],
  ];
  for (const [kind, label] of bikeItems) {
    const item = document.createElement("li");
    item.className = "bike-legend";
    item.hidden = true;
    item.innerHTML = `<span class="${kind}" aria-hidden="true"></span>${label}`;
    legend.appendChild(item);
  }
  const hint = document.createElement("li");
  hint.id = "bike-paths-hint";
  hint.className = "bike-paths-hint";
  hint.hidden = true;
  hint.textContent = "Zoom in to see bike paths";
  legend.appendChild(hint);
  document.getElementById("spot-time").addEventListener("input", (event) => {
    if (event.target.value) renderSpots();
  });
  document.getElementById("spot-now").addEventListener("click", () => {
    setSpotTimeToNow();
    renderSpots();
  });
  const predictedButton = document.getElementById("show-predicted");
  predictedButton.addEventListener("click", () => {
    showPredicted = !showPredicted;
    predictedButton.setAttribute("aria-pressed", String(showPredicted));
    renderSpots();
  });
  document.querySelectorAll(".spot-filters .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const name = chip.dataset.filter;
      spotFilters = { ...spotFilters, [name]: !spotFilters[name] };
      chip.setAttribute("aria-pressed", String(spotFilters[name]));
      renderSpots();
    });
  });
}

// Each view's tab and the parts of the page that belong to it.
// The Study/Routes tab (Switch C) only shows on phones, where it shows the side panel
// that style.css hides on every other tab. It keeps the map's parts turned on
// and lets the phone styles hide them, so if the screen becomes wide while on
// List, the map is still there beside the panel.
const VIEWS = {
  map: { tab: "map-tab", parts: ["spot-bar", "map"] },
  list: { tab: "list-tab", parts: ["spot-bar", "map"] },
  week: { tab: "week-tab", parts: ["block-form-details", "week"] },
  spots: { tab: "spots-tab", parts: ["spots-view"] },
  record: { tab: "record-tab", parts: ["record-view"] },
};

function showView(view) {
  const shownParts = VIEWS[view].parts;
  for (const [name, { tab, parts }] of Object.entries(VIEWS)) {
    document.getElementById(tab).setAttribute("aria-selected", String(name === view));
    for (const part of parts) document.getElementById(part).hidden = !shownParts.includes(part);
  }
  // style.css uses this to show the side panel only on the Study/Routes tab on phones.
  document.body.dataset.view = view;
  if (view === "map") {
    map.invalidateSize();
    if (pendingDayFrame) frameDay(pendingDayFrame);
  } else if (view === "week") {
    const week = document.getElementById("week");
    if (!week.dataset.scrolled) {
      week.scrollTop = FIRST_VISIBLE_HOUR * HOUR_HEIGHT_PX;
      week.dataset.scrolled = "true";
    }
    if (weekScrolledToDay !== selectedDay) scrollWeekToSelectedDay();
  }
}

function render() {
  renderClassList();
  renderDayTabs();
  renderWeek();
  renderRoutes();
  renderSpots();
  renderLeaderboard();
}

function setUpForm() {
  const select = document.getElementById("new-building");
  for (const building of BUILDINGS) {
    const option = document.createElement("option");
    option.value = building.id;
    option.textContent = building.name;
    select.appendChild(option);
  }

  openPickerOnClick(document.getElementById("new-time"));

  const dayBoxes = document.getElementById("new-days");
  for (const day of WEEK_ORDER) {
    const label = document.createElement("label");
    label.className = "day-checkbox";
    label.innerHTML = `<input type="checkbox" value="${day}" /> ${DAY_SHORT[day]}`;
    dayBoxes.appendChild(label);
  }

  document.getElementById("add-class-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const error = document.getElementById("form-error");
    const time = document.getElementById("new-time").value;
    const lengthMinutes = Number(document.getElementById("new-length").value);
    const days = [...dayBoxes.querySelectorAll("input:checked")].map((box) => Number(box.value));

    if (days.length === 0) {
      error.textContent = "Pick at least one day.";
      return;
    }
    if (!time) {
      error.textContent = "Enter a start time.";
      return;
    }
    if (!Number.isFinite(lengthMinutes) || lengthMinutes < 5 || lengthMinutes > 600) {
      error.textContent = "Length must be between 5 and 600 minutes.";
      return;
    }
    error.textContent = "";

    classes.push({
      course: document.getElementById("new-course").value.trim(),
      buildingId: select.value,
      room: document.getElementById("new-room").value.trim(),
      days,
      time,
      lengthMinutes,
    });
    saveClasses();
    event.target.reset();
    render();
  });
}

function saveBlocks() {
  saveToStorage(BLOCKS_STORAGE_KEY, blocks);
}

function showBlockMessage(text, isError) {
  const message = document.getElementById("block-message");
  message.textContent = text;
  message.className = isError ? "form-error" : "status";
}

// Puts the block form back to "Add" mode with empty fields.
function resetBlockForm() {
  editingBlockId = null;
  document.getElementById("block-form").reset();
  document.getElementById("block-form-title").textContent = "Add a block (gym, work, study time…)";
  document.getElementById("block-submit").textContent = "Add block";
  document.getElementById("block-remove").hidden = true;
  document.getElementById("block-cancel").hidden = true;
}

// Loads a block into the form to change or remove it, and opens the form.
function editBlock(blockId) {
  const block = blocks.find((other) => other.id === blockId);
  if (!block) return;
  editingBlockId = block.id;
  document.getElementById("block-name").value = block.name;
  document.querySelectorAll("#block-days input").forEach((box) => {
    box.checked = block.days.includes(Number(box.value));
  });
  document.getElementById("block-time").value = block.time;
  document.getElementById("block-length").value = block.lengthMinutes;
  document.getElementById("block-form-title").textContent = `Editing ${block.name}`;
  document.getElementById("block-submit").textContent = "Save changes";
  document.getElementById("block-remove").hidden = false;
  document.getElementById("block-cancel").hidden = false;
  showBlockMessage("", false);
  const details = document.getElementById("block-form-details");
  details.open = true;
  details.scrollIntoView({ behavior: "smooth", block: "nearest" });
  document.getElementById("block-name").focus();
}

function setUpBlockForm() {
  const dayBoxes = document.getElementById("block-days");
  for (const day of WEEK_ORDER) {
    const label = document.createElement("label");
    label.className = "day-checkbox";
    label.innerHTML = `<input type="checkbox" value="${day}" /> ${DAY_SHORT[day]}`;
    dayBoxes.appendChild(label);
  }
  openPickerOnClick(document.getElementById("block-time"));

  document.getElementById("block-form").addEventListener("submit", (event) => {
    event.preventDefault();
    // New blocks are white; a block being edited keeps the color it already has.
    const editing = blocks.find((other) => other.id === editingBlockId);
    const block = {
      id: editingBlockId ?? `block-${Date.now()}`,
      name: document.getElementById("block-name").value.trim().slice(0, BLOCK_NAME_MAX),
      days: [...dayBoxes.querySelectorAll("input:checked")].map((box) => Number(box.value)),
      time: document.getElementById("block-time").value,
      lengthMinutes: Number(document.getElementById("block-length").value),
      color: editing?.color ?? DEFAULT_BLOCK_COLOR,
    };
    const problem = blockError(block);
    if (problem) {
      showBlockMessage(problem, true);
      return;
    }
    const wasEditing = editingBlockId !== null;
    blocks = wasEditing ? blocks.map((other) => (other.id === block.id ? block : other)) : [...blocks, block];
    saveBlocks();
    resetBlockForm();
    showBlockMessage(wasEditing ? `Saved ${block.name}.` : `Added ${block.name} to your week.`, false);
    renderWeek();
  });

  document.getElementById("block-remove").addEventListener("click", () => {
    const removed = blocks.find((block) => block.id === editingBlockId);
    blocks = blocks.filter((block) => block.id !== editingBlockId);
    saveBlocks();
    resetBlockForm();
    showBlockMessage(removed ? `Removed ${removed.name}.` : "", false);
    renderWeek();
  });

  document.getElementById("block-cancel").addEventListener("click", () => {
    resetBlockForm();
    showBlockMessage("", false);
  });
}

// ---- Share links (see share-links.js) ----

function showShareMessage(text, isError = false) {
  const message = document.getElementById("share-message");
  message.textContent = text;
  message.className = isError ? "form-error" : "status";
}

// Sends a link: phones get their share menu (Messages, group chats…); elsewhere
// the link is copied. showMessage(text, isError) reports what happened.
async function sendLink({ hash, title, what, showMessage }) {
  const link = shareLinkFor(hash, location.origin + location.pathname);
  if (navigator.share) {
    try {
      await navigator.share({ title, text: `${title}: ${what}`, url: link });
      showMessage(`Shared ${what}.`);
      return;
    } catch (error) {
      if (error.name === "AbortError") return; // closed the share menu
    }
  }
  try {
    await navigator.clipboard.writeText(link);
    showMessage(`Link copied with ${what}. Paste it to a friend.`);
  } catch {
    showMessage(`Copy didn't work here. The link is: ${link}`, true);
  }
}

// Makes a link with your added spots and edits.
async function shareMySpots() {
  const mine = mySpotShare();
  if (!hasSomethingToShare(mine)) {
    showShareMessage("Nothing to share yet: add a spot, edit a spot's hours or how full it is, or report how full it is.", true);
    return;
  }
  await sendLink({ hash: encodeShare(mine), title: "My Class Routes study spots", what: describeShare(mine), showMessage: showShareMessage });
}

// ---- QR codes (see share-links.js) ----

const QR_SHOW_SECONDS = 60;
let qrCloseTimer = null;

// Shows a share link as a QR code. Map picking (adding a spot, a starting
// point or a trip pin) is cancelled first, so only one thing is on screen.
// onTooLong, if given, is offered as "Spots only" when the link won't fit.
function showQrCode({ hash, title, what, onTooLong = null }) {
  if (pendingSpot) document.getElementById("cancel-placing").click();
  if (pickingStartingPoint) document.getElementById("start-cancel").click();
  if (!document.getElementById("trip-pick-banner").hidden) document.getElementById("trip-pick-cancel").click();
  const link = shareLinkFor(hash, location.origin + location.pathname);
  const fits = qrFits(link);
  document.getElementById("qr-title").textContent = title;
  document.getElementById("qr-what").textContent = fits ? `Scan with a phone camera: ${what}.` : "";
  const note = document.getElementById("qr-note");
  note.hidden = fits;
  note.textContent = fits ? "" : `That's too much for one QR code to scan reliably (${what}).${onTooLong ? " Try leaving out the reports." : " Share the link instead."}`;
  const spotsOnly = document.getElementById("qr-spots-only");
  spotsOnly.hidden = fits || !onTooLong;
  spotsOnly.onclick = onTooLong;
  const code = document.getElementById("qr-code");
  if (fits && typeof qrcode === "function") {
    const qr = qrcode(0, "M"); // the smallest size that fits, medium error correction
    qr.addData(link);
    qr.make();
    code.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  } else {
    code.innerHTML = fits ? `<p class="form-error">The QR code maker didn't load. Check your connection, or share the link instead.</p>` : "";
  }
  document.getElementById("qr-card").hidden = false;
  clearTimeout(qrCloseTimer);
  qrCloseTimer = setTimeout(hideQrCode, QR_SHOW_SECONDS * 1000);
}

function hideQrCode() {
  clearTimeout(qrCloseTimer);
  document.getElementById("qr-card").hidden = true;
  document.getElementById("qr-code").innerHTML = "";
}

function showSpotsQr(share = mySpotShare()) {
  if (!hasSomethingToShare(share)) {
    showShareMessage("Nothing to share yet: add a spot, edit a spot's hours or how full it is, or report how full it is.", true);
    return;
  }
  const hasReports = share.spotReports.length > 0;
  showQrCode({
    hash: encodeShare(share),
    title: "My Class Routes study spots",
    what: describeShare(share),
    onTooLong: hasReports ? () => showSpotsQr(withoutReports(share)) : null,
  });
}

function setUpQrCodes() {
  document.getElementById("qr-spots").addEventListener("click", () => showSpotsQr());
  document.getElementById("qr-close").addEventListener("click", hideQrCode);
  document.getElementById("qr-card").addEventListener("click", (event) => {
    if (event.target.id === "qr-card") hideQrCode(); // a tap outside the box
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !document.getElementById("qr-card").hidden) hideQrCode();
  });
}

// Takes the "#share=…" off the address so a reload doesn't ask again.
function clearShareFromAddress() {
  history.replaceState(null, "", `${location.pathname}${location.search}`);
}

// Shows the banner for a share link: its text, and what its main button does.
function showLinkBanner(text, mainLabel, onMain) {
  const banner = document.getElementById("import-banner");
  document.getElementById("import-text").textContent = text;
  const mainButton = document.getElementById("import-share");
  mainButton.textContent = mainLabel;
  mainButton.onclick = () => {
    banner.hidden = true;
    clearShareFromAddress();
    onMain();
  };
  document.getElementById("dismiss-share").onclick = () => {
    banner.hidden = true;
    clearShareFromAddress();
  };
  banner.hidden = false;
}

// Handles a share link in the address. Only study spots can be shared; an old
// schedule link (schedule sharing was removed) gets a short note instead.
function handleShareLink() {
  if (location.hash.startsWith(`#${OLD_SCHEDULE_LINK_PREFIX}`)) {
    clearShareFromAddress();
    showShareMessage("Class Routes no longer shares schedules, so that schedule link can't be opened.", true);
    return;
  }
  if (location.hash.startsWith(`#${ROUTES_LINK_PREFIX}`)) {
    offerSharedRoutes();
    return;
  }
  if (location.hash.startsWith(`#${TRIPS_LINK_PREFIX}`)) {
    offerTripsRequest();
    return;
  }
  offerSharedSpots();
}

// A routes link: shows what's coming and imports only when you tap Import.
// Shared routes never replace your own.
// "walk: Siebel Center for CS → Altgeld Hall", for a trip's key.
function tripName(key) {
  const [mode, pair] = key.split(":");
  const place = (id) => findBuilding(id)?.name ?? id;
  const [fromId, toId] = pair.split(">");
  return `${mode}: ${place(fromId)} → ${place(toId)}`;
}

// A routes link: shows what's coming and imports only when you tap Import.
// Shared routes never replace your own.
function offerSharedRoutes() {
  const trips = decodeRoutesShare(location.hash);
  if (!trips) {
    clearShareFromAddress();
    showShareMessage("That routes link didn't have any routes we could read.", true);
    return;
  }
  const count = trips.reduce((sum, trip) => sum + trip.routes.length, 0);
  const text =
    `Someone shared ${count} route${count === 1 ? "" : "s"} for ${namesInList(trips.map((trip) => tripName(trip.key)))}. ` +
    "Import adds them as shared routes on those trips; your own routes aren't changed.";
  showLinkBanner(text, "Import", () => {
    let added = 0;
    for (const trip of trips) {
      const result = addSharedRoutes(sharedRoutes, trip.key, trip.routes);
      sharedRoutes = result.sharedRoutes;
      added += result.added;
    }
    saveToStorage(SHARED_ROUTES_STORAGE_KEY, sharedRoutes);
    renderRoutes();
    showShareMessage(added ? `Imported ${added} shared route${added === 1 ? "" : "s"}; see the trips' Saved routes.` : "Nothing new: you already have these routes.");
  });
}

// A friend asked for routes: offer a QR code with your Best route for the
// first trips you both have (up to 3). Nothing is sent unless you choose to.
function offerTripsRequest() {
  const asked = decodeTripList(location.hash);
  if (!asked) {
    clearShareFromAddress();
    showShareMessage("That request didn't have any trips we could read.", true);
    return;
  }
  const common = commonTrips(savedRoutes, asked).slice(0, MAX_ROUTES_PER_SHARE);
  if (common.length === 0) {
    clearShareFromAddress();
    showShareMessage(`A friend asked about ${asked.length} trip${asked.length === 1 ? "" : "s"}, but you don't have saved routes for any of them.`);
    return;
  }
  const text = `A friend asked for routes. You have a Best route for ${namesInList(common.map(tripName))}. Show a QR code with ${common.length === 1 ? "it" : "them"}?`;
  showLinkBanner(text, "Show QR code", () =>
    showQrCode({
      hash: encodeRoutesForTrips(common.map((key) => ({ key, routes: [savedRoutes[key].best] }))),
      title: "Routes for your friend",
      what: `${common.length} route${common.length === 1 ? "" : "s"}`,
    }),
  );
}

// Asks a friend for routes: a QR code listing today's trips (no paths, no
// trips to or from your starting point).
function askForRoutes() {
  const keys = recordLegs.map((leg) => legRouteKey(leg.from, leg.to, leg.mode)).filter(isShareableTrip);
  if (keys.length === 0) {
    document.getElementById("route-status").textContent = "No trips between classes today to ask about.";
    return;
  }
  showQrCode({ hash: encodeTripList(keys), title: "Ask a friend for routes", what: `${new Set(keys).size} of today's trips (names only)` });
}

// If the page was opened from a share link, offers to import it.
function offerSharedSpots() {
  const shared = decodeShare(location.hash);
  if (location.hash.startsWith(`#${SHARE_LINK_PREFIX}`) && !shared) {
    clearShareFromAddress();
    showShareMessage("That share link didn't have any spots we could read.", true);
    return;
  }
  if (!shared) return;
  const newSpotCount = newSharedSpots(addedSpots, shared.addedSpots, metersBetween).length;
  const text = `Someone shared ${describeShare(shared, newSpotCount)} with you. Import adds the spots that aren't on your map yet and their reports; shared hours and "how full" replace yours for those spots.`;
  showLinkBanner(text, "Import", () => {
    const mine = { addedSpots, editedHours, editedFullness, spotReports, spotDetails: editedDetails, spotRatings, sharerId };
    const { merged, summary } = mergeShared(mine, shared, metersBetween);
    ({ addedSpots, editedHours, editedFullness, spotReports, spotRatings } = merged);
    saveToStorage(SPOT_RATINGS_STORAGE_KEY, spotRatings);
    editedDetails = merged.spotDetails;
    saveToStorage(SPOT_DETAILS_STORAGE_KEY, editedDetails);
    applySpotDetails(editedDetails);
    saveAddedSpots();
    saveSpotHours();
    saveSpotFullness();
    saveToStorage(SPOT_REPORTS_STORAGE_KEY, spotReports);
    applySpotHours(editedHours);
    applySpotFullness(editedFullness);
    renderSpots();
    const parts = [];
    if (summary.added) parts.push(`added ${summary.added} spot${summary.added === 1 ? "" : "s"}`);
    if (summary.alreadyOnMap) {
      parts.push(`skipped ${summary.alreadyOnMap} already on your map`);
    }
    if (summary.edited) parts.push(`took the edits for ${summary.edited} spot${summary.edited === 1 ? "" : "s"}`);
    if (summary.reports) parts.push(`added ${summary.reports} report${summary.reports === 1 ? "" : "s"}`);
    if (summary.ratings) parts.push(`added ${summary.ratings} rating${summary.ratings === 1 ? "" : "s"}`);
    showShareMessage(
      summary.added === 0 && summary.edited === 0 && summary.reports === 0 && summary.ratings === 0
        ? "Nothing new to import: every shared spot is already on your map."
        : `Imported: ${parts.join(", ")}.`,
    );
  });
}

// Each side panel section folds open and closed from its title. The folded ones
// are remembered so the panel looks the same after a reload.
function setUpPanelSections() {
  const sections = document.querySelectorAll(".panel-section");
  const folded = new Set(loadSaved(FOLDED_SECTIONS_STORAGE_KEY, parseFoldedSections));
  for (const section of sections) {
    section.open = !folded.has(section.dataset.section);
    section.addEventListener("toggle", () => {
      const nowFolded = [...sections].filter((other) => !other.open).map((other) => other.dataset.section);
      saveToStorage(FOLDED_SECTIONS_STORAGE_KEY, nowFolded);
    });
  }
}

function parseFoldedSections(json) {
  try {
    const saved = JSON.parse(json);
    return Array.isArray(saved) ? saved.filter((name) => typeof name === "string") : [];
  } catch {
    return [];
  }
}

function setUpThemeToggle() {
  const toggle = document.getElementById("theme-toggle");
  // The words sit in their own span so phones can show only the icon;
  // the aria-label keeps the full name for screen readers either way.
  const showLabel = () => {
    const isDark = currentTheme() === "dark";
    const label = isDark ? "Light mode" : "Dark mode";
    toggle.innerHTML = `<span aria-hidden="true">${isDark ? "☀" : "☾"}</span><span class="theme-label"> ${label}</span>`;
    toggle.setAttribute("aria-label", `Switch to ${label.toLowerCase()}`);
    toggle.setAttribute("aria-pressed", String(isDark));
  };
  toggle.addEventListener("click", () => {
    setTheme(currentTheme() === "dark" ? "light" : "dark");
    showLabel();
  });
  // Keep the label right if the device switches themes while the page is open.
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", showLabel);
  showLabel();
}

for (const [name, { tab }] of Object.entries(VIEWS)) {
  document.getElementById(tab).addEventListener("click", () => showView(name));
}

setUpForm();
setUpSpotControls();
setUpAddSpotForm();
setUpSpotEditing();
setUpThemeToggle();
setUpPanelSections();
setUpBlockForm();
document.getElementById("share-spots").addEventListener("click", shareMySpots);
setUpTravelMode();
setUpTravelBuffer();
setUpBikePaths();
drawEmergencyPhones();
setUpTripControl();
setUpStartingPoint();
setUpRecordView();
setUpSavedRoutes();
setUpDeleteAllData();
setUpQrCodes();
setUpRatings();
setUpLeaveReminders();
setUpOptionsToggle();
document.getElementById("ask-routes").addEventListener("click", askForRoutes);
// Turning a phone sideways (or resizing a window) can switch between the phone
// and wide layouts, which changes how many days the Week view shows. The List
// tab doesn't exist on wide screens (the panel is always beside the map), so
// leaving the phone layout while on it goes back to the map.
PHONE_SCREEN.addEventListener("change", () => {
  if (!PHONE_SCREEN.matches && document.body.dataset.view === "list") showView("map");
  renderWeek();
});
showView("map");
// The map only measures its box when asked, so it re-measures whenever the box
// changes size: after the phone layout settles, on rotation, or on resize.
// Without this, part of the map stays blank.
new ResizeObserver(() => map.invalidateSize()).observe(document.getElementById("map"));
render();
handleShareLink();
// Opening a share link in a tab that already has the app open only changes the
// "#…" part of the address, which doesn't reload the page.
window.addEventListener("hashchange", handleShareLink);

// ---- Offline (Idea D, see service-worker.js) ----

// The offline helper is skipped on localhost (add ?sw=1 to test it there), so
// editing the app never shows old cached files.
const DEV_HOSTS = ["localhost", "127.0.0.1"];
if ("serviceWorker" in navigator && (!DEV_HOSTS.includes(location.hostname) || new URLSearchParams(location.search).has("sw"))) {
  navigator.serviceWorker.register("service-worker.js").catch(() => {
    // Offline use just won't be available; everything else works the same.
  });
}

// Says when you're offline and what still works.
function showOfflineNote() {
  document.getElementById("offline-note").hidden = navigator.onLine;
}
window.addEventListener("online", showOfflineNote);
window.addEventListener("offline", showOfflineNote);
showOfflineNote();
