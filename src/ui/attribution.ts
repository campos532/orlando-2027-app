// Whose pick is whose. There is no sync and no account, so the second phone learns the first one's
// list by importing a share code — and the imported list is deliberately NOT merged into the owner's
// own stars. The PLANNING set is the union of the two; every screen that shows a favourite also shows
// which of the three states it is in.
//
// Words, not colours: this is read one-handed at arm's length in 33 degrees of Florida sun, and a pair
// of coloured dots is unreadable there and unreadable to a colour-blind eye anywhere.

export type Mark = 'both' | 'mine' | 'theirs'

/** Short enough to sit at the end of a row, long enough not to need explaining. */
export const MARK_LABEL: Record<Mark, string> = { both: 'BOTH', mine: 'YOURS', theirs: 'THEIRS' }

/**
 * What a screen reader says for the mark. The word in the box is for the eye; a person listening should
 * hear a phrase, not an all-caps token: "E.T. Adventure, their pick", never "E.T. Adventure THEIRS".
 */
export const MARK_SPOKEN: Record<Mark, string> = { both: 'you both picked it', mine: 'your pick', theirs: 'their pick' }

/** "E.T. Adventure, their pick" — or just the name when there is no mark to say. */
export const nameWithMark = (name: string, mark: Mark | null): string =>
  mark === null ? name : `${name}, ${MARK_SPOKEN[mark]}`

/** The two lists as sets, kept side by side rather than merged. */
export interface Wants { mine: Set<string>; theirs: Set<string> }

export const wantsFrom = (mine: Iterable<string> = [], theirs: Iterable<string> = []): Wants =>
  ({ mine: new Set(mine), theirs: new Set(theirs) })

/** What the day is planned from: everything either of them starred. */
export function planningSet(w: Wants): Set<string> {
  const out = new Set(w.mine)
  for (const id of w.theirs) out.add(id)
  return out
}

/** True only when BOTH starred it. This is what the planner's top tier is sorted on. */
export const bothWant = (id: string, w: Wants): boolean => w.mine.has(id) && w.theirs.has(id)

/**
 * The label for one favourite, or null for "say nothing".
 *
 * Null when nothing has been imported: on a phone that has never seen a share code every favourite is
 * the owner's own, and stamping YOURS on all of them is noise in the one place that has to stay
 * readable. Null too for an id neither of them starred — it is not a favourite at all.
 */
export function markFor(id: string, w: Wants): Mark | null {
  if (w.theirs.size === 0) return null
  const mine = w.mine.has(id)
  const theirs = w.theirs.has(id)
  if (mine && theirs) return 'both'
  if (mine) return 'mine'
  if (theirs) return 'theirs'
  return null
}

/** The same decision as a ready-made label, which is all a painter ever needs. */
export const markLabel = (id: string, w: Wants): string | null => {
  const m = markFor(id, w)
  return m === null ? null : MARK_LABEL[m]
}
