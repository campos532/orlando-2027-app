// Which trip day the home screens show. The travellers live in Portugal's clock until they land, so
// "today" is always the Orlando date, and outside the trip the app shows the nearest trip day and says so.
import { parkById } from '../data/parks'
import { TRIP_END, TRIP_START } from '../data/trip'
import { parkDate } from '../domain/time'

export type TripPhase = 'before' | 'during' | 'after'

export function appDate(nowIso: string): { date: string; phase: TripPhase } {
  let today: string
  try { today = parkDate(nowIso, parkById('epic').timezone) } catch { return { date: TRIP_START, phase: 'before' } }
  if (today < TRIP_START) return { date: TRIP_START, phase: 'before' }
  if (today > TRIP_END) return { date: TRIP_END, phase: 'after' }
  return { date: today, phase: 'during' }
}
