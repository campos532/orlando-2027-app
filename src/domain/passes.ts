import { passFor } from '../data/passes'
import type { Attraction, DayPass, ParkId } from './types'

// Lowercase, strip everything but letters and digits, so "Iron  Gwazi!" matches "iron gwazi".
const normalise = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

// A pass applies only in the parks it lists. Every path below goes through here.
function appliesInPark(pass: DayPass, parkId: ParkId): boolean {
  return pass.kind !== 'none' && pass.parkIds.includes(parkId)
}

export function isCovered(attractionId: string, parkId: ParkId, date: string): boolean {
  const pass = passFor(date)
  if (!appliesInPark(pass, parkId)) return false
  return pass.coveredAttractionIds === 'all' || pass.coveredAttractionIds.includes(attractionId)
}

// One-shots are keyed by name (operator-supplied). An unmatched name simply never matches.
export function isOneShot(attraction: Attraction, date: string): boolean {
  const pass = passFor(date)
  if (!appliesInPark(pass, attraction.parkId)) return false
  const name = normalise(attraction.name)
  if (!name) return false
  // Either string a prefix of the other, so a renamed ride that gains or loses a suffix still matches.
  return pass.oneShotAttractionNames.some(n => {
    const cfg = normalise(n)
    return cfg !== '' && (name.startsWith(cfg) || cfg.startsWith(name))
  })
}

export function effectiveWait(a: { attraction: Attraction; standbyWait: number; date: string}): number {
  const { attraction, standbyWait, date } = a
  if (!isCovered(attraction.id, attraction.parkId, date)) return standbyWait
  // Where the spent/unspent distinction lives: the one-shot PROMPT (proposeOneShot's own `spent` set and the
  // store's isOneShotMuted), never pricing. A spent one-shot still prices at the pass's assumed wait. Completed rides are never planned, so a spent
  // one-shot in a plan is one the skip was just spent ON and not yet boarded: it will take the assumed wait.
  // Known limitation: spend the skip, then abandon the queue without riding, and the real cost is full
  // standby. Nothing in the store tells "spent and abandoned" from "spent and about to board".
  return passFor(date).assumedWaitMinutes
}
