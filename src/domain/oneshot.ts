import { passFor } from '../data/passes'
import { isOneShot } from './passes'
import { SWAP_THRESHOLD_MINUTES } from './swaps'
import type { Attraction, LiveWait, ParkId } from './types'

// `peakToday` is deliberately absent. It used to be set to the current wait, which is the one thing it
// could never usefully be: a "previous worst" cannot be recovered here, because the caller contract has
// observedToday already including the current reading, so the maximum and the current reading are the
// same number. A field that can only ever restate currentWait is worse than no field.
export interface OneShotProposal { attractionId: string; currentWait: number }

// Fewer readings than this and "the worst so far" is just "the first so far".
export const MIN_OBSERVATIONS = 3

const isWait = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0

// Speaks up only when an unspent one-shot's current wait is the day's worst. Pure: the
// caller supplies observedToday (it may or may not already include the current reading).
export function proposeOneShot(args: {
  date: string; park: ParkId; live: LiveWait[]; observedToday: Record<string, number[]>
  spent: Set<string>; attractions: Attraction[]
}): OneShotProposal | null {
  const { date, park, live, observedToday, spent, attractions } = args
  // Spending replaces the standby wait with the pass's assumed wait, so that is the real saving.
  const assumed = passFor(date).assumedWaitMinutes
  let best: OneShotProposal | null = null
  for (const a of attractions) {
    if (a.parkId !== park || spent.has(a.id) || !isOneShot(a, date)) continue
    const w = live.find(l => l.attractionId === a.id)
    // Closed or null is never a zero-minute wait: skip it outright.
    if (!w || !w.isOpen || !isWait(w.waitMinutes)) continue
    const seen = (observedToday[a.id] ?? []).filter(isWait)
    if (seen.length < MIN_OBSERVATIONS) continue
    const peak = Math.max(...seen)
    if (w.waitMinutes < peak) continue
    // A flat or idle queue is not the day's worst: the skip must actually buy something.
    if (!(w.waitMinutes - assumed >= SWAP_THRESHOLD_MINUTES)) continue
    if (!best || w.waitMinutes > best.currentWait) {
      best = { attractionId: a.id, currentWait: w.waitMinutes }
    }
  }
  return best
}
