// How long the ride itself takes, once you are at the front of the queue: board, ride, exit.
//
// TUNABLE ASSUMPTION. Every figure below is hand-written for this trip, and every one of them is a
// guess within a few minutes. They exist because the planner's single default cannot tell a 90-second
// spinner from the Kilimanjaro Safaris, and the spill list — the thing that names what falls off the
// end of the day rather than quietly discarding it — is only as honest as these numbers. Too low and
// the day looks roomier than it is, and the travellers find out at closing time.
//
// Only outliers are listed: anything the default covers well enough is deliberately absent. Raise or
// lower a number here and the whole plan re-costs; nothing else has to change.
//
// Keyed by NAME, not by attraction id, for the same reason `passes.ts` keys one-shots by name: the ids
// are themeparks.wiki UUIDs that this repository has no offline mapping for, and a table of invented
// ids would be silently inert — exactly the class of defect this list is meant to avoid. A key matches
// when it is the whole normalised ride name or the start of it, so station and land suffixes still hit.

/** What an attraction with no entry here is assumed to take: board, ride and exit. */
export const DEFAULT_DURATION_MINUTES = 10

const DURATIONS: Record<string, number> = {
  // --- Universal Studios Florida / Islands of Adventure --------------------------------------
  'Hogwarts Express': 20, // a real train between two parks, plus the platforms either end
  'Harry Potter and the Escape from Gringotts': 13, // long queue theatre and two pre-shows
  'Harry Potter and the Forbidden Journey': 12,
  'Skull Island: Reign of Kong': 13,
  'E.T. Adventure': 13,
  'Despicable Me Minion Mayhem': 12, // pre-show
  'Jurassic Park River Adventure': 12,
  "Dudley Do-Right's Ripsaw Falls": 12,
  "Popeye & Bluto's Bilge-Rat Barges": 12,
  'The Amazing Adventures of Spider-Man': 12,
  'The High in the Sky Seuss Trolley Train Ride': 13,
  'Pteranodon Flyers': 12,
  'Jurassic Park Discovery Center': 20, // walkthrough: you leave when you leave
  'Me Ship, The Olive': 20, // walkthrough
  'Camp Jurassic': 20, // walkthrough

  // --- Epic Universe ---------------------------------------------------------------------------
  'Monsters Unchained': 15, // long dark ride
  'Harry Potter and the Battle at the Ministry': 15,
  'Fyre Drill': 12,
  "Yoshi's Adventure": 12,

  // --- Animal Kingdom --------------------------------------------------------------------------
  'Kilimanjaro Safaris': 25,
  'Gorilla Falls Exploration Trail': 25, // walking trail
  'Maharajah Jungle Trek': 25, // walking trail
  'Wildlife Express Train': 15,
  'Avatar Flight of Passage': 12,
  'It\'s Tough to be a Bug': 13,
  'The Animation Experience': 25,

  // --- EPCOT -----------------------------------------------------------------------------------
  'Spaceship Earth': 20, // slow dark ride, one of the longest in Florida
  'Living with the Land': 20, // boat ride
  'The Seas with Nemo & Friends': 12,
  'Journey Into Imagination': 12,
  'Soarin': 14,
  'Frozen Ever After': 12,
  "Remy's Ratatouille Adventure": 12,
  'Mission: SPACE': 12,

  // --- SeaWorld / Busch Gardens ------------------------------------------------------------------
  'Antarctica': 13,
  'Serengeti Express': 30, // the railway loop around the Serengeti Plain
  'Skyride': 12,
  'Serengeti Safari': 30,
  "Turtle Trek": 15,
}

// Lowercase, strip everything but letters and digits, as passes.ts does, so punctuation and spacing
// cannot decide whether a ride is twenty minutes long.
const normalise = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

const TABLE: Array<[string, number]> = Object.entries(DURATIONS)
  .map(([name, minutes]) => [normalise(name), minutes] as [string, number])
  .filter(([key]) => key !== '')
  // Longest key first, so a more specific entry wins over a shorter one that is also a prefix.
  .sort((a, b) => b[0].length - a[0].length)

/**
 * The assumed length of one attraction. The table above when its name is known, otherwise the
 * default. Never throws and never returns a negative or non-finite figure.
 */
export function durationMinutesFor(attraction: { name: string }): number {
  const name = normalise(attraction.name ?? '')
  if (name === '') return DEFAULT_DURATION_MINUTES
  const hit = TABLE.find(([key]) => name.startsWith(key))
  return hit ? hit[1] : DEFAULT_DURATION_MINUTES
}
