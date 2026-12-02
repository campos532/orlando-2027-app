// What the home card should show, as a pure function of its inputs. Kept out of the component so
// location, transfers, precedence and the empty states can be tested without rendering anything.
import { parkById } from '../data/parks'
import { passFor } from '../data/passes'
import { hasEarlyEntry } from '../data/trip'
import { haversineMeters } from '../domain/geo'
import { proposeOneShot } from '../domain/oneshot'
import { buildDayPlan } from '../domain/planner'
import { proposeSwap } from '../domain/swaps'
import { parkHour, parkTimeLabel, toMs } from '../domain/time'
import type { Anchor, Attraction, DayPlan, FlowItem, LatLon, LiveWait, ParkId, PlanItem, WaitAverages } from '../domain/types'
import type { LiveData } from '../api/themeparks'
import { bothWant, markFor, planningSet, wantsFrom, type Mark, type Wants } from './attribution'
import { isCharacterMeet } from './buildBrowse'
import { combineHours, type HoursByPark } from './dayHours'

/** Beyond this a live reading is history, not a queue: it is not shown as live and drives no proposal. */
export const LIVE_MAX_AGE_MINUTES = 30
/** Nearer than this to a known attraction means "in that park". Epic Universe is about a kilometre across. */
export const IN_PARK_RADIUS_M = 1500
/**
 * How far the winning park's nearest attraction must beat the runner-up park's before the app will
 * change its mind about which park they are standing in. USF and Islands of Adventure share a
 * boundary, and 10 and 11 June are entirely USF + IOA: without this, a GPS wobble at the seam flips
 * `where.parkId`, which flips `startPark`, which flips `planParks` — moving the other park's
 * favourites into "Still to do in another park" and rebuilding the day around a transfer that did not
 * happen. That is the "silently rearranging the plan" anti-goal.
 */
export const PARK_MARGIN_M = 300
export const MS_PER_MINUTE = 60_000

// Tunable assumptions. The feed usually gives a showtime a start and no end, and an anchor with no end
// costs the day nothing — so a 30-minute show would read as free time and the timeline would say
// "behind" the moment it finished. These are the blocks a show and a meet take when the feed is silent.
export const SHOW_BLOCK_MINUTES = 30
export const MEET_BLOCK_MINUTES = 20

export type Where = { kind: 'unknown' } | { kind: 'away' } | { kind: 'in'; parkId: ParkId }

export type Face =
  | { kind: 'oneshot'; attractionId: string; currentWait: number }
  | { kind: 'ride'; attractionId: string; swap: { usual: number | null; saves: number; walk: number; plannedAt: string } | null; flow: FlowItem }
  | { kind: 'anchor'; anchor: Anchor }

/** `mark` is who wanted this one; null when nothing has been imported, or when the row is not a favourite. */
export interface Row { key: string; name: string; right: string; pinned: boolean; muted: boolean; mark: Mark | null }

/**
 * A favourite in one of today's parks that the app cannot put on the clock.
 * `no-times`   — a show or character meet whose times the live feed has not published.
 * `over`       — its times WERE published and today's last performance has finished. Saying "no times
 *                posted yet" there is simply false, and the screen has to be able to say the true thing.
 * `other-park` — a show in a later park of a two-park day. Pinning it now would commit them to a time
 *                in a park the plan has not moved them to; it goes on the clock once they are there.
 * `book-it`    — a restaurant. Restaurants carry no times at all, so the only honest answer is to
 *                ask for the booking as a dining anchor in the day editor.
 */
export interface Unplanned { id: string; name: string; reason: 'no-times' | 'over' | 'other-park' | 'book-it' }

/** The card's right-hand word for each reason. One table, so the two screens cannot word it differently. */
export const UNPLANNED_SHORT: Record<Unplanned['reason'], string> = {
  'no-times': 'no times posted',
  'over': 'times are past',
  'other-park': 'in the next park',
  'book-it': 'add a booking time',
}

