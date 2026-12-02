import type { CSSProperties } from 'react'
import { MARK_LABEL, MARK_SPOKEN, type Mark } from '../attribution'

/**
 * Whose pick this is: BOTH, YOURS or THEIRS.
 *
 * A word in a box, never a colour on its own. This is read one-handed at arm's length in 33 degrees
 * of Florida sun, where a pair of coloured dots is unreadable — and it is unreadable to a colour-blind
 * eye in any weather. BOTH is the one that changes what the planner does when a day is full, so it is
 * the one drawn brightest; the other two sit back.
 *
 * For a screen reader the word becomes a phrase (`MARK_SPOKEN`): role=img with that label, so a row
 * reads "E.T. Adventure" then "their pick". Inside a button whose own name already says it, this is
 * overridden by that name and costs nothing.
 *
 * `mark` may be null, which means say nothing: nothing has been imported and every row would read
 * YOURS.
 */
const base: CSSProperties = {
  display: 'inline-block', padding: '1px 7px', borderRadius: 999, borderWidth: 1, borderStyle: 'solid',
  fontSize: 15, fontWeight: 700, letterSpacing: 0.6, lineHeight: 1.45, whiteSpace: 'nowrap',
}
// All three clear 4.5:1 against #0d1117 and #161b22.
const TONE: Record<Mark, CSSProperties> = {
  both: { color: '#f0d58c', borderColor: '#d29922', background: '#2b2208' },
  mine: { color: '#9da7b3', borderColor: '#30363d' },
  theirs: { color: '#9fd0ff', borderColor: '#2f5f8f', background: '#0d1d2e' },
}

export function MarkTag({ mark }: { mark: Mark | null }) {
  if (mark === null) return null
  // The separating space belongs to the tag, not to the caller: a row with no mark must read exactly
  // as it did before the feature, with no stray whitespace left where a tag would have gone.
  return <> <span role="img" aria-label={MARK_SPOKEN[mark]} style={{ ...base, ...TONE[mark] }}>{MARK_LABEL[mark]}</span></>
}
