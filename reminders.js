// "Leave now" reminders: a calendar file with an alert before each leave-by
// time (your phone's calendar does the reliable reminding, no server needed),
// and a banner in the app while it's open.
//
// A reminder item: { label, leaveBy (minutes since midnight), travel }.

const REMINDER_MINUTE_CHOICES = [5, 10, 15];

function parseReminderMinutes(json) {
  const minutes = Number(json);
  return REMINDER_MINUTE_CHOICES.includes(minutes) ? minutes : 5;
}

// Calendar text can't contain raw commas, semicolons, backslashes or new lines.
function icsText(text) {
  return String(text).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

// "20261211T104700": a local date and time, as calendars expect.
function icsLocalTime(date) {
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}00`;
}

// A calendar file (.ics) with a short "Leave for …" event at each leave-by time
// on `date`, each with an alert `minutesBefore` minutes earlier.
function remindersIcs(items, date, minutesBefore, now = new Date()) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Class Routes//Leave reminders//EN", "CALSCALE:GREGORIAN"];
  items.forEach((item, index) => {
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, item.leaveBy);
    const end = new Date(start.getTime() + 5 * 60 * 1000);
    lines.push(
      "BEGIN:VEVENT",
      `UID:class-routes-${icsLocalTime(start)}-${index}@class-routes`,
      `DTSTAMP:${icsLocalTime(now)}`,
      `DTSTART:${icsLocalTime(start)}`,
      `DTEND:${icsLocalTime(end)}`,
      `SUMMARY:${icsText(`Leave for ${item.label}`)}`,
      `DESCRIPTION:${icsText(item.travel)}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${icsText(`Leave for ${item.label} in ${minutesBefore} min`)}`,
      `TRIGGER:-PT${minutesBefore}M`,
      "END:VALARM",
      "END:VEVENT",
    );
  });
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

// The reminder to show now, if any: one whose leave-by time is within
// `minutesBefore` minutes (or just passed, up to 2 minutes late) and that
// hasn't been shown yet. `shown` is a Set of labels already shown today.
function dueReminder(items, nowMinute, minutesBefore, shown) {
  return (
    items.find(
      (item) => !shown.has(item.label) && nowMinute >= item.leaveBy - minutesBefore && nowMinute <= item.leaveBy + 2,
    ) ?? null
  );
}