export type Empty = 'nothing-favourited' | 'all-done' | 'nothing-fits' | 'all-elsewhere'

export interface FaceInput {
  date: string
  nowIso: string
  /** The real instant, for judging how old a live reading is. Only differs from `nowIso` when previewing another date. */
  liveNowIso?: string
  /** The day's planner parks, in order. */
  parkIds: ParkId[]
  catalogue: Attraction[]
  here: LatLon | null
  /** The park the app last decided they were in, or null. Hysteresis at a shared park boundary. */
  previousPark: ParkId | null
  lives: Partial<Record<ParkId, LiveData>>
  averages: WaitAverages
  /** Published park hours by park; absent or null parks plan on the planner's fallback day. */
  hours?: HoursByPark
  /** The owner's own stars. */
  favourites: string[]
  /**
   * The other traveller's stars, imported from a share code. The day is planned from the UNION of the
   * two, and a want in both is handed to the planner flagged `bothWanted`. Absent on a phone that has
   * imported nothing, which then plans exactly as it always did.
   */
  theirFavourites?: string[]
  completed: string[]
  /** Favourites ticked off on an EARLIER trip day: attraction id -> the latest such date. */
  completedEarlier: Record<string, string>
  skipped: string[]
  spent: string[]
  observed: Record<string, number[]>
  anchors: Anchor[]
  isOneShotMuted: (id: string, currentWait: number) => boolean
  isSwapMuted: (id: string, currentNet: number) => boolean
}

export interface Decision {
  /** The two lists, side by side, for every screen that has to say whose pick a thing is. */
  whose: Wants
  face: Face | null
  /** Why there is no face. Only set when `face` is null. */
  empty: Empty | null
  rows: Row[]
  doneCount: number
  /** Every favourite not yet completed or skipped, in any park of the day. */
  toGo: number
  focusPark: ParkId
  where: Where
  /** Position, only when it is inside one of the day's parks. */
  here: LatLon | null
  tz: string
  waitsFor: (parkId: ParkId) => LiveWait[]
  byId: Map<string, Attraction>
  plan: DayPlan
  /** Anchors already over, earliest first. Not in `plan` (the planner would walk from them); the timeline shows them. */
  pastAnchors: Anchor[]
  /** Favourites still to do in a park the plan no longer covers. */
  elsewhere: Attraction[]
  /** Favourites in today's parks that have no time to be planned at. Never silently dropped. */
  unplanned: Unplanned[]
  /** Favourites already done on an earlier day at the same park, and so not planned again today. */
  carried: Array<{ id: string; name: string; date: string }>
}

/**
 * Attraction id -> the latest trip date before `date` on which it was ticked off.
 *
 * `completed` is keyed by date, so without this a second day at the same park re-plans everything
 * they already rode. The spec's own day table says 8 June is "Universal Studios + remainder of Epic":
 * the app would list the 7th's rides among what "won't fit" and leave them tapping Skip at the gate.
 */
export function completedBefore(completed: Record<string, string[]>, date: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [when, ids] of Object.entries(completed)) {
    if (when >= date) continue
    for (const id of ids) if (out[id] === undefined || when > out[id]) out[id] = when
  }
  return out
}

/**
 * Whether an unlimited queue-skip covers this park today. On 10 and 11 June (both USF + IOA with
 * unlimited Express) re-riding is the whole point of the pass, so nothing is carried over there.
 */
function reridingIsThePoint(date: string, parkId: ParkId): boolean {
  const pass = passFor(date)
  return pass.kind === 'unlimited' && pass.parkIds.includes(parkId)
}

export interface CarriedInput {
  date: string
  catalogue: Attraction[]
  parkIds: ParkId[]
  favourites: Iterable<string>
  completed: Iterable<string>
  skipped: Iterable<string>
  completedEarlier: Record<string, string>
}

