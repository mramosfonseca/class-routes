// Share links: your added spots, edited hours and "how full" values, and your
// "how full is it now" reports and spot details (spot-reports.js and
// spot-details.js, which must load first), packed
// into a link a friend can open and import. There's no server: everything is in
// the part of the link after "#", which browsers never send to the website.

const SHARE_LINK_PREFIX = "share=";
// Limits that keep a link a reasonable length and stop a strange link from
// flooding someone's map.
const SHARE_MAX_SPOTS = 50;
const SHARE_MAX_EDITS = 100;

// Text → base64url (letters, digits, "-" and "_", safe in a link). Works for any
// characters, including accents and emoji in spot names.
function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(encoded) {
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)));
}

// Whether there's anything worth sharing.
function hasSomethingToShare({ addedSpots, editedHours, editedFullness, spotReports = [], spotDetails = {}, spotRatings = [] }) {
  return (
    addedSpots.length > 0 ||
    spotRatings.some((rating) => rating.from === "you") ||
    Object.keys(editedHours).length > 0 ||
    Object.keys(editedFullness).length > 0 ||
    spotReports.length > 0 ||
    Object.keys(spotDetails).length > 0
  );
}

// The "#share=…" part of a link for this spot data.
// sharerId is this device's anonymous id, sent with your ratings so friends
// can tell your newer rating from your older one.
function encodeShare({ addedSpots, editedHours, editedFullness, spotReports = [], spotDetails = {}, spotRatings = [], sharerId = null }) {
  // Reports, details and ratings were added later; links without them still open the same way.
  const payload = { version: 1, addedSpots, editedHours, editedFullness, reports: packReports(spotReports), details: spotDetails };
  const ratings = packRatings(spotRatings);
  if (ratings.length > 0 && sharerId) Object.assign(payload, { rater: sharerId, ratings });
  return `#${SHARE_LINK_PREFIX}${toBase64Url(JSON.stringify(payload))}`;
}

