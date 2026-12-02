import { durationMinutesFor } from '../data/durations'
import { parkById } from '../data/parks'
import { TRANSIT_MINUTES } from '../data/transit'
import { expectedWait, type ExpectedWaitContext } from './expectedWait'
import { walkMinutes } from './geo'
import { effectiveWait } from './passes'
import { atParkTime, parkHour } from './time'
import type {
  Anchor, Attraction, DayPlan, FlowItem, LatLon, LiveWait, ParkHours, ParkId, PlanItem, WaitAverages,
} from './types'

// June 2027 park hours do not publish until ~May 2027, so `hours: null` is the
// normal case, not an edge case: the day still has to build.
export const FALLBACK_OPENING = '09:00'
export const FALLBACK_CLOSING = '22:00'
const DEFAULT_TIMEZONE = 'America/New_York'
const MS_PER_MINUTE = 60_000

/**
 * A want is an attraction, optionally carrying how long the ride itself takes.
 * `Attraction` does not declare a length, so an `Attraction[]` is a valid
 * `PlannerWant[]`; a want that does not state its own length is costed from
 * `data/durations.ts`, which knows the trip's outliers and otherwise assumes
 * DEFAULT_DURATION_MINUTES.
 *
 * `bothWanted` is "both travellers starred this one". It arrives HERE, as data on
 * the want, because this layer is pure: it has no store to ask and must not grow
 * one. Absent means false, so an `Attraction[]` is still a valid `PlannerWant[]`
 * and a phone that has imported nothing plans exactly as it did before.
 *
 * It has NO say in what to do next. It is read once, by the selection phase, to
 * decide what falls off the end of an oversubscribed day.
 */
export type PlannerWant = Attraction & { durationMinutes?: number; bothWanted?: boolean }

/** A move from the park you are in to the next one on the day's list. */
interface Hop { target: ParkId; minutes: number }

export interface BuildDayPlanInput {
  date: string
  parkIds: ParkId[]
  anchors: Anchor[]
  wants: PlannerWant[]
  hours: ParkHours | null
  live: LiveWait[]
  averages: WaitAverages
  /** ISO instant the day starts from; clamped forward to the park's opening. */
  startAt: string
  startFrom?: LatLon
}

// Same contract as time.ts: an instant needs a Z or UTC offset, so a date-only
// string can never be read as midnight in whatever zone the phone is on.
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/

function instantMs(iso: string): number {
  if (!ISO_INSTANT.test(iso)) throw new RangeError(`ISO instant needs a Z or UTC offset: ${iso}`)
  const ms = new Date(iso).getTime()
  if (Number.isNaN(ms)) throw new RangeError(`Invalid ISO instant: ${iso}`)
  return ms
}

/** Hours come off the network: a malformed field falls back rather than killing the day. */
function optionalInstantMs(iso: string | undefined): number | null {
  if (typeof iso !== 'string' || !ISO_INSTANT.test(iso)) return null
  const ms = new Date(iso).getTime()
  return Number.isNaN(ms) ? null : ms
}

const toIso = (ms: number): string => new Date(ms).toISOString()

const startOf = (i: PlanItem): string => (i.type === 'anchor' ? i.anchor.start : i.flow.plannedStart)

function timezoneFor(parkIds: ParkId[]): string {
  // Every park on this trip is America/New_York; a stale id falls back to it
  // rather than refusing to build the day.
  const first = parkIds[0]
  if (first === undefined) return DEFAULT_TIMEZONE
  try {
    return parkById(first).timezone
  } catch {
    return DEFAULT_TIMEZONE
  }
}

function anchorEndMs(a: Anchor): number {
  const end = optionalInstantMs(a.end)
  const start = instantMs(a.start)
  return end !== null && end > start ? end : start
}

function anchorPoint(a: Anchor): LatLon | null {
  return typeof a.lat === 'number' && typeof a.lon === 'number' ? { lat: a.lat, lon: a.lon } : null
}

function resolveDuration(w: PlannerWant): number {
  const d = w.durationMinutes
  return typeof d === 'number' && Number.isFinite(d) && d >= 0 ? d : durationMinutesFor(w)
}

