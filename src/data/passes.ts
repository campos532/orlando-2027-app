import type { DayPass, ParkId } from '../domain/types'

const NONE: DayPass = Object.freeze({ kind: 'none', parkIds: Object.freeze([]) as never[], coveredAttractionIds: Object.freeze([]) as never[], oneShotAttractionNames: Object.freeze([]) as never[], assumedWaitMinutes: 0 })

// Shared instances are frozen (arrays included) so TripDay.pass cannot leak mutations between dates.

// Royal Pacific Express: USF + IOA only, valid on check-in (10th) and check-out (11th) day. Epic is excluded.
const EXPRESS: DayPass = Object.freeze({ kind: 'unlimited', parkIds: Object.freeze(['usf', 'ioa']) as unknown as ParkId[], coveredAttractionIds: 'all', oneShotAttractionNames: Object.freeze([]) as never[], assumedWaitMinutes: 10 })

const PASSES: Record<string, DayPass> = {
  '2027-06-10': EXPRESS,
  '2027-06-11': EXPRESS,
  // Quick Queue Unlimited PLUS: newest coasters are single-use. Confirm the exact list at the gate.
  '2027-06-12': { kind: 'unlimited_with_oneshots', parkIds: ['seaworld'], coveredAttractionIds: 'all',
    // assumedWaitMinutes 10 is an assumption carried over from Express, not a figure the spec gives for Quick Queue.
    oneShotAttractionNames: ['Penguin Trek', 'Pipeline: The Surf Coaster', 'Expedition Odyssey Fire & Ice'], assumedWaitMinutes: 10 },
  // Quick Queue Unlimited: Iron Gwazi is single-use.
  '2027-06-14': { kind: 'unlimited_with_oneshots', parkIds: ['busch'], coveredAttractionIds: 'all',
    // assumedWaitMinutes 10 is an assumption carried over from Express, not a figure the spec gives for Quick Queue.
    oneShotAttractionNames: ['Iron Gwazi'], assumedWaitMinutes: 10 },
}

export function passFor(date: string): DayPass {
  return PASSES[date] ?? NONE
}
