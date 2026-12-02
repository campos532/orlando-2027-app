// The data both home screens stand on: the day's parks, their ride lists, polled live waits and a ticking clock.
// One implementation so the card and the timeline cannot disagree about what the day is.
import { useEffect, useState, type MutableRefObject } from 'react'
import { fetchChildren, fetchLive, fetchSchedule, MIN_INTERVAL_MS, type LiveData } from '../api/themeparks'
import { parkById } from '../data/parks'
import { dayFor } from '../data/trip'
import averagesJson from '../data/wait-averages.json'
import { parkDate } from '../domain/time'
import type { Attraction, LatLon, ParkHours, ParkId, TripDay, WaitAverageFile, WaitAverages } from '../domain/types'
import { useStore } from '../state/store'
import type { Where } from './buildFace'
import type { HoursByPark } from './dayHours'

/** How often the age label and the freshness cutoff re-evaluate: a phone in a pocket must not read "1 min ago" for ten. */
export const CLOCK_TICK_MS = 20_000

export interface DayDeps {
  /** ISO instant with Z. */
  now: () => string
  /** Where the visitor is, or null when unknown. */
  here: LatLon | null
  fetchLive: (parkId: ParkId) => Promise<LiveData>
  fetchChildren: (parkId: ParkId) => Promise<Attraction[]>
  /** Null is the normal answer until about May 2027: nothing is published yet. */
  fetchSchedule: (parkId: ParkId, date: string) => Promise<ParkHours | null>
  averages: WaitAverages
}

export const DEFAULT_DEPS: DayDeps = {
  now: () => new Date().toISOString(),
  here: null,
  fetchLive,
  fetchChildren,
  fetchSchedule,
  averages: (averagesJson as WaitAverageFile).attractions,
}

// recordObservation is NOT idempotent and is allowed one call per completed fetch. A fetch is
// identified by park + the instant its data was obtained; this set outlives any component instance,
// so StrictMode's double effect and a remount that gets the same cached result both record once.
// Shared by every screen that polls, so two mounted screens still record a fetch once.
const recorded = new Set<string>()
/** For tests only. */
export const resetRecordedFetches = () => recorded.clear()

// Which park the app last decided the travellers were standing in. Module level, so the card and the
// timeline cannot disagree about it and a wobble settled on one screen is not re-litigated on the
// other. It is handed to buildFace as an input; buildFace itself stays pure and keeps no state.
let lastPark: ParkId | null = null
/** For tests only. */
export const resetLastPark = () => { lastPark = null }
export const previousPark = (): ParkId | null => lastPark
/** Called by a screen with what buildFace decided, so the next render can be measured against it. */
export const rememberPark = (where: Where): void => { if (where.kind === 'in') lastPark = where.parkId }

export const tripDay = (date: string): TripDay | null => { try { return dayFor(date) } catch { return null } }

function safeParkDate(iso: string, parkId: ParkId): string | null {
  try { return parkDate(iso, parkById(parkId).timezone) } catch { return null }
}

/** `preview`: the date is a look-ahead. Nothing it fetches is an observation of that date, whatever the dates happen to say. */
export function useDayData(date: string, d: DayDeps, depsRef: MutableRefObject<DayDeps>, preview = false) {
  const dayOverrides = useStore(s => s.dayOverrides)
  const day = tripDay(date)
  const dayParks = dayOverrides[date]?.parkIds ?? day?.parkIds ?? []
  const parkIds = dayParks.filter(p => parkById(p).planner)
  const parkKey = parkIds.join(',')

  const [catalogue, setCatalogue] = useState<Attraction[] | 'error' | null>(null)
  // Bumping this re-runs the catalogue fetch. A cold cache plus park wifi on the first morning is
  // exactly when this fails, and a dead end on the home screen is a day with no app.
  const [catalogueAttempt, setCatalogueAttempt] = useState(0)
  const [lives, setLives] = useState<Partial<Record<ParkId, LiveData>>>({})
  const [liveFailed, setLiveFailed] = useState(false)
  // Park hours, per park. Missing, null and failed are all the same thing here: no hours, so the planner's fallback day.
  // Keyed by the day and parks they belong to, so a date change can never render one frame with the previous day's hours.
  const hoursKey = `${date}|${parkKey}`
  const [hoursState, setHoursState] = useState<{ key: string; byPark: HoursByPark }>({ key: hoursKey, byPark: {} })
  const hours: HoursByPark = hoursState.key === hoursKey ? hoursState.byPark : {}
  const [nowIso, setNowIso] = useState(() => d.now())

  useEffect(() => {
    if (parkIds.length === 0) return
    let live = true
    Promise.all(parkIds.map(p => depsRef.current.fetchChildren(p)))
      .then(all => { if (live) setCatalogue(all.flat()) })
      .catch(() => { if (live) setCatalogue('error') })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parkKey, catalogueAttempt])

  // While it is in the error state, keep trying on the same interval the live waits use, so a signal
  // that comes back on its own fixes the screen without anyone having to notice a button.
  useEffect(() => {
    if (catalogue !== 'error') return
    const t = setInterval(() => setCatalogueAttempt(n => n + 1), MIN_INTERVAL_MS)
    return () => clearInterval(t)
  }, [catalogue])

  useEffect(() => {
    if (parkIds.length === 0) return
    let live = true
    for (const p of parkIds) {
      // Never an error: an empty or unreachable schedule just leaves the fallback in place.
      Promise.resolve().then(() => depsRef.current.fetchSchedule(p, date))
        .then(h => { if (live && h) setHoursState(prev => ({ key: hoursKey, byPark: { ...(prev.key === hoursKey ? prev.byPark : {}), [p]: h } })) })
        .catch(() => {})
    }
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, parkKey])

  useEffect(() => {
    if (parkIds.length === 0) return
    let live = true
    const load = async () => {
      for (const parkId of parkIds) {
        try {
          const r = await depsRef.current.fetchLive(parkId)
          // Record BEFORE the cancelled check: the fetch happened and its reading is real, and the
          // `recorded` guard (not this flag) is what keeps a double-invoked effect to one record.
          // A reading from another day, or an old cached fallback, is not today's observation.
          const key = `${date}|${parkId}|${r.fetchedAt}`
          if (!preview && !recorded.has(key) && !r.stale && safeParkDate(r.fetchedAt, parkId) === date) {
            recorded.add(key)
            useStore.getState().recordObservation(date, r.waits)
          }
          if (!live) continue
          setLives(prev => ({ ...prev, [parkId]: r }))
          setLiveFailed(false)
          setNowIso(depsRef.current.now())
        } catch {
          if (live) { setLiveFailed(true); setNowIso(depsRef.current.now()) }
        }
      }
    }
    void load()
    const t = setInterval(() => { void load() }, MIN_INTERVAL_MS)
    return () => { live = false; clearInterval(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, parkKey, preview])

  useEffect(() => {
    const t = setInterval(() => setNowIso(depsRef.current.now()), CLOCK_TICK_MS)
    return () => clearInterval(t)
  }, [])

  const retryCatalogue = () => setCatalogueAttempt(n => n + 1)

  return { day, dayParks, parkIds, catalogue, lives, liveFailed, nowIso, hours, retryCatalogue }
}