// Reads the spot data from a link's "#share=…" part, or returns null if there
// isn't one or it's broken. Everything is checked the same way as data saved on
// this device, so a tampered link can't put bad data on someone's map.
function decodeShare(hash, now = Date.now()) {
  const text = String(hash ?? "").replace(/^#/, "");
  if (!text.startsWith(SHARE_LINK_PREFIX)) return null;
  let payload;
  try {
    payload = JSON.parse(fromBase64Url(text.slice(SHARE_LINK_PREFIX.length)));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || payload.version !== 1) return null;
  const firstEntries = (object) => Object.fromEntries(Object.entries(object).slice(0, SHARE_MAX_EDITS));
  const shared = {
    addedSpots: parseAddedSpots(JSON.stringify(payload.addedSpots ?? [])).slice(0, SHARE_MAX_SPOTS),
    editedHours: firstEntries(parseSpotHours(JSON.stringify(payload.editedHours ?? {}))),
    editedFullness: firstEntries(parseSpotFullness(JSON.stringify(payload.editedFullness ?? {}))),
    spotReports: unpackReports(payload.reports),
    spotDetails: firstEntries(parseSpotDetails(JSON.stringify(payload.details ?? {}))),
    // Received ratings count as the sender's (from: their sharer id).
    spotRatings: unpackRatings(payload.ratings, payload.rater, now),
  };
  const hasRatings = shared.spotRatings.length > 0;
  return hasSomethingToShare(shared) || hasRatings ? shared : null;
}

// Two spots with the same name this close together are the same place, even if
// two people each added it themselves.
const SAME_SPOT_METERS = 100;

function spotNameKey(name) {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

// Whether a shared spot is already on your map: the same spot (it keeps its id
// when shared), or one with the same name nearby.
function isAlreadyOnMap(spot, mySpots, measure) {
  return mySpots.some(
    (mine) =>
      mine.id === spot.id || (spotNameKey(mine.name) === spotNameKey(spot.name) && measure(mine, spot) <= SAME_SPOT_METERS),
  );
}

// The shared spots that aren't on your map yet.
function newSharedSpots(mySpots, sharedSpots, measure) {
  return sharedSpots.filter((spot) => !isAlreadyOnMap(spot, mySpots, measure));
}

// Adds shared spot data to yours: only spots that aren't already on your map
// are added (yours are left as they are), shared hours and "how full" values
// replace yours for those spots, and shared reports are added to yours (each
// only once). measure(a, b) gives the meters between two places. Returns the
// result and what changed.
function mergeShared(mine, shared, measure) {
  const newSpots = newSharedSpots(mine.addedSpots, shared.addedSpots, measure);
  const sharedDetails = shared.spotDetails ?? {};
  const editedSpots = new Set([
    ...Object.keys(shared.editedHours),
    ...Object.keys(shared.editedFullness),
    ...Object.keys(sharedDetails),
  ]);
  // A spot you both added has a different id on each map, so its reports are
  // moved over to your copy of it.
  const yourIdFor = new Map();
  for (const spot of shared.addedSpots) {
    const yours = mine.addedSpots.find((other) => isAlreadyOnMap(spot, [other], measure));
    if (yours) yourIdFor.set(spot.id, yours.id);
  }
  const yourId = (spotId) => yourIdFor.get(spotId) ?? spotId;
  const reports = mergeReports(mine.spotReports ?? [], shared.spotReports ?? [], yourId);
  // Your own ratings coming back in your own link are skipped.
  const fromOthers = (shared.spotRatings ?? []).filter((rating) => rating.from !== mine.sharerId);
  const ratings = mergeRatings(mine.spotRatings ?? [], fromOthers, yourId);
  // Shared details replace yours for those spots, like hours do.
  const details = { ...(mine.spotDetails ?? {}) };
  for (const [spotId, spotDetails] of Object.entries(sharedDetails)) details[yourId(spotId)] = spotDetails;
  return {
    merged: {
      addedSpots: [...mine.addedSpots, ...newSpots],
      editedHours: { ...mine.editedHours, ...shared.editedHours },
      editedFullness: { ...mine.editedFullness, ...shared.editedFullness },
      spotReports: reports.reports,
      spotDetails: details,
      spotRatings: ratings.ratings,
    },
    summary: {
      added: newSpots.length,
      alreadyOnMap: shared.addedSpots.length - newSpots.length,
      edited: editedSpots.size,
      reports: reports.added,
      ratings: ratings.added,
    },
  };
}

// ---- Old schedule links ----

// Schedule sharing was removed (2026-12-10); links people already have start
// with this, so the app can say so instead of doing nothing.
const OLD_SCHEDULE_LINK_PREFIX = "schedule=";

// ---- QR codes: the same share links, drawn as a code to scan in person ----

// Past this length a QR code gets too dense to scan reliably from a screen.
const QR_MAX_LINK_LENGTH = 1500;

// The full link for a share's "#…" part, on this site.
function shareLinkFor(hash, base) {
  return `${base}${hash}`;
}

function qrFits(link) {
  return link.length <= QR_MAX_LINK_LENGTH;
}

// A spot share without its "how full" reports and ratings, to make a QR code
// small enough.
function withoutReports(share) {
  return { ...share, spotReports: [], spotRatings: [] };
}

// ["a", "b", "c"] → "a, b and c".
function namesInList(parts) {
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

// "2 study spots and edits for 3 spots". With newSpotCount, it also says how many
// of the spots are new to you: "3 study spots (1 new to you) and …".
function describeShare(shared, newSpotCount = null) {
  const parts = [];
  const spots = shared.addedSpots.length;
  if (spots > 0) {
    const fresh = newSpotCount === null || newSpotCount === spots ? "" : ` (${newSpotCount === 0 ? "all already on your map" : `${newSpotCount} new to you`})`;
    parts.push(`${spots} study spot${spots === 1 ? "" : "s"}${fresh}`);
  }
  const edited = new Set([
    ...Object.keys(shared.editedHours),
    ...Object.keys(shared.editedFullness),
    ...Object.keys(shared.spotDetails ?? {}),
  ]).size;
  if (edited > 0) parts.push(`edits for ${edited} spot${edited === 1 ? "" : "s"}`);
  const reports = shared.spotReports?.length ?? 0;
  if (reports > 0) parts.push(`${reports} "how full" report${reports === 1 ? "" : "s"}`);
  const ratings = shared.spotRatings?.length ?? 0;
  if (ratings > 0) parts.push(`${ratings} rating${ratings === 1 ? "" : "s"}`);
  return namesInList(parts);
}