/**
 * The park day's outer bounds. `hours` wins when it is published; otherwise the
 * 09:00–22:00 park-local fallback. Either way the pinned anchors have the last
 * word: an Early Park Admission anchor opens the day earlier than the fallback
 * guess, and a park-close anchor stops flow items at the real closing time.
 */
function dayWindow(date: string, hours: ParkHours | null, anchors: Anchor[], tz: string): { open: number; close: number } {
  const opening = optionalInstantMs(hours?.opening)
  const earlyEntry = optionalInstantMs(hours?.earlyEntryOpening)
  const closing = optionalInstantMs(hours?.closing)

  let open = Math.min(
    opening ?? instantMs(atParkTime(date, FALLBACK_OPENING, tz)),
    earlyEntry ?? Infinity,
  )
  let close = closing ?? instantMs(atParkTime(date, FALLBACK_CLOSING, tz))

  for (const a of anchors) {
    const start = instantMs(a.start)
    if (a.kind === 'earlyEntry' || a.kind === 'parkOpen') open = Math.min(open, start)
    if (a.kind === 'parkClose') close = Math.min(close, start)
  }
  return { open, close: Math.max(open, close) }
}

/**
 * One expected-wait context per park. `LiveWait` carries no park id, so on a
 * two-park day the array is split by the park of the attraction it names —
 * otherwise the fallback median becomes a cross-park average. On a single-park
 * day the array is that park's data by construction and is used whole, which
 * keeps rides the caller did not list among its wants in the median.
 */
function contextsByPark(
  parkIds: ParkId[], wants: PlannerWant[], live: LiveWait[], averages: WaitAverages,
): Map<ParkId, ExpectedWaitContext> {
  const parkOf = new Map<string, ParkId>(wants.map(w => [w.id, w.parkId]))
  const byPark = new Map<ParkId, ExpectedWaitContext>()
  for (const parkId of parkIds) {
    const todaysWaits = parkIds.length > 1
      ? live.filter(w => parkOf.get(w.attractionId) === parkId)
      : live
    byPark.set(parkId, { averages, todaysWaits })
  }
  return byPark
}

/**
 * Builds one park day as a timeline.
 *
 * Anchors are pinned: they are sorted by start, placed at their own times and
 * never moved. Flow items fill the gaps between them, greedily forward from a
 * cursor. At each step the remaining wants for the park you are currently in
 * are ranked by `effectiveWait(expectedWait(at the cursor's hour))` descending —
 * so the longest queues go first and pass-covered rides, whose effective wait
 * collapses to the pass's assumed minutes, sort last. The highest-ranked want
 * that still fits before the next anchor (and before closing) is placed, and
 * the cursor advances by walk + wait + duration.
 *
 * Two decisions, kept apart. ORDERING — what to do next — is that scarcity sort
 * and nothing else: when the queues are bad the right move is the short one now,
 * hoping the long one drops. SELECTION — what is in the day at all — happens
 * once around the outside: if the day cannot hold everything and a ride BOTH
 * travellers starred is what missed out, one-person picks are given up until it
 * fits. When everything fits, selection does nothing and the day is identical to
 * one planned before any of this existed.
 *
 * A multi-park day is one timeline split by a transfer anchor carrying the
 * `transit.ts` minutes, unless the caller pinned a transfer of their own. When
 * the day can hold everything both parks want, the transfer fires as soon as
 * the first park runs out of wants. When it cannot, the day is divided between
 * them in proportion to what each wants to do, so both spill a share of their
 * own overflow and neither park is starved to nothing. Nothing is ever walked
 * across a park boundary.
 *
 * Wants that never fit — and ones given up so a joint pick could be kept — are
 * returned in `spilled`, named, never silently dropped.
 */
