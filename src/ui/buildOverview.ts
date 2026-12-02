// The whole trip as rows, as pure functions: every date with its hotel, parks, queue-skip pass and the
// extras bought for it, honouring whatever the travellers changed in the day editor. Nothing here parses
// prose: hotels, extras and passes are structured data.
import { parkById } from '../data/parks'
import { EXTRAS, HOTELS, TRIP_DAYS } from '../data/trip'
import type { DayPass, ParkId, TripDay, WaitAverageFile } from '../domain/types'

export type Overrides = Record<string, Partial<TripDay>>

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function parts(date: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null
}

/** "Sat 5 Jun". Calendar arithmetic in UTC, so the phone's timezone cannot shift the date. */
export function dateLabel(date: string): string {
  const p = parts(date)
  if (!p) return date
  return `${WEEKDAYS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()]} ${p.d} ${MONTHS[p.m - 1]}`
}

/** "12 Jun". */
export function dayMonth(date: string): string {
  const p = parts(date)
  return p ? `${p.d} ${MONTHS[p.m - 1]}` : date
}

const isParkId = (p: unknown): p is ParkId => {
  if (typeof p !== 'string') return false
  try { parkById(p as ParkId); return true } catch { return false }
}

/** The parks a day is at: the user's override if it is well formed, else the plan. Never throws. */
export function effectiveParks(date: string, overrides: Overrides): ParkId[] {
  const over = overrides[date]?.parkIds
  if (Array.isArray(over) && over.every(isParkId)) return over
  return TRIP_DAYS.find(d => d.date === date)?.parkIds ?? []
}

const names = (ids: ParkId[]) => ids.map(p => parkById(p).name)

function passLabel(pass: DayPass, parks: ParkId[]): { text: string | null; unused: boolean } {
  if (pass.kind === 'none') return { text: null, unused: false }
  const where = names(pass.parkIds).join(', ')
  let text = pass.kind === 'unlimited'
    ? `Unlimited queue-skip · ${where}`
    : `Queue-skip, single use on ${pass.oneShotAttractionNames.join(', ')} · ${where}`
  const unused = !pass.parkIds.some(p => parks.includes(p))
  if (unused) text += ` (not used: this day is ${parks.length ? `at ${names(parks).join(', ')}` : 'at no park'})`
  return { text, unused }
}

export interface OverviewRow {
  date: string
  dateLabel: string
  hotel: string
  hotelNote: string | null
  label: string
  parkIds: ParkId[]
  parks: string[]
  decided: boolean
  edited: boolean
  pass: string | null
  passUnused: boolean
  extras: string[]
}

export function buildOverview(overrides: Overrides): OverviewRow[] {
  return TRIP_DAYS.map(day => {
    const parkIds = effectiveParks(day.date, overrides)
    const settled = overrides[day.date]?.decided
    const { text, unused } = passLabel(day.pass, parkIds)
    return {
      date: day.date, dateLabel: dateLabel(day.date),
      hotel: day.hotel, hotelNote: HOTELS.find(h => h.name === day.hotel)?.note ?? null,
      label: day.label, parkIds, parks: names(parkIds),
      decided: typeof settled === 'boolean' ? settled : day.decided,
      edited: day.date in overrides,
      pass: text, passUnused: unused,
      extras: EXTRAS.filter(e => e.coversDates?.includes(day.date)).map(e => e.label),
    }
  })
}

export interface ExtraRow { label: string; detail: string | null; coverage: string | null }

/**
 * What you have, and what each thing covers. No prices: they were stripped
 * when the repository went public, and nothing here ever read them — an extra
 * earns its place on a day through coversDates/coversParkIds, never its cost.
 */
export function buildExtras(): { extras: ExtraRow[] } {
  return {
    extras: EXTRAS.map(e => ({
      label: e.label, detail: e.detail ?? null,
      coverage: e.coversParkIds?.length && e.coversDates?.length
        ? `Covers ${names(e.coversParkIds).join(', ')} · ${e.coversDates.map(dayMonth).join(', ')}` : null,
    })),
  }
}

/**
 * One honest line about the "usual wait" history the whole plan leans on.
 *
 * The collector is meant to run from December 2026 to June 2027 with nobody watching. GitHub disables
 * a scheduled workflow after 60 days of repository inactivity, and the workflow's own pushes do not
 * reset that clock — so a collector that died in February and one that ran perfectly produce builds
 * that look identical. This is what tells them apart, on a screen they will actually open.
 *
 * `hoursFilled` is the figure that matters: an hour bucket backed by too few readings is written as
 * null and the planner falls through to its 30-minute shrug, so a file with samples but no buckets is
 * doing nothing at all.
 */
export function historyLine(file: Pick<WaitAverageFile, 'generatedAt' | 'rides' | 'samples' | 'hoursFilled'>): string {
  const when = file.generatedAt === null ? null : dayMonth(file.generatedAt.slice(0, 10))
  const collected = `Usual waits: ${file.samples} reading${file.samples === 1 ? '' : 's'} across ${file.rides} ride${file.rides === 1 ? '' : 's'}`
  const useful = file.hoursFilled === 0
    ? 'not enough yet to beat the 30 minute default anywhere'
    : `${file.hoursFilled} hour${file.hoursFilled === 1 ? '' : 's'} of the day covered`
  return `${collected} · ${useful} · last collected ${when ?? 'never'}`
}
