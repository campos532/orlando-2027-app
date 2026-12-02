// What the day editor decides, as pure functions: toggling parks, swapping two days, building a dining
// anchor from typed text, and which days a spilled ride can move to. A typed time is the one place a
// malformed instant could enter the app, so it is converted to a Z instant here or rejected with a message.
import { parkById } from '../data/parks'
import { TRIP_DAYS } from '../data/trip'
import { atParkTime } from '../domain/time'
import type { Anchor, ParkId } from '../domain/types'
import { dateLabel, effectiveParks, type Overrides } from './buildOverview'

/** Order is visit order (the planner hops park to park in list order): add at the end, take out in place. */
export const togglePark = (list: ParkId[], id: ParkId): ParkId[] =>
  list.includes(id) ? list.filter(p => p !== id) : [...list, id]

export function swapChanges(a: string, b: string, parksOf: (date: string) => ParkId[]): Record<string, ParkId[]> {
  return { [a]: parksOf(b), [b]: parksOf(a) }
}

/**
 * `attractionId` ties the booking to a favourited restaurant, so the "add a booking time" prompt that
 * asked for it can tell that it has been answered. A booking typed freehand carries none.
 */
export interface DiningInput { date: string; parkId: ParkId; label: string; time: string; minutes: number; attractionId?: string }
export const TIME_ERROR = 'Enter the time as HH:MM, for example 19:30.'
export const LENGTH_ERROR = 'Length must be between 15 and 480 minutes.'

export function diningAnchor(i: DiningInput): { anchor: Anchor } | { error: string } {
  const label = i.label.trim()
  if (!label) return { error: 'Give the booking a name.' }
  if (!Number.isInteger(i.minutes) || i.minutes < 15 || i.minutes > 480) return { error: LENGTH_ERROR }
  let start: string
  try { start = atParkTime(i.date, i.time, parkById(i.parkId).timezone) } catch { return { error: TIME_ERROR } }
  const end = new Date(Date.parse(start) + i.minutes * 60_000).toISOString()
  return {
    anchor: {
      id: `dining:${start}:${label.toLowerCase()}`, kind: 'dining', label, start, end, parkId: i.parkId,
      ...(i.attractionId === undefined ? {} : { attractionId: i.attractionId }),
    },
  }
}

export interface MoveTarget { date: string; label: string }

/** Other trip days at the ride's park, in date order, where it is not already ticked off. */
export function moveTargets(i: {
  from: string; parkId: ParkId; overrides: Overrides; completed: Record<string, string[]>; attractionId?: string
}): MoveTarget[] {
  return TRIP_DAYS
    .filter(d => d.date !== i.from
      && effectiveParks(d.date, i.overrides).includes(i.parkId)
      && !(i.attractionId !== undefined && (i.completed[d.date] ?? []).includes(i.attractionId)))
    .map(d => ({ date: d.date, label: dateLabel(d.date) }))
}
