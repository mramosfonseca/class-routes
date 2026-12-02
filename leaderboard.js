// Leaderboard: who walks fastest from class to class. Friends' numbers are
// made-up sample data; yours come from the walks you time with Start walk once
// you have some (see walk-timer.js), and are sample data until then.

// Average walking speed and how many walks it's from. Keyed by "you" or a
// friend's id from friends.js.
const SAMPLE_WALK_STATS = {
  you: { mph: 3.2, walks: 20 },
  priya: { mph: 3.4, walks: 14 },
  jake: { mph: 2.9, walks: 12 },
  marcus: { mph: 3.8, walks: 10 },
  lily: { mph: 2.7, walks: 13 },
  dev: { mph: 3.1, walks: 15 },
  sam: { mph: 3.3, walks: 11 },
  ana: { mph: 2.6, walks: 9 },
};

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
