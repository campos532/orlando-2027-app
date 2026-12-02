// The whole day as a list, as a pure function: finished things, a now-line carrying how far behind the
// day is, then what is planned, then what no longer fits. Reuses buildFace for everything about the
// present (position, past transfers, stale data, which rides are out of the plan's parks) so the card
// and the timeline cannot disagree about the same day.
import { parkById } from '../data/parks'
import { hasEarlyEntry } from '../data/trip'
import { buildDayPlan } from '../domain/planner'
import { atParkTime, parkTimeLabel, toMs } from '../domain/time'
import type { Anchor, Attraction } from '../domain/types'
import type { Completion } from '../state/store'
import { bothWant, markFor, planningSet, wantsFrom, type Mark } from './attribution'
import { dayMonth } from './buildOverview'
import { combineHours } from './dayHours'
import { anchorEndMs, buildFace, carriedOver, showAnchors, type Decision, type FaceInput, type Unplanned } from './buildFace'

export interface TimelineInput extends FaceInput {
  completions: Record<string, Completion>
}

// `mark` says whose pick it was: null on a phone that has imported nothing, so the day reads exactly
// as it did before the feature existed.
export type Entry =
  | { kind: 'done'; key: string; name: string; time: string | null; waited: number | null; mark: Mark | null }
  | { kind: 'anchor'; key: string; name: string; time: string; until: string | null; past: boolean; mark: Mark | null }
  | { kind: 'flow'; key: string; name: string; time: string; wait: number; walk: number; mark: Mark | null }
  | { kind: 'dropped'; key: string; name: string; mark: Mark | null }
  | { kind: 'carried'; key: string; name: string; when: string; mark: Mark | null }
  | { kind: 'now'; key: 'now'; drift: number | null }

export interface Unplaced { id: string; name: string; mark: Mark | null }

export interface Timeline {
  entries: Entry[]
  /** Wanted, in a park the plan covers, and no longer fits today. */
  spilled: Unplaced[]
  /** Wanted, in a park the plan no longer covers (the earlier park after a transfer). */
  elsewhere: Array<Unplaced & { parkName: string }>
  /** Wanted, in today's parks, with no time to plan it at: a show with no posted times, a restaurant. */
  unplanned: Array<Unplanned & { mark: Mark | null }>
  /** Minutes behind (positive) or ahead (negative) of the day's own schedule; null when there is nothing to measure. */
  drift: number | null
  dec: Decision
}

/** Anchor times are user-typed and may be malformed; a label that cannot be formatted is not worth a white screen. */
function safeTime(iso: string, tz: string): string | null {
  try { return parkTimeLabel(iso, tz) } catch { return null }
}

/**
 * How far behind the day is, "vs this morning's plan", compared by COUNT and not by slot: the plan said
 * that by now you would have started the (N+1)th thing, where N is what you have done. Which rides
 * those were does not matter, so swapping the order (the app's point) or a one-shot cannot corrupt it,
 * and a favourite added mid-day only moves the figure if it sorts before position N.
 *
 * The yardstick is every favourite not dropped, from the start of the day, on averages only (live waits
 * move all day and would move the yardstick with them). Null before the first planned item has started,
 * and when the day is done.
 *
 * A tick means "I have just JOINED this queue", not "I have finished it": the card's button says
 * "In the queue", the store documents `waited` as the posted wait when they joined, and the swap card's
 * "Do it now" ticks before riding. So while the newest tick is younger than that item's own planned
 * cost, the party is mid-item and the yardstick is the slot they are IN, not the one after it.
 * Measuring against the next slot the moment they tap would read "35 MIN AHEAD" for a party exactly on
 * time, swing back to "ON TIME" while they stand in the same queue, and jump again at the next ride —
 * a full ride's sawtooth, on the screen whose whole job is answering "are we OK?".
 */
