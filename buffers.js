// Extra time between classes (Idea B in PLAN.md): a delay in minutes you set
// with a slider, for weather, crowds or anything else. It's added on top of
// each walk or ride between classes and shown separately, moving leave-by
// times and late warnings; the walk or ride time itself is unchanged.

const MAX_EXTRA_MINUTES = 15;

// The saved number of extra minutes: a whole number from 0 to 15, else 0.
function parseExtraMinutes(json) {
  let minutes;
  try {
    minutes = JSON.parse(json);
  } catch {
    return 0;
  }
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= MAX_EXTRA_MINUTES ? minutes : 0;
}

// " · includes 3 min extra", or "" with no extra time.
function extraMinutesNote(minutes) {
  return minutes > 0 ? ` · includes ${minutes} min extra` : "";
}
