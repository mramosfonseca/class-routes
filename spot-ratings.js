// Star ratings for study spots (1–5). Your own ratings, plus ratings friends
// shared with you through a link or QR code. Saved on this device only.
//
// Each rating: { spotId, stars, from, date, receivedAt }. `from` is "you" or a
// friend's anonymous sharer id (a random code their app made once, never a
// name). There's at most one rating per person per spot: a newer one replaces
// the older. `date` is when it was rated; `receivedAt` is when you imported it.

const MAX_SAVED_RATINGS = 500;
// The most ratings one link can carry, so a link can't flood your list.
const SHARE_MAX_RATINGS = 150;
const SHARER_ID_PATTERN = /^[a-z0-9]{6,16}$/;

function isValidStars(stars) {
  return Number.isInteger(stars) && stars >= 1 && stars <= 5;
}

function isValidRating(rating) {
  return (
    rating &&
    typeof rating.spotId === "string" &&
    rating.spotId.length > 0 &&
    rating.spotId.length <= 60 &&
    isValidStars(rating.stars) &&
    (rating.from === "you" || SHARER_ID_PATTERN.test(rating.from)) &&
    Number.isFinite(rating.date)
  );
}

// Reads saved ratings, keeping only valid ones (the newest MAX_SAVED_RATINGS).
function parseRatings(json) {
  let saved;
  try {
    saved = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) return [];
  return saved.filter(isValidRating).slice(-MAX_SAVED_RATINGS);
}

// The saved sharer id, or null if there isn't a valid one yet.
function parseSharerId(json) {
  try {
    const id = JSON.parse(json);
    return SHARER_ID_PATTERN.test(String(id)) ? id : null;
  } catch {
    return null;
  }
}

// A random anonymous id for this device's shared ratings.
function newSharerId(random = Math.random) {
  let id = "";
  while (id.length < 10) id += Math.floor(random() * 36).toString(36);
  return id;
}

// Sets, changes or (with stars null) clears your rating for a spot.
function rateSpot(ratings, spotId, stars, now = Date.now()) {
  const others = ratings.filter((rating) => !(rating.from === "you" && rating.spotId === spotId));
  if (stars === null) return others;
  if (!isValidStars(stars)) return ratings;
  return [...others, { spotId, stars, from: "you", date: now, receivedAt: null }].slice(-MAX_SAVED_RATINGS);
}

function yourRating(ratings, spotId) {
  return ratings.find((rating) => rating.from === "you" && rating.spotId === spotId)?.stars ?? null;
}

// { average, count } over everyone's ratings for a spot (yours included);
// average is null with no ratings.
function ratingSummary(ratings, spotId) {
  const forSpot = ratings.filter((rating) => rating.spotId === spotId);
  if (forSpot.length === 0) return { average: null, count: 0 };
  return { average: forSpot.reduce((sum, rating) => sum + rating.stars, 0) / forSpot.length, count: forSpot.length };
}

// The rating for a spot you received most recently, or null.
function lastReceivedRating(ratings, spotId) {
  const received = ratings.filter((rating) => rating.from !== "you" && rating.spotId === spotId);
  return received.reduce((latest, rating) => (!latest || rating.receivedAt > latest.receivedAt ? rating : latest), null);
}

function withoutRating(ratings, removed) {
  return ratings.filter((rating) => rating !== removed && !(rating.from === removed.from && rating.spotId === removed.spotId));
}

// Your own ratings for a link: [[spotId, stars, date], …]. Ratings you
// received are never passed on.
function packRatings(ratings) {
  return ratings
    .filter((rating) => rating.from === "you")
    .slice(-SHARE_MAX_RATINGS)
    .map(({ spotId, stars, date }) => [spotId, stars, date]);
}

// Ratings from a link, as `from` (the sender's sharer id), received at `now`.
// A link without a valid sender id brings no ratings.
function unpackRatings(packed, from, now = Date.now()) {
  if (!Array.isArray(packed) || !SHARER_ID_PATTERN.test(String(from))) return [];
  return packed
    .filter(Array.isArray)
    .slice(0, SHARE_MAX_RATINGS)
    .map(([spotId, stars, date]) => ({ spotId, stars, from, date, receivedAt: now }))
    .filter(isValidRating);
}

// Adds shared ratings to yours: a sender's rating replaces their older one for
// that spot, and the same rating again (importing a link twice) changes
// nothing. renameSpot maps a shared spot id to the same spot on this map.
// Returns { ratings, added }.
function mergeRatings(mine, shared, renameSpot = (spotId) => spotId) {
  let ratings = [...mine];
  let added = 0;
  for (const incoming of shared) {
    const rating = { ...incoming, spotId: renameSpot(incoming.spotId) };
    const existing = ratings.find((other) => other.from === rating.from && other.spotId === rating.spotId);
    if (existing && existing.date >= rating.date) continue;
    ratings = existing ? ratings.filter((other) => other !== existing) : ratings;
    ratings.push(rating);
    added += 1;
  }
  return { ratings: ratings.slice(-MAX_SAVED_RATINGS), added };
}

// "★★★★☆"
function starsText(stars) {
  return "★".repeat(stars) + "☆".repeat(5 - stars);
}

// "★ 4.2 from 5 ratings · yours: ★★★★☆", or "Not rated yet".
function describeRating(summary, mine) {
  if (summary.count === 0) return "Not rated yet";
  const yours = mine ? ` · yours: ${starsText(mine)}` : "";
  return `★ ${summary.average.toFixed(1)} from ${summary.count} rating${summary.count === 1 ? "" : "s"}${yours}`;
}

// For sorting spots by rating: highest average first, more ratings breaking
// ties, unrated spots last.
function compareByRating(a, b) {
  if (a.average === null || b.average === null) return (a.average === null) - (b.average === null);
  return b.average - a.average || b.count - a.count;
}