export function scheduleDrift(input: TimelineInput, parkIds: FaceInput['parkIds']): number | null {
  const tz = parkById(parkIds[0]).timezone
  const nowMs = toMs(input.nowIso)
  // The yardstick has to be the day the planner would really build, so it leans on the same union and
  // the same both-wanted tier. Measuring against a one-person baseline would read "behind" all day on
  // any phone that has imported a list.
  const whose = wantsFrom(input.favourites, input.theirFavourites)
  const favs = planningSet(whose)
  const dropped = new Set(input.skipped)
  // A favourite already ridden on an earlier day at this park is not in today's plan — buildFace carries
  // it and takes it out — so the yardstick must not keep it either. On 8 June ("Universal Studios +
  // remainder of Epic") that is every Epic ride done on the 7th: the baseline ranks by wait descending,
  // so those headliners would take the early slots and the day would read ahead by whatever they cost,
  // and `done` could never reach `slots.length`, so "the day is finished" could never fire.
  for (const c of carriedOver({
    date: input.date, catalogue: input.catalogue, parkIds, favourites: favs,
    completed: input.completed, skipped: input.skipped, completedEarlier: input.completedEarlier,
  })) dropped.add(c.id)
  const wants = input.catalogue.filter(a => a.kind === 'ATTRACTION' && favs.has(a.id) && parkIds.includes(a.parkId) && !dropped.has(a.id))
    .map(a => ({ ...a, bothWanted: bothWant(a.id, whose) }))
  // The same show and meet anchors the live plan is pinned to. Leaving them out would give the baseline
  // a day with an hour of free time the real day does not have, and the drift would read behind all day.
  // A show already seen today is not one of them: its next performance is still posted, and pinning that
  // would hold 30 minutes of the yardstick for something nobody is going to.
  const seen = new Set(input.completed)
  const shows = input.catalogue.filter(a => a.kind === 'SHOW' && favs.has(a.id) && parkIds.includes(a.parkId) && !dropped.has(a.id) && !seen.has(a.id))
  const anchors = [
    ...input.anchors.filter(a => anchorEndMs(a) !== null),
    ...showAnchors(shows, input.lives, nowMs),
  ]
  const baseline = buildDayPlan({
    date: input.date, parkIds, anchors, wants, hours: combineHours(parkIds, input.hours ?? {}, hasEarlyEntry(input.date, parkIds[0])), live: [], averages: input.averages,
    startAt: atParkTime(input.date, '00:00', tz),
  })
  const slots = baseline.items
    .flatMap(i => (i.type === 'flow' ? [i.flow] : []))
    .map(f => ({ ms: toMs(f.plannedStart), costMs: (f.walkMinutes + f.expectedWaitMinutes + f.durationMinutes) * 60_000 }))
    .sort((a, b) => a.ms - b.ms)
  const wanted = new Set(wants.map(w => w.id))
  const doneIds = input.completed.filter(id => wanted.has(id))
  const done = doneIds.length

  // When the newest tick happened. Unknown (no completion record) falls through to the plain formula.
  let joined: number | null = null
  for (const id of doneIds) {
    const at = input.completions[id]?.at
    if (at === undefined) continue
    try { const ms = toMs(at); if (joined === null || ms > joined) joined = ms } catch { /* unusable instant */ }
  }
  // Mid-item, the figure is how late they were to START this item, and it holds still for as long as
  // they are in it. Measuring `now` against the slot instead would ramp up by a whole ride's cost and
  // drop back at the end: the same sawtooth, one slot over. An overrun is not hidden — once the item
  // has run longer than the plan gave it, the party is no longer mid-item and the clock resumes.
  const inHand = done - 1
  if (joined !== null && joined <= nowMs && inHand >= 0 && inHand < slots.length && nowMs - joined < slots[inHand].costMs) {
    return Math.round((joined - slots[inHand].ms) / 60_000) || 0
  }

  if (done >= slots.length || nowMs < slots[0].ms) return null
  return Math.round((nowMs - slots[done].ms) / 60_000) || 0
}

export function buildTimeline(input: TimelineInput): Timeline {
  const dec = buildFace(input)
  const { byId, plan, whose } = dec
  const mark = (id: string) => markFor(id, whose)
  const nowMs = toMs(input.nowIso)
  const tzOf = (a: Attraction | undefined) => parkById(a?.parkId ?? dec.focusPark).timezone

  // Finished rides: by when they were ticked off if that is known; ones with no record come first.
  const done: Array<{ ms: number | null; entry: Entry }> = []
  for (const id of input.completed) {
    const a = byId.get(id)
    if (!a) continue
    const c = input.completions[id]
    let ms: number | null = null
    try { ms = c ? toMs(c.at) : null } catch { ms = null }
    done.push({
      ms,
      entry: { kind: 'done', key: `d:${id}`, name: a.name, time: ms === null ? null : safeTime(c!.at, tzOf(a)), waited: c?.waited ?? null, mark: mark(id) },
    })
  }
  for (const a of dec.pastAnchors) {
    done.push({ ms: toMs(a.start), entry: anchorEntry(a, true, dec.tz, mark) })
  }
  done.sort((x, y) => (x.ms ?? -Infinity) - (y.ms ?? -Infinity))

  let drift: number | null = null
  try { drift = scheduleDrift(input, input.parkIds) } catch { drift = null }

  const entries: Entry[] = [...done.map(d => d.entry), { kind: 'now', key: 'now', drift }]
  for (const item of plan.items) {
    if (item.type === 'anchor') {
      if ((anchorEndMs(item.anchor) ?? 0) > nowMs) entries.push(anchorEntry(item.anchor, false, dec.tz, mark))
      continue
    }
    const f = item.flow
    const a = byId.get(f.attractionId)
    entries.push({
      kind: 'flow', key: f.attractionId, name: a?.name ?? f.attractionId, mark: mark(f.attractionId),
      time: safeTime(f.plannedStart, tzOf(a)) ?? '', wait: Math.round(f.expectedWaitMinutes), walk: Math.round(f.walkMinutes),
    })
  }
  // Done on an earlier day at this park, so not planned again. Never silently gone: say when.
  for (const c of dec.carried) {
    entries.push({ kind: 'carried', key: `c:${c.id}`, name: c.name, when: dayMonth(c.date), mark: mark(c.id) })
  }
  // A ride they dropped stays on the page: a mis-tap must be visible.
  for (const id of input.skipped) {
    const a = byId.get(id)
    if (a) entries.push({ kind: 'dropped', key: `x:${id}`, name: a.name, mark: mark(id) })
  }

  return {
    entries, drift, dec,
    spilled: plan.spilled.map(f => ({ id: f.attractionId, name: byId.get(f.attractionId)?.name ?? f.attractionId, mark: mark(f.attractionId) })),
    elsewhere: dec.elsewhere.map(a => ({ id: a.id, name: a.name, parkName: parkById(a.parkId).name, mark: mark(a.id) })),
    unplanned: dec.unplanned.map(u => ({ ...u, mark: mark(u.id) })),
  }
}

function anchorEntry(a: Anchor, past: boolean, tz: string, mark: (id: string) => Mark | null): Entry {
  return {
    kind: 'anchor', key: `a:${a.id}`, name: a.label, time: safeTime(a.start, tz) ?? '',
    until: a.end ? safeTime(a.end, tz) : null, past,
    // A show or meet anchor names the favourite it came from; a dining booking usually does not.
    mark: a.attractionId === undefined ? null : mark(a.attractionId),
  }
}
