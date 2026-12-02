// Which day the home screens show, and the one sentence that says so. Pure: the instant and the previewed
// date come in as arguments. A preview is only ever a different date handed to the same screens; nothing
// here, or downstream of it, writes anything.
import { parkById } from '../data/parks'
import { TRIP_DAYS } from '../data/trip'
import { atParkTime } from '../domain/time'
import type { ParkId } from '../domain/types'
import { appDate, type TripPhase } from './appDate'
import { dateLabel } from './buildOverview'

export interface DayView {
  /** The date the Today card and the Timeline render. */
  date: string
  /** True only when `date` was chosen by the user rather than derived from the clock. */
  previewing: boolean
  phase: TripPhase
  /** The single banner for the Today screen, or null when the screen is showing today and nothing needs saying. */
  notice: { text: string; action: string | null } | null
}

const PHASE_NOTICE: Record<Exclude<TripPhase, 'during'>, string> = {
  before: 'The trip starts on 5 June. Showing day one.',
  after: 'The trip is over. Showing the last day.',
}

/**
 * `preview` is whatever the shell holds; anything that is not a trip day is ignored, and during the trip
 * previewing today's own date is not a preview (it is just today). Before or after the trip, previewing
 * the day the app already clamps to still is one: the clamp banner says "day one", not "queues are not that day's".
 *
 * One banner, never two. While previewing, the preview banner replaces the clamp notice, because it already
 * says everything that notice does: which day, and that it is not the real today.
 */
export function buildDayView(nowIso: string, preview: string | null): DayView {
  const { date: clock, phase } = appDate(nowIso)
  const chosen = preview !== null && TRIP_DAYS.some(d => d.date === preview) && !(phase === 'during' && preview === clock)
  if (!chosen) {
    return { date: clock, previewing: false, phase, notice: phase === 'during' ? null : { text: PHASE_NOTICE[phase], action: null } }
  }
  return {
    date: preview, previewing: true, phase,
    notice: { text: `Previewing ${dateLabel(preview)}. Queue times are today's live waits, not that day's.`, action: 'Back to today' },
  }
}

/** The empty-day sentence. "Today" would be a lie while previewing another date. */
export function emptyDayMessage(kind: 'no-park' | 'no-queues', previewing: boolean): string {
  const when = previewing ? 'on this day' : 'today'
  return kind === 'no-park' ? (previewing ? 'No park on this day.' : 'No park today.') : `No ride queues to plan ${when}.`
}

/**
 * The planner's "now". Live, it is the real clock. Previewing another date, the real clock is meaningless
 * to that day (before it, or after it was over), so the day is planned from its morning: midnight park time,
 * which the planner clamps forward to opening. A future and a past date behave the same, and a past one still
 * shows what was really ticked off on it. `liveNowIso` stays the real instant: a reading's age is judged
 * against when it was fetched, not against a pretend morning in June.
 */
export function faceClock(date: string, nowIso: string, previewing: boolean, parkIds: ParkId[]): { nowIso: string; liveNowIso: string } {
  if (!previewing || parkIds.length === 0) return { nowIso, liveNowIso: nowIso }
  try { return { nowIso: atParkTime(date, '00:00', parkById(parkIds[0]).timezone), liveNowIso: nowIso } } catch { return { nowIso, liveNowIso: nowIso } }
}
