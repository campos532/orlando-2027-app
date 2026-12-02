// The planner takes ONE hours window for the day. A one-park day is that park's hours; a day that
// moves between parks opens when the first one opens (with its early entry) and closes when the last one closes.
import type { ParkHours, ParkId } from '../domain/types'

export type HoursByPark = Partial<Record<ParkId, ParkHours | null>>

/**
 * Null when either end is unknown: the planner's own 09:00-22:00 fallback is better than half a guess.
 *
 * `hasEarlyEntry` is this party's entitlement on this day, not the park's published extra hour. The
 * feed reports Early Park Admission for every guest who has it; whether these two do depends on where
 * they are sleeping, so a day without it must plan from the public gate time.
 */
export function combineHours(parkIds: ParkId[], hours: HoursByPark, hasEarlyEntry: boolean): ParkHours | null {
  const first = parkIds.length ? hours[parkIds[0]] : null
  const last = parkIds.length ? hours[parkIds[parkIds.length - 1]] : null
  if (!first || !last) return null
  return {
    date: first.date, opening: first.opening, closing: last.closing,
    ...(hasEarlyEntry && first.earlyEntryOpening ? { earlyEntryOpening: first.earlyEntryOpening } : {}),
  }
}
