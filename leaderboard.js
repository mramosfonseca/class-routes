// Leaderboard: who walks fastest from class to class, ranked by average
// walking speed. Your row comes from the walks you time with Start walk (see
// walk-timer.js); there's no made-up data.

// "3.2 mph"
function describeSpeed(stats) {
  return `${stats.mph.toFixed(1)} mph`;
}

// Sorts people fastest first and numbers them. People with the same speed
// share a place, and the next place skips ahead (1, 1, 3). Ties list whoever
// has more walks first.
function rankWalkers(people) {
  const sorted = people
    .map((person) => ({ ...person, score: person.stats.mph }))
    .sort((a, b) => b.score - a.score || b.stats.walks - a.stats.walks);
  let place = 0;
  return sorted.map((person, index) => {
    if (index === 0 || person.score !== sorted[index - 1].score) place = index + 1;
    return { ...person, place };
  });
}