/**
 * Favourites already ticked off on an EARLIER day at one of today's parks, with the day it happened:
 * not planned again today, and not dropped in silence either — the timeline says when it was done.
 *
 * Shared with the timeline's morning baseline rather than re-derived there. The drift yardstick has to
 * leave out exactly what the live plan leaves out, or on 8 June ("Universal Studios + remainder of
 * Epic") the baseline is a day that was never planned.
 */
export function carriedOver(i: CarriedInput): Array<{ id: string; name: string; date: string }> {
  const favSet = new Set(i.favourites)
  const doneIds = new Set(i.completed)
  const skippedIds = new Set(i.skipped)
  const byId = new Map(i.catalogue.map(a => [a.id, a]))
  const out: Array<{ id: string; name: string; date: string }> = []
  for (const [id, when] of Object.entries(i.completedEarlier)) {
    const a = byId.get(id)
    if (!a || !favSet.has(id) || !i.parkIds.includes(a.parkId)) continue
    if (doneIds.has(id) || skippedIds.has(id) || reridingIsThePoint(i.date, a.parkId)) continue
    out.push({ id, name: a.name, date: when })
  }
  return out
}

/**
 * One pinned anchor per favourited show or character meet: its next performance that has not finished.
 *
 * Only the NEXT one. Pinning every showtime would block the day out five times over for a show you go
 * to once, and every ride would then spill. When a performance is missed the next poll pins the one
 * after it, so the day heals itself without rearranging anything the travellers chose.
 *
 * Showtimes are deliberately NOT age-gated the way waits are. A queue reading goes stale in minutes;
 * today's schedule does not change all day, and dropping it on patchy signal would rearrange the plan
 * for no real-world reason. A genuinely old cached list is harmless: its instants are all in the past.
 */
export function showAnchors(
  shows: Attraction[], lives: Partial<Record<ParkId, LiveData>>, nowMs: number,
): Anchor[] {
  const out: Anchor[] = []
  for (const a of shows) {
    const meet = isCharacterMeet(a)
    const block = (meet ? MEET_BLOCK_MINUTES : SHOW_BLOCK_MINUTES) * MS_PER_MINUTE
    let best: { start: string; end: string; endMs: number; startMs: number } | null = null
    for (const s of lives[a.parkId]?.showtimes ?? []) {
      if (s.attractionId !== a.id) continue
      let startMs: number
      try { startMs = toMs(s.start) } catch { continue }
      // The feed's own end is kept verbatim when it is one; otherwise the block above stands in.
      const declared = s.end === undefined ? NaN : Date.parse(s.end)
      const usable = declared > startMs
      const endMs = usable ? declared : startMs + block
      if (endMs <= nowMs) continue
      if (!best || startMs < best.startMs) best = { start: s.start, end: usable ? s.end! : new Date(endMs).toISOString(), endMs, startMs }
    }
    if (!best) continue
    out.push({
      id: `show:${a.id}:${best.start}`, kind: meet ? 'meet' : 'show', label: a.name,
      start: best.start, end: best.end,
      parkId: a.parkId, attractionId: a.id, lat: a.lat, lon: a.lon,
    })
  }
  return out
}

/**
 * Why a favourited show could not be pinned. "Its times are not posted" and "today's performances are
 * over" are different facts, and the second one is the common evening case: `showAnchors` drops a
 * performance once it has finished, so an evening-only show reads "no times posted yet" all night,
 * which is false — the times were posted and they are past.
 */
function unplannedShowReason(
  a: Attraction, lives: Partial<Record<ParkId, LiveData>>, nowMs: number, inPlanStartPark: boolean,
): Unplanned['reason'] {
  // Asked of showAnchors itself, so the two can never disagree about what counts as a performance or
  // about when one is over: any performance at all, and one that has not finished yet.
  const posted = showAnchors([a], lives, -Infinity).length > 0
  const ahead = showAnchors([a], lives, nowMs).length > 0
  if (posted && !ahead) return 'over'
  return inPlanStartPark ? 'no-times' : 'other-park'
}

