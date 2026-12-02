// "How full is it right now?" reports, and predictions made from them.
//
// Each report is what someone saw at a study spot: { id, spotId, percent, day,
// minute, byYou }, with day 0–6 (0 = Sunday) and minute 0–1439 of that day.
// byYou is true for reports made on this device (only those can be undone);
// reports imported from a share link don't have it. Reports are kept apart
// from the "Edit how full" override, which stays a fixed number.
//
// A prediction for a spot at a day and time averages the reports made at
// nearby times on the same kind of day (weekday or weekend), counting closer
// times more, and blends them with what the spot would show without reports,
// so one report doesn't swing it all the way.

// Reports this many minutes either side of the chosen time count.
const REPORT_WINDOW_MINUTES = 90;
// How much the usual estimate counts, compared with one report at the same time.
const ESTIMATE_WEIGHT = 0.5;
// Only the newest reports are kept, so storage and share links stay small.
const MAX_SAVED_REPORTS = 500;
const SHARE_MAX_REPORTS = 150;
const MINUTES_IN_DAY = 24 * 60;

function isWeekend(day) {
  return day === 0 || day === 6;
}

// Minutes apart on a clock, going the short way around midnight.
function clockMinutesApart(a, b) {
  const apart = Math.abs(a - b) % MINUTES_IN_DAY;
  return Math.min(apart, MINUTES_IN_DAY - apart);
}

// A spot hour (the app's 0–30 scale, where 25 is 1 AM) as minutes into the day.
function minuteOfSpotHour(hour) {
  return Math.round(hour * 60) % MINUTES_IN_DAY;
}

// A new report for what someone sees now.
function makeReport(spotId, percent, when = new Date()) {
  const random = Math.floor(Math.random() * 36 ** 4).toString(36);
  return {
    id: `r${when.getTime().toString(36)}${random}`,
    spotId,
    percent,
    day: when.getDay(),
    minute: when.getHours() * 60 + when.getMinutes(),
    byYou: true,
  };
}

// Your newest report for a spot (made on this device, not imported), or null.
function lastReportByYou(reports, spotId) {
  for (let index = reports.length - 1; index >= 0; index--) {
    if (reports[index].spotId === spotId && reports[index].byYou === true) return reports[index];
  }
  return null;
}

// The reports without the one with this id.
function withoutReport(reports, reportId) {
  return reports.filter((report) => report.id !== reportId);
}

function isValidReport(report) {
  return (
    report !== null &&
    typeof report === "object" &&
    typeof report.id === "string" &&
    report.id.length > 0 &&
    report.id.length <= 40 &&
    typeof report.spotId === "string" &&
    report.spotId.length > 0 &&
    report.spotId.length <= 60 &&
    Number.isInteger(report.percent) &&
    report.percent >= 0 &&
    report.percent <= 100 &&
    Number.isInteger(report.day) &&
    report.day >= 0 &&
    report.day <= 6 &&
    Number.isInteger(report.minute) &&
    report.minute >= 0 &&
    report.minute < MINUTES_IN_DAY &&
    (report.byYou === undefined || typeof report.byYou === "boolean")
  );
}

// Reads saved or shared reports, dropping broken ones, keeping the newest
// `limit` (the list is oldest first).
function parseSpotReports(json, limit = MAX_SAVED_REPORTS) {
  let saved;
  try {
    saved = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) return [];
  return saved.filter(isValidReport).slice(-limit);
}

// Share links carry reports as short lists instead of objects, to keep links short.
function packReports(reports) {
  return reports.slice(-SHARE_MAX_REPORTS).map(({ id, spotId, percent, day, minute }) => [id, spotId, percent, day, minute]);
}

function unpackReports(packed) {
  if (!Array.isArray(packed)) return [];
  const reports = packed
    .filter(Array.isArray)
    .map(([id, spotId, percent, day, minute]) => ({ id, spotId, percent, day, minute }));
  return parseSpotReports(JSON.stringify(reports), SHARE_MAX_REPORTS);
}

// Adds reports that aren't already there (by id). `renameSpot` turns a shared
// spot id into the id of the same spot on this map. Returns { reports, added }.
function mergeReports(mine, shared, renameSpot = (spotId) => spotId) {
  const known = new Set(mine.map((report) => report.id));
  const fresh = shared
    .filter((report) => !known.has(report.id))
    .map((report) => ({ ...report, spotId: renameSpot(report.spotId) }));
  return { reports: [...mine, ...fresh].slice(-MAX_SAVED_REPORTS), added: fresh.length };
}

// The predicted percent full for a spot at a day and spot hour, from reports
// near that time on the same kind of day, blended with `estimatePercent` (what
// the spot shows without reports). Returns { percent, reportCount }.
function predictPercent(reports, spotId, day, hour, estimatePercent) {
  const minute = minuteOfSpotHour(hour);
  let weightSum = 0;
  let weightedPercent = 0;
  let reportCount = 0;
  for (const report of reports) {
    if (report.spotId !== spotId || isWeekend(report.day) !== isWeekend(day)) continue;
    const apart = clockMinutesApart(report.minute, minute);
    if (apart > REPORT_WINDOW_MINUTES) continue;
    // A report at the same minute counts fully; one at the edge counts half.
    const weight = 1 - (0.5 * apart) / REPORT_WINDOW_MINUTES;
    weightSum += weight;
    weightedPercent += weight * report.percent;
    reportCount += 1;
  }
  if (reportCount === 0) return { percent: estimatePercent, reportCount: 0 };
  const percent = (weightedPercent + ESTIMATE_WEIGHT * estimatePercent) / (weightSum + ESTIMATE_WEIGHT);
  return { percent: Math.round(percent), reportCount };
}

// "Predicted from 3 reports at about this time on weekdays." or why there's no prediction.
function describePrediction(reportCount, day) {
  if (reportCount === 0) return "No reports near this time yet, so this is the usual estimate.";
  const plural = reportCount === 1 ? "" : "s";
  return `Predicted from ${reportCount} report${plural} at about this time on ${isWeekend(day) ? "weekends" : "weekdays"}.`;
}
