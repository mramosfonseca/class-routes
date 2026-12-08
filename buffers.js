// Travel buffers (Idea B in PLAN.md): extra time between classes for weather
// or crowds, as a share of the trip so long walks get more than short ones.
// The walk or ride time itself is unchanged; the buffer is added on top and
// shown separately, and it moves leave-by times and late warnings.

const TRAVEL_BUFFERS = {
  none: { label: "None", percent: 0 },
  rain: { label: "Rain", percent: 15 },
  snow: { label: "Snow", percent: 30 },
  // Picks none, rain or snow per class change from the hourly forecast.
  auto: { label: "Forecast", percent: null },
};

// The saved choice ("none", "rain", "snow" or "auto"); anything else means none.
function parseBufferChoice(json) {
  let choice;
  try {
    choice = JSON.parse(json);
  } catch {
    choice = null;
  }
  return Object.hasOwn(TRAVEL_BUFFERS, choice) ? choice : "none";
}

// Extra whole minutes for a trip of `minutes` (at least 1 when there is a
// buffer, so a short walk in the snow still gets some). `percent` replaces the
// preset when your own slowdown has been learned.
function bufferMinutes(minutes, choice, percent = (TRAVEL_BUFFERS[choice] ?? TRAVEL_BUFFERS.none).percent) {
  if (!percent || minutes <= 0) return 0;
  return Math.max(1, Math.round((minutes * percent) / 100));
}