/**
 * Which park the visitor is actually standing in, judged by the nearest known attraction.
 *
 * `previous` is the park the app last decided on — an input, never state this function keeps. When
 * two parks are within PARK_MARGIN_M of each other the reading is too close to call, and the previous
 * decision stands rather than the plan being rebuilt on a wobble.
 */
export function locate(here: LatLon | null, catalogue: Attraction[], previous: ParkId | null): Where {
  if (!here || !Number.isFinite(here.lat) || !Number.isFinite(here.lon)) return { kind: 'unknown' }
  const nearest = new Map<ParkId, number>()
  for (const a of catalogue) {
    const m = haversineMeters(here, a)
    const sofar = nearest.get(a.parkId)
    if (sofar === undefined || m < sofar) nearest.set(a.parkId, m)
  }
  const ranked = [...nearest].sort((x, y) => x[1] - y[1])
  const best = ranked[0]
  if (best === undefined || best[1] > IN_PARK_RADIUS_M) return { kind: 'away' }

  const runnerUp = ranked[1]
  const wasAt = previous === null ? undefined : nearest.get(previous)
  const tooCloseToCall = runnerUp !== undefined && runnerUp[1] - best[1] < PARK_MARGIN_M
  // The previous park only holds if it is itself one of the contenders: a park they are nowhere near
  // never wins a tie between two others.
  if (tooCloseToCall && previous !== null && wasAt !== undefined
      && wasAt <= IN_PARK_RADIUS_M && wasAt - best[1] < PARK_MARGIN_M) {
    return { kind: 'in', parkId: previous }
  }
  return { kind: 'in', parkId: best[0] }
}

export function ageMs(fetchedAt: string, nowMs: number): number {
  try { return Math.max(0, nowMs - toMs(fetchedAt)) } catch { return Infinity }
}

/** What the ride really does at this hour, from history only. A fallback guess is not "usual". */
export function usualFromHistory(id: string, hour: number, averages: WaitAverages): number | null {
  const v = averages[id]?.hours[hour]
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : null
}

/** When an anchor is over, or null if its start is not a usable instant (user-typed anchors can be malformed). */
export function anchorEndMs(a: Anchor): number | null {
  try {
    const start = toMs(a.start)
    const end = a.end === undefined ? NaN : Date.parse(a.end)
    return end > start ? end : start
  } catch { return null }
}

