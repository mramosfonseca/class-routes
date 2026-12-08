// Layout helpers for the Week view.

// How many days fit side by side on a phone-width screen. Phones show all seven
// days in a row you swipe through, this many on screen at a time (the width is
// set in style.css).
const PHONE_WEEK_DAYS = 3;

// Where a phone's Week view starts when a day is picked: that day at the left
// edge, except near the end of the week, where the row stops at Sunday so the
// screen is still full (Sat → Fri, Sat, Sun). Returns an index into weekOrder.
function firstVisibleWeekIndex(weekOrder, selectedDay, daysOnScreen = PHONE_WEEK_DAYS) {
  const index = Math.max(0, weekOrder.indexOf(selectedDay));
  return Math.min(index, weekOrder.length - daysOnScreen);
}
