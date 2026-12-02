// How old live data is, said plainly. Shared by both home screens so they never disagree about it.
import type { LiveData } from '../api/themeparks'
import { ageMs, LIVE_MAX_AGE_MINUTES, MS_PER_MINUTE } from './buildFace'

export function ageLabel(ms: number): string {
  const min = Math.floor(ms / MS_PER_MINUTE)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.floor(min / 60)
  if (h < 48) return `${h} h ago`
  return `${Math.floor(h / 24)} days ago`
}

export function freshness(l: LiveData | undefined, failed: boolean, nowMs: number): string {
  if (!l) return failed ? 'Live waits unavailable.' : 'Checking live waits…'
  const age = ageMs(l.fetchedAt, nowMs)
  if (age > LIVE_MAX_AGE_MINUTES * MS_PER_MINUTE) return `Live waits too old to use. Last update ${ageLabel(age)}.`
  return `Waits as of ${ageLabel(age)}${l.stale ? " (can't refresh right now)" : ''}`
}