export function buildFace(input: FaceInput): Decision {
  const { date, nowIso, parkIds, catalogue, lives, averages } = input
  const nowMs = toMs(nowIso)
  const where = locate(input.here, catalogue, input.previousPark)
  // Position only counts when it is inside a park of the day; outside every park it is treated as unknown for planning.
  const here = where.kind === 'in' ? input.here : null

  // Anchors already over are NOT handed to the planner (it would take a past anchor's coordinates as the
  // walking origin) and are not shown on this card. Malformed ones are dropped rather than thrown on.
  const typed = input.anchors.map(a => ({ a, end: anchorEndMs(a) })).filter((x): x is { a: Anchor; end: number } => x.end !== null)
  const lastTransfer = typed.filter(x => x.a.kind === 'transfer' && x.end <= nowMs)
    .sort((x, y) => toMs(x.a.start) - toMs(y.a.start)).pop()?.a
  const reached = lastTransfer ? parkIds.indexOf(lastTransfer.parkId) : -1

  // Where the plan starts. Position beats the clock: running late in the first park after a transfer
  // was due means the plan starts there, not at the transfer's destination.
  const startPark: ParkId = where.kind === 'in' ? where.parkId : reached > 0 ? parkIds[reached] : parkIds[0]
  const planParks = parkIds.slice(Math.max(0, parkIds.indexOf(startPark)))

  // Swaps and one-shots need to know which park they apply to. In a park: that one. Position unknown:
  // only if the day has a single park. Away from every park: none, since every walk figure would be fiction.
  const actionPark: ParkId | null =
    where.kind === 'in' ? where.parkId : where.kind === 'unknown' && parkIds.length === 1 ? parkIds[0] : null

  /** One park's waits, and only if recent enough to be called live. LiveWait has no park id, so scope here. */
  const waitsFor = (p: ParkId): LiveWait[] => {
    const l = lives[p]
    return l && ageMs(l.fetchedAt, toMs(input.liveNowIso ?? nowIso)) <= LIVE_MAX_AGE_MINUTES * MS_PER_MINUTE ? l.waits : []
  }

  const byId = new Map(catalogue.map(a => [a.id, a]))
  // The planning set is the UNION of the two lists; the two are kept apart so the screens can say
  // whose pick each one is, and so that starring still writes only the owner's own list.
  const whose = wantsFrom(input.favourites, input.theirFavourites)
  const favSet = planningSet(whose)
  const doneIds = new Set(input.completed)
  const skippedIds = new Set(input.skipped)
  // Already ridden on an earlier day at one of today's parks: not planned again, and not dropped in
  // silence either — the timeline says when it was done.
  const carried: Decision['carried'] = carriedOver({
    date, catalogue, parkIds, favourites: favSet,
    completed: input.completed, skipped: input.skipped, completedEarlier: input.completedEarlier,
  })
  for (const c of carried) skippedIds.add(c.id)

  const favHere = catalogue.filter(a => favSet.has(a.id) && parkIds.includes(a.parkId))
  // Rides are planned as flow; shows and character meets are pinned to their published times. Both are
  // things the app undertakes to get them to, so both count towards "done" and "to go".
  const dayFavs = favHere.filter(a => a.kind === 'ATTRACTION' || a.kind === 'SHOW')
  // "Still to do" depends only on what is neither completed nor skipped, never on which park they are in.
  const pending = dayFavs.filter(a => !doneIds.has(a.id) && !skippedIds.has(a.id))
  // The both-wanted flag travels to the planner as data ON the want: the domain layer is pure and has
  // no store to ask.
  const wants = pending.filter(a => a.kind === 'ATTRACTION' && planParks.includes(a.parkId))
    .map(a => ({ ...a, bothWanted: bothWant(a.id, whose) }))
  const elsewhere = pending.filter(a => !planParks.includes(a.parkId))
  const tz = parkById(planParks[0]).timezone

  // A favourited show or meet becomes a pinned anchor at its next performance. Everything downstream
  // already handles a pinned anchor with coordinates, so nothing else has to know shows exist.
  //
  // Only in the park the plan STARTS from. An anchor is pinned at its own time whatever park it names,
  // and the planner transfers only when the park it is in runs out of wants — so pinning a show in the
  // day's second park gives "USF ride 09:00 · ◆ Hulk-side show 11:00 (IOA) · USF ride 11:30": a
  // commitment they cannot keep, with no transfer drawn to get them there. It is pinned once the plan
  // is in that park, and until then it is named below rather than put on the clock.
  // What the day's own bookings already name. A pinned anchor that carries an attraction id is that
  // attraction's slot on the clock, whoever typed it.
  const booked = new Set(typed.flatMap(x => (x.a.attractionId === undefined ? [] : [x.a.attractionId])))
  const planStart = planParks[0]
  const showsHere = pending.filter(a => a.kind === 'SHOW' && planParks.includes(a.parkId))
  const derived = showAnchors(showsHere.filter(a => a.parkId === planStart), lives, nowMs)
  const anchored = new Set(derived.map(a => a.attractionId))
  const valid = [...typed, ...derived.map(a => ({ a, end: anchorEndMs(a) ?? toMs(a.start) }))]
  const aheadAnchors = valid.filter(x => x.end > nowMs).map(x => x.a)

  // What the app cannot put on the clock is said out loud rather than dropped: a starred meet whose
  // times are not posted, one in a park the plan has not reached yet, and a restaurant, which carries
  // no times at all and needs a booking anchor.
  const unplanned: Unplanned[] = [
    ...showsHere.filter(a => !anchored.has(a.id))
      .map(a => ({ id: a.id, name: a.name, reason: unplannedShowReason(a, lives, nowMs, a.parkId === planStart) })),
    // A restaurant whose booking is on the day is answered: the prompt asked for a time and got one.
    // Without this the row comes back every day at that park for the whole trip and the only way out
    // is to un-favourite the place — a nudge that cannot be satisfied is the nagging anti-goal.
    ...favHere.filter(a => a.kind === 'RESTAURANT' && !doneIds.has(a.id) && !skippedIds.has(a.id) && !booked.has(a.id))
      .map(a => ({ id: a.id, name: a.name, reason: 'book-it' as const })),
  ]

  const plan = buildDayPlan({
    date, parkIds: planParks, anchors: aheadAnchors, wants, hours: combineHours(planParks, input.hours ?? {}, hasEarlyEntry(date, planParks[0])),
    live: planParks.flatMap(waitsFor), averages, startAt: nowIso, startFrom: here ?? undefined,
  })

  // What the plan would send them to next anyway, computed before the face so a "swap" to the very
  // next planned ride can be told apart from a real detour.
  const upcoming = plan.items.filter(i => i.type === 'flow' || (anchorEndMs(i.anchor) ?? 0) > nowMs)
  const nextUp = upcoming[0]
  const nextUpId = nextUp?.type === 'flow' ? nextUp.flow.attractionId : null
  // When the next plan item is an anchor there is no `nextUpId` to guard the swap, and nothing else
  // checked that a detour taken NOW would be over in time for it. A two-minute queue five minutes
  // before a pinned character meet — the thing the user asked for by name — would be shown as "DO THIS
  // NEXT" and pull them off the meet, which only appears further down the list.
  const nextAnchorMs = upcoming
    .flatMap(i => (i.type === 'anchor' ? [toMs(i.anchor.start)] : []))
    .reduce<number | null>((soonest, ms) => (soonest === null || ms < soonest ? ms : soonest), null)
  /** Whether a detour started now is finished before the day's next commitment. Same terms as the planner. */
  const fitsBeforeAnchor = (walk: number, wait: number, duration: number): boolean =>
    nextAnchorMs === null || nowMs + (walk + wait + duration) * MS_PER_MINUTE <= nextAnchorMs

  let face: Face | null = null
  if (actionPark) {
    const parkLive = waitsFor(actionPark)
    const spent = new Set(input.spent)
    // Mute by the CURRENT wait: a dismissal only holds until the queue is materially worse.
    for (const w of parkLive) {
      if (typeof w.waitMinutes === 'number' && input.isOneShotMuted(w.attractionId, w.waitMinutes)) spent.add(w.attractionId)
    }
    const shot = proposeOneShot({ date, park: actionPark, live: parkLive, observedToday: input.observed, spent, attractions: catalogue })
    if (shot) {
      face = { kind: 'oneshot', attractionId: shot.attractionId, currentWait: shot.currentWait }
    } else {
      // A declined swap is muted until it is materially better. proposeSwap returns only the best
      // candidate, so a muted best is removed and the next-best gets its chance.
      const candidates = new Set(wants.map(a => a.id))
      let swap = null as ReturnType<typeof proposeSwap>
      for (;;) {
        swap = proposeSwap(plan, here, parkLive, { now: nowIso, parkId: actionPark, catalogue, favourites: candidates, averages })
        if (!swap || !input.isSwapMuted(swap.attractionId, swap.saves)) break
        candidates.delete(swap.attractionId)
      }
      const slot = swap && plan.items.find((i): i is Extract<PlanItem, { type: 'flow' }> => i.type === 'flow' && i.flow.attractionId === swap.attractionId)
      // A ride that is ALREADY the next thing in the plan is not a detour. Dressed as a swap the card
      // would say "Pulled forward from 14:00" about the 14:00 slot it is standing in, and offer a
      // saving against a slot it is already in. The ride is still the right answer, so it falls
      // through to the plain NEXT card below — which is the same ride, told honestly.
      if (swap && slot && swap.attractionId !== nextUpId
          && fitsBeforeAnchor(swap.walkMinutes, swap.currentWait, slot.flow.durationMinutes)) {
        face = {
          kind: 'ride', attractionId: swap.attractionId, flow: slot.flow,
          swap: { usual: usualFromHistory(swap.attractionId, parkHour(slot.flow.plannedStart, tz), averages), saves: swap.saves, walk: swap.walkMinutes, plannedAt: slot.flow.plannedStart },
        }
      }
    }
  }

  if (!face) {
    if (nextUp?.type === 'flow') face = { kind: 'ride', attractionId: nextUp.flow.attractionId, flow: nextUp.flow, swap: null }
    else if (nextUp) face = { kind: 'anchor', anchor: nextUp.anchor }
  }

  // The card's own ride is not listed again: that is its planned slot (for a swap, the slot it was pulled from).
  const shownId = face?.kind === 'ride' ? face.attractionId : null
  const rows: Row[] = []
  for (const item of upcoming) {
    if (item.type === 'flow') {
      const id = item.flow.attractionId
      if (id === shownId) continue
      const e = item.flow.expectedWaitMinutes
      rows.push({ key: id, name: byId.get(id)?.name ?? id, right: e > 0 ? `${Math.round(e)} min` : '', pinned: false, muted: false, mark: markFor(id, whose) })
    } else if (!(face?.kind === 'anchor' && face.anchor.id === item.anchor.id)) {
      rows.push({ key: `a:${item.anchor.id}`, name: item.anchor.label, right: parkTimeLabel(item.anchor.start, tz), pinned: true, muted: false,
        mark: item.anchor.attractionId === undefined ? null : markFor(item.anchor.attractionId, whose) })
    }
  }
  for (const f of plan.spilled) {
    rows.push({ key: `s:${f.attractionId}`, name: byId.get(f.attractionId)?.name ?? f.attractionId, right: "won't fit", pinned: false, muted: true,
      mark: markFor(f.attractionId, whose) })
  }
  // Favourites in a park the plan no longer covers are still to do: say so, never drop them silently.
  for (const a of elsewhere) {
    rows.push({ key: `e:${a.id}`, name: a.name, right: parkById(a.parkId).name, pinned: false, muted: true, mark: markFor(a.id, whose) })
  }
  for (const u of unplanned) {
    rows.push({ key: `u:${u.id}`, name: u.name, right: UNPLANNED_SHORT[u.reason], pinned: false, muted: true, mark: markFor(u.id, whose) })
  }

  // Three different nothings, told apart because the card has to say which one it is. "Everything left
  // is in the other park" is not "nothing fits before closing", and neither is "you starred nothing".
  const empty: Empty | null = face ? null
    : dayFavs.length === 0 ? 'nothing-favourited'
    : pending.length === 0 ? 'all-done'
    : elsewhere.length === pending.length ? 'all-elsewhere'
    : 'nothing-fits'

  return {
    whose, face, empty, rows, doneCount: dayFavs.filter(a => doneIds.has(a.id)).length, toGo: pending.length,
    focusPark: actionPark ?? planParks[0], where, here, tz, waitsFor, byId, plan,
    pastAnchors: valid.filter(x => x.end <= nowMs).sort((x, y) => toMs(x.a.start) - toMs(y.a.start)).map(x => x.a),
    elsewhere, unplanned, carried,
  }
}