export function buildDayPlan(input: BuildDayPlanInput): DayPlan {
  const { date, parkIds, anchors, wants, hours, live, averages, startAt, startFrom } = input
  const tz = timezoneFor(parkIds)

  const sortedAnchors = [...anchors].sort((a, b) => instantMs(a.start) - instantMs(b.start))
  const bounds = dayWindow(date, hours, sortedAnchors, tz)
  const contexts = contextsByPark(parkIds, wants, live, averages)

  // A want already pinned as an anchor is that anchor; it is not scheduled twice.
  const pinned = new Set(sortedAnchors.map(a => a.attractionId).filter((id): id is string => !!id))
  const candidates: PlannerWant[] = []
  const seen = new Set<string>()
  for (const w of wants) {
    if (seen.has(w.id) || pinned.has(w.id)) continue
    seen.add(w.id)
    candidates.push(w)
  }

  const callerMovesUs = sortedAnchors.some(a => a.kind === 'transfer')
  const startCursor = Math.max(instantMs(startAt), bounds.open)

  /**
   * What this want will really cost in queue time if started at `hour`: the
   * expected standby wait at that hour, then whatever the day's pass does to it.
   * A want in a park the day does not visit still gets costed, for the spill list.
   */
  const waitFor = (w: PlannerWant, hour: number): number => {
    const ctx = contexts.get(w.parkId) ?? { averages, todaysWaits: [] }
    return effectiveWait({ attraction: w, standbyWait: expectedWait(w.id, hour, ctx), date })
  }

  /**
   * Roughly the minutes this set of wants needs: queue and ride for each, plus
   * the walk between consecutive ones. The real placement order differs, so
   * this is only ever an estimate, used to decide when to leave for the next park.
   */
  const estimateMinutes = (ws: PlannerWant[], hour: number): number =>
    ws.reduce((total, w, i) =>
      total + waitFor(w, hour) + resolveDuration(w) + (i > 0 ? walkMinutes(ws[i - 1], w) : 0), 0)

  /** Minutes of `[from, until]` already promised to pinned anchors. */
  const anchorMinutesWithin = (from: number, until: number): number =>
    sortedAnchors.reduce((total, a) => {
      const start = Math.max(instantMs(a.start), from)
      const end = Math.min(anchorEndMs(a), until)
      return total + Math.max(0, end - start) / MS_PER_MINUTE
    }, 0)

  interface Placement { items: PlanItem[]; leftover: PlannerWant[]; cursor: number }

  /**
   * One pass of the greedy timeline over a given set of wants. Every piece of
   * mutable state — the cursor, which park we are in, where we are standing,
   * this park's budget — is local to the call, so the selection phase above can
   * run it more than once without a previous attempt leaking into the next.
   */
  function place(pool: PlannerWant[]): Placement {
    const remaining = [...pool]
    const items: PlanItem[] = []
    let cursor = startCursor
    let park: ParkId | null = parkIds[0] ?? null
    // Where we are, and which park that is, so a position never leaks across a transfer.
    let here: { point: LatLon; parkId: ParkId | null } | null =
      startFrom ? { point: startFrom, parkId: park } : null

    /** Zero unless we know where we are and it is in the same park as the want. */
    const walkTo = (w: PlannerWant): number =>
      here && here.parkId === w.parkId ? walkMinutes(here.point, w) : 0

    /**
     * The hop out of the park we are in: where to and how long it takes. Null
     * when the caller pins their own transfers, when nowhere is left to go, or
     * when `transit.ts` models no time for the pair.
     */
    const nextHop = (): Hop | null => {
      if (callerMovesUs || park === null) return null
      const target: ParkId | undefined = parkIds
        .slice(parkIds.indexOf(park) + 1)
        .find(p => remaining.some(w => w.parkId === p))
      if (target === undefined) return null
      const minutes = TRANSIT_MINUTES[park]?.[target]
      if (minutes === undefined) return null
      return { target, minutes }
    }

    /**
     * How many minutes of riding this park gets, or Infinity for "as much as it
     * wants".
     *
     * When the day can still hold everything both parks want there is no cap: the
     * transfer waits until this park runs out of wants. When it cannot, the time
     * left — less the hop itself and less the anchors pinned inside it, which
     * neither park can ride in — is divided between the two in proportion to what
     * each still wants to do. Both parks then spill a share of their own overflow
     * and neither can be starved to nothing.
     *
     * This is a budget of riding time, not a wall-clock instant, so an anchor
     * costs both parks their proportional share of it wherever it happens to
     * fall, instead of being dumped on whichever park's stretch it lands in.
     *
     * Computed once on arrival in a park rather than per placement: re-dividing
     * the *remaining* time at every step lets the park you are in keep eating,
     * and the next park's allocation collapses as the day goes on.
     */
    const budgetForPark = (from: number, hop: Hop | null): number => {
      if (!hop || park === null) return Infinity
      const hour = parkHour(toIso(from), tz)
      const needHere = estimateMinutes(remaining.filter(w => w.parkId === park), hour)
      const needNext = estimateMinutes(remaining.filter(w => w.parkId === hop.target), hour)
      const available = (bounds.close - from) / MS_PER_MINUTE
        - hop.minutes
        - anchorMinutesWithin(from, bounds.close)
      if (needHere + needNext <= available) return Infinity
      if (needHere + needNext <= 0) return 0
      return Math.max(0, (available * needHere) / (needHere + needNext))
    }

    /** Walk, queue and ride for one want, started at `hour` from where we are. */
    const costOf = (w: PlannerWant, hour: number): number =>
      walkTo(w) + waitFor(w, hour) + resolveDuration(w)

    /**
     * Whether to leave the park we are in right now.
     *
     * The rulings name two reasons and only two: this park has nothing left that
     * it can still afford — because it is out of wants, or out of budget — or
     * there is somewhere better to be. "No ride fits in this particular gap" is
     * NOT one of them: a gap too small for a ride but big enough for the shuttle
     * must not strand the rest of this park's day.
     *
     * A hop also has to be worth making: at least one want in the target park
     * must fit between arriving and closing, or the plan ends on a bus ride to an
     * empty park.
     */
    const shouldHopNow = (hop: Hop, from: number, hour: number): boolean => {
      const canStillRideHere = remaining.some(w =>
        w.parkId === park && spentHere + costOf(w, hour) <= budget)
      if (canStillRideHere) return false

      const arrival = from + hop.minutes * MS_PER_MINUTE
      const arrivalHour = parkHour(toIso(arrival), tz)
      return remaining.some(w => w.parkId === hop.target &&
        // Nothing is walked on arrival, so queue and ride are the whole cost.
        arrival + (waitFor(w, arrivalHour) + resolveDuration(w)) * MS_PER_MINUTE <= bounds.close)
    }

    let budget = budgetForPark(cursor, nextHop())
    let spentHere = 0

    for (let i = 0; i <= sortedAnchors.length; i++) {
      const anchor: Anchor | undefined = sortedAnchors[i]
      const segmentEnd = Math.min(anchor ? instantMs(anchor.start) : bounds.close, bounds.close)

      while (cursor < segmentEnd) {
        const hour = parkHour(toIso(cursor), tz)
        const hop = nextHop()

        // Scarcity descending; ties keep the caller's ordering of `wants`. A want
        // has to fit this park's remaining share of the day AND the gap we are in.
        //
        // Nothing else gets a say in WHAT TO DO NEXT — not even a ride both
        // travellers starred. When the queues are bad the right move is the short
        // one now, in the hope the long one drops; a "both wanted" tier here would
        // march them past a bargain to a joint-pick carousel. Who wants a ride
        // decides only WHETHER IT IS IN THE DAY AT ALL, one level up, in `select`.
        const next = remaining
          .filter(w => w.parkId === park)
          .map(w => ({ want: w, wait: waitFor(w, hour) }))
          .sort((a, b) => b.wait - a.wait)
          .find(({ want, wait }) => {
            const cost = walkTo(want) + wait + resolveDuration(want)
            return spentHere + cost <= budget && cursor + cost * MS_PER_MINUTE <= segmentEnd
          })

        if (next) {
          const walk = walkTo(next.want)
          const duration = resolveDuration(next.want)
          items.push({
            type: 'flow',
            flow: {
              attractionId: next.want.id,
              parkId: next.want.parkId,
              expectedWaitMinutes: next.wait,
              walkMinutes: walk,
              durationMinutes: duration,
              plannedStart: toIso(cursor),
            },
          })
          const cost = walk + next.wait + duration
          cursor += cost * MS_PER_MINUTE
          spentHere += cost
          here = { point: { lat: next.want.lat, lon: next.want.lon }, parkId: next.want.parkId }
          remaining.splice(remaining.indexOf(next.want), 1)
          continue
        }

        // Nothing fit. That alone is not a reason to leave the park: ask.
        if (!hop || !shouldHopNow(hop, cursor, hour)) break
        const arrival = cursor + hop.minutes * MS_PER_MINUTE
        if (arrival > segmentEnd) break // the hop does not fit here; try the next gap
        items.push({
          type: 'anchor',
          anchor: {
            id: `transfer-${park}-${hop.target}`,
            kind: 'transfer',
            label: `Transfer to ${parkById(hop.target).name}`,
            start: toIso(cursor),
            end: toIso(arrival),
            parkId: hop.target,
          },
        })
        cursor = arrival
        park = hop.target
        here = null // you arrive somewhere unknown; the next ride costs no walk
        budget = budgetForPark(cursor, nextHop())
        spentHere = 0
      }

      if (!anchor) break

      items.push({ type: 'anchor', anchor })
      cursor = Math.max(cursor, anchorEndMs(anchor))
      const point = anchorPoint(anchor)
      if (anchor.kind === 'transfer') {
        park = anchor.parkId
        here = point ? { point, parkId: anchor.parkId } : null
      } else if (point && anchor.parkId === park) {
        here = { point, parkId: anchor.parkId }
      }
      // An anchor in a park we are not in does NOT move us: only a transfer does that. Taking its
      // coordinates would set `here.parkId` to the other park, and `walkTo` would then cost every
      // remaining ride in THIS park at zero walk for the rest of the day.
    }

    return { items, leftover: remaining, cursor }
  }

  /**
   * SELECTION — which wants are in the day at all. Separate from ordering, which
   * is the scarcity sort inside `place` and is not touched by any of this.
   *
   * Run the day. If it holds everything, this phase does nothing at all — which
   * is also every day on a phone that has imported no list, since `bothWanted`
   * is then false everywhere and the loop below never starts.
   *
   * If it does not, and what missed out is something BOTH travellers starred,
   * give up ONE one-person pick and try again, taking the attempt that rescues
   * the most joint picks and, among equals, spills the fewest wants in total.
   * Repeat while each round still strictly rescues a joint pick.
   *
   * One pick per round, and only for a round that helps: that is what keeps this
   * a trade rather than a cull. A day is never stripped of its one-person rides
   * for a joint pick that was never going to fit anyway, and an attempt that does
   * not improve anything is simply not taken, so the plan can never come out
   * worse than the straight one.
   *
   * Which pick is surrendered is decided by trying each in turn, not guessed at:
   * the one that frees enough room is usually the LONGEST queue, not the
   * cheapest, and a cheapest-first rule gives up rides for nothing.
   */
  interface Scored { run: Placement; pool: PlannerWant[]; both: number; total: number }

  const bothSpilled = (p: Placement) => p.leftover.reduce((n, w) => n + (w.bothWanted ? 1 : 0), 0)
  const score = (run: Placement, pool: PlannerWant[]): Scored => ({
    run, pool, both: bothSpilled(run), total: candidates.length - pool.length + run.leftover.length,
  })

  let best = score(place(candidates), candidates)

  for (;;) {
    if (best.both === 0) break
    let pick: Scored | null = null
    for (const give of best.pool) {
      if (give.bothWanted) continue
      const pool = best.pool.filter(w => w !== give)
      const attempt = score(place(pool), pool)
      if (attempt.both >= best.both) continue // this round has to rescue a joint pick, or it is not taken
      if (!pick || attempt.both < pick.both || (attempt.both === pick.both && attempt.total < pick.total)) pick = attempt
    }
    if (!pick) break
    best = pick
  }

  // Everything left over — what would not fit, and what was given up so a joint
  // pick could — costed at the moment the day ran out of room. There is no walk
  // to report: we do not know where you would be coming from. Nothing is ever
  // dropped in silence; the spill list names all of it.
  const placedIds = new Set(best.run.items.flatMap(i => (i.type === 'flow' ? [i.flow.attractionId] : [])))
  const spilledAt = toIso(Math.min(Math.max(best.run.cursor, bounds.open), bounds.close))
  const spilledHour = parkHour(spilledAt, tz)
  const spilled: FlowItem[] = candidates.filter(w => !placedIds.has(w.id)).map(w => ({
    attractionId: w.id,
    parkId: w.parkId,
    expectedWaitMinutes: waitFor(w, spilledHour),
    walkMinutes: 0,
    durationMinutes: resolveDuration(w),
    plannedStart: spilledAt,
  }))

  const items = [...best.run.items].sort((a, b) => Date.parse(startOf(a)) - Date.parse(startOf(b)))
  return { date, items, spilled }
}
