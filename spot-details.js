// A study spot's details: how many bathrooms, seats and outlets it has. Built-in
// spots start with the seats (and whether there are outlets) from
// study-spots.js; anything the user fills in replaces that. Spots they added
// start with nothing known. Saved as spot id → { bathrooms, seats, outlets },
// each a whole number, or missing when not known.

const SPOT_DETAIL_LIMITS = {
  bathrooms: { label: "Bathrooms", min: 0, max: 50 },
  seats: { label: "Seats", min: 1, max: 5000 },
  outlets: { label: "Outlets", min: 0, max: 2000 },
};
const SPOT_DETAIL_FIELDS = Object.keys(SPOT_DETAIL_LIMITS);

function isValidDetail(field, value) {
  const { min, max } = SPOT_DETAIL_LIMITS[field];
  return Number.isInteger(value) && value >= min && value <= max;
}

// Reads the details form's text boxes ("" means not known). Returns
// { details } with only the filled-in fields, or { error } saying what's wrong.
function detailsFromInputs(inputs) {
  const details = {};
  for (const field of SPOT_DETAIL_FIELDS) {
    const text = String(inputs[field] ?? "").trim();
    if (text === "") continue;
    const value = Number(text);
    const { label, min, max } = SPOT_DETAIL_LIMITS[field];
    if (!isValidDetail(field, value)) return { error: `${label} must be a whole number from ${min} to ${max}, or left blank.` };
    details[field] = value;
  }
  return { details };
}

// Reads saved or shared details, keeping only valid numbers and dropping
// spots with nothing left.
function parseSpotDetails(json) {
  let saved;
  try {
    saved = JSON.parse(json);
  } catch {
    return {};
  }
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  const result = {};
  for (const [spotId, details] of Object.entries(saved)) {
    if (!details || typeof details !== "object" || spotId.length > 60) continue;
    const kept = {};
    for (const field of SPOT_DETAIL_FIELDS) {
      if (isValidDetail(field, details[field])) kept[field] = details[field];
    }
    if (Object.keys(kept).length > 0) result[spotId] = kept;
  }
  return result;
}

// Puts the user's details on the built-in spots: seats replace the sample count
// (so free seats follow), and an outlet count decides the Outlets filter.
function applySpotDetails(editedDetails) {
  for (const spot of STUDY_SPOTS) {
    spot.defaultSeats ??= spot.seats;
    spot.defaultOutlets ??= spot.outlets;
    const details = editedDetails[spot.id] ?? {};
    spot.seats = details.seats ?? spot.defaultSeats;
    spot.outletCount = details.outlets ?? null;
    spot.outlets = details.outlets === undefined ? spot.defaultOutlets : details.outlets > 0;
    spot.bathrooms = details.bathrooms ?? null;
  }
}

// What a spot's Details list shows, as [label, text] pairs. `known` is what the
// app knows without the user: { seats, hasOutlets } for built-in spots, {} for
// spots someone added.
function describeSpotDetails(details, known = {}) {
  const outlets =
    details.outlets !== undefined
      ? String(details.outlets)
      : known.hasOutlets === true
        ? "Yes (how many isn't known yet)"
        : known.hasOutlets === false
          ? "None listed"
          : "Not known yet";
  return [
    ["Bathrooms", details.bathrooms !== undefined ? String(details.bathrooms) : "Not known yet"],
    ["Seats", String(details.seats ?? known.seats ?? "Not known yet")],
    ["Outlets", outlets],
  ];
}
