// Weather and learning for travel buffers (Idea B phase 4 in PLAN.md).
//
// The forecast comes from Open-Meteo (free, no key). It's asked only for a
// fixed point on campus, never your location, and only when the Extra time
// choice is "Forecast".

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const CAMPUS_WEATHER_POINT = { lat: 40.1075, lng: -88.2272 };
// At least this much rain in an hour (mm) counts as rain.
const RAIN_MM_PER_HOUR = 0.2;

function forecastUrl() {
  const params = new URLSearchParams({
    latitude: String(CAMPUS_WEATHER_POINT.lat),
    longitude: String(CAMPUS_WEATHER_POINT.lng),
    hourly: "precipitation,snowfall",
    timezone: "America/Chicago",
    forecast_days: "8",
  });
  return `${FORECAST_URL}?${params}`;
}

// Open-Meteo's answer as a Map from "YYYY-MM-DDTHH" (local time) to
// { precipitation, snowfall }, or null if it isn't readable.
function parseForecast(json) {
  const hourly = json?.hourly;
  if (!hourly || !Array.isArray(hourly.time)) return null;
  const hours = new Map();
  hourly.time.forEach((time, index) => {
    hours.set(String(time).slice(0, 13), {
      precipitation: Number(hourly.precipitation?.[index]) || 0,
      snowfall: Number(hourly.snowfall?.[index]) || 0,
    });
  });
  return hours;
}

// "snow", "rain" or "none" for an hour, or null when the forecast doesn't cover it.
function weatherAt(forecast, hourKey) {
  const hour = forecast?.get(hourKey);
  if (!hour) return null;
  if (hour.snowfall > 0) return "snow";
  if (hour.precipitation >= RAIN_MM_PER_HOUR) return "rain";
  return "none";
}

// "2026-12-08T10" for a date and an hour, in local time.
function hourKeyFor(date, hour) {
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(hour)}`;
}

// Trips recorded in fair weather (or before weather was recorded). Your normal
// pace uses only these, so rain and snow aren't counted twice.
function fairWeather(trips) {
  return trips.filter((trip) => !trip.weather || trip.weather === "none");
}

// How much slower you are in `weather` than in fair weather, in percent, once
// there are 3 trips of each; null until then (the preset is used instead).
function learnedBufferPercent(trips, weather, minMph, maxMph) {
  const fair = averageSpeedMph(fairWeather(trips), minMph, maxMph);
  const wet = averageSpeedMph(
    trips.filter((trip) => trip.weather === weather),
    minMph,
    maxMph,
  );
  if (!fair || !wet || fair.trips < 3 || wet.trips < 3) return null;
  return Math.min(100, Math.max(0, Math.round((fair.mph / wet.mph - 1) * 100)));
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
