// Two decisions, kept apart.
//
// ORDERING — what to do next — is pure scarcity and must stay that way: when the queues are bad the
// right move is the short one now, hoping the long one drops. A "both wanted" tier in the comparator
// would march them past a bargain to a joint-pick carousel.
//
// SELECTION — what is in the day at all — is where "both wanted" belongs: when something has to spill,
// spill the one-person pick and keep the one they both chose.
import { expect, test } from 'vitest'
import { buildDayPlan, type PlannerWant } from './planner'
import { atParkTime } from './time'
import type { ParkHours, PlanItem, WaitAverages } from './types'

const TZ = 'America/New_York'
const DATE = '2027-06-07' // Epic Universe, no pass of any kind
const t = (hhmm: string) => atParkTime(DATE, hhmm, TZ)

// Every ride at the same point, so a walk is never part of the arithmetic and the waits below are the
// whole cost. `durationMinutes: 0` for the same reason.
const want = (id: string, bothWanted?: boolean): PlannerWant => ({
  id, name: id, parkId: 'epic', kind: 'ATTRACTION', lat: 28.444, lon: -81.465, durationMinutes: 0,
  ...(bothWanted === undefined ? {} : { bothWanted }),
})

const flat = (minutes: number) => ({ hours: Array<number>(24).fill(minutes), samples: 10 })
const averagesOf = (waits: Record<string, number>): WaitAverages =>
  Object.fromEntries(Object.entries(waits).map(([id, m]) => [id, flat(m)]))

const hoursTo = (closing: string): ParkHours => ({ date: DATE, opening: t('09:00'), closing: t(closing) })

const order = (items: PlanItem[]) => items.flatMap(i => (i.type === 'flow' ? [i.flow.attractionId] : []))
const spill = (p: { spilled: Array<{ attractionId: string }> }) => p.spilled.map(f => f.attractionId).sort()

const plan = (wants: PlannerWant[], waits: Record<string, number>, hours: ParkHours | null = null) =>
  buildDayPlan({
    date: DATE, parkIds: ['epic'], anchors: [], wants, hours, live: [],
    averages: averagesOf(waits), startAt: t('09:00'),
  })

/** The same day with the flag taken off every want: what the planner did before any of this existed. */
const unflagged = (wants: PlannerWant[]) => wants.map(({ bothWanted: _drop, ...w }) => w)

// --- ordering is untouched -----------------------------------------------------------------------

const MIXED = { a: 70, b: 45, c: 20, d: 95 }
const ROOMY = [want('a'), want('b', true), want('c'), want('d', false)]

test('a day that holds everything is planned exactly as it was before any of this existed', () => {
  // The regression guard, and the one that matters most: selection must be a no-op whenever the day fits.
  const flagged = plan(ROOMY, MIXED)
  const plain = plan(unflagged(ROOMY), MIXED)
  expect(order(flagged.items)).toEqual(order(plain.items))
  expect(flagged.spilled).toEqual(plain.spilled)
  // ...and that order is scarcity descending, the joint pick taking its turn by its queue like
  // anything else: 'b' is both-wanted and 45 minutes, so it goes third, not first.
  expect(order(flagged.items)).toEqual(['d', 'a', 'b', 'c'])
  expect(flagged.spilled).toEqual([])
})

test('time beats everything: a short joint pick never jumps a long one-person queue', () => {
  // The user's own words. `mutual` is 20 minutes and `solo` is 90; the day has room for both.
  const p = plan([want('mutual', true), want('solo', false)], { mutual: 20, solo: 90 })
  expect(order(p.items)).toEqual(['solo', 'mutual'])
})

test('a pass-covered ride still sorts by its effective wait, not by who starred it', () => {
  // Scarcity is read AFTER the pass; flagging a cheap ride must not drag it up the order.
  const p = plan([want('cheap', true), want('dear', false)], { cheap: 5, dear: 60 })
  expect(order(p.items)).toEqual(['dear', 'cheap'])
})

// --- selection is where "both wanted" counts ------------------------------------------------------

// 09:00–10:00 is 60 minutes. `solo` costs 55 and `mutual` 50: either fits alone, the pair never does.
const TIGHT = { solo: 55, mutual: 50 }
const PAIR = [want('solo', false), want('mutual', true)]

test('when the day cannot hold both, the one-person pick is the one that spills', () => {
  const p = plan(PAIR, TIGHT, hoursTo('10:00'))
  expect(order(p.items)).toEqual(['mutual'])
  expect(spill(p)).toEqual(['solo'])
})

test('the same day with nothing flagged spills the joint pick instead — that is the whole difference', () => {
  const p = plan(unflagged(PAIR), TIGHT, hoursTo('10:00'))
  expect(order(p.items)).toEqual(['solo'])
  expect(spill(p)).toEqual(['mutual'])
})

test('a want with no flag at all is a one-person pick, never an honorary joint one', () => {
  // `Attraction[]` is still a valid `PlannerWant[]`: absent must mean false.
  const p = plan([want('solo'), want('mutual', true)], TIGHT, hoursTo('10:00'))
  expect(order(p.items)).toEqual(['mutual'])
  expect(spill(p)).toEqual(['solo'])
})

test('what survives is still ordered by scarcity, with the joint pick taking its turn', () => {
  // 90 minutes. Straight through, `solo-long` (55) goes first and neither `solo-mid` (50) nor
  // `mutual` (40) fits after it. Giving up `solo-long` lets BOTH of the others in — and they run
  // longest queue first, which puts the one-person pick ahead of the joint one.
  const wants = [want('solo-mid', false), want('solo-long', false), want('mutual', true)]
  const waits = { 'solo-mid': 50, 'solo-long': 55, mutual: 40 }
  const p = plan(wants, waits, hoursTo('10:30'))
  expect(order(p.items)).toEqual(['solo-mid', 'mutual'])
  expect(spill(p)).toEqual(['solo-long'])
  // Unflagged, the same day fits one ride and spills two.
  const plain = plan(unflagged(wants), waits, hoursTo('10:30'))
  expect(order(plain.items)).toEqual(['solo-long'])
  expect(spill(plain)).toEqual(['mutual', 'solo-mid'])
})

test('the pick given up is the one that makes room, not the cheapest one going', () => {
  // 100 minutes. Giving up `tiny` (10) or `small` (20) frees nothing like enough for `mutual` (60);
  // giving up `huge` (70) fits the joint pick AND both of the others. A cheapest-first rule would
  // surrender rides for nothing.
  const wants = [want('tiny', false), want('small', false), want('huge', false), want('mutual', true)]
  const p = plan(wants, { tiny: 10, small: 20, huge: 70, mutual: 60 }, hoursTo('10:40'))
  expect(order(p.items)).toEqual(['mutual', 'small', 'tiny'])
  expect(spill(p)).toEqual(['huge'])
})

test('a one-person pick given up is in the spill list, costed, never silently dropped', () => {
  const p = plan(PAIR, TIGHT, hoursTo('10:00'))
  const gone = p.spilled.find(f => f.attractionId === 'solo')!
  expect(gone.expectedWaitMinutes).toBe(55)
  expect(gone.parkId).toBe('epic')
  expect(gone.walkMinutes).toBe(0)
})

test('when no single one-person pick frees enough room, the day stands rather than being gutted', () => {
  // 90 minutes and two 55-minute one-person picks: only one of them fits, and giving up EITHER still
  // leaves the other in front of the 50-minute joint pick. Surrendering both would fit it, and that
  // is a cull, not a trade: one ride done instead of one ride done. So nothing is surrendered.
  const wants = [want('a', false), want('b', false), want('mutual', true)]
  const waits = { a: 55, b: 55, mutual: 50 }
  const p = plan(wants, waits, hoursTo('10:30'))
  expect(order(p.items)).toEqual(['a'])
  expect(spill(p)).toEqual(['b', 'mutual'])
  // Byte for byte the day the planner built before the selection phase existed.
  const plain = plan(unflagged(wants), waits, hoursTo('10:30'))
  expect(order(plain.items)).toEqual(order(p.items))
  expect(plain.spilled).toEqual(p.spilled)
})

test('a joint pick that could never fit does not cost the day its one-person rides', () => {
  // 90 minutes of queue in a 60 minute day: no amount of giving up makes it fit.
  const p = plan([want('mutual', true), want('solo', false)], { mutual: 90, solo: 30 }, hoursTo('10:00'))
  expect(order(p.items)).toEqual(['solo'])
  expect(spill(p)).toEqual(['mutual'])
})

test('with every want flagged there is nothing to give up and the day is the plain one', () => {
  const all = [want('solo', true), want('mutual', true)]
  const p = plan(all, TIGHT, hoursTo('10:00'))
  expect(order(p.items)).toEqual(order(plan(unflagged(all), TIGHT, hoursTo('10:00')).items))
  expect(order(p.items)).toEqual(['solo'])
  expect(spill(p)).toEqual(['mutual'])
})

test('two joint picks and one one-person pick: the one-person pick is what goes', () => {
  // 100 minutes. Straight through, `solo` (60) takes the front and only `m2` (20) follows it.
  const wants = [want('solo', false), want('m1', true), want('m2', true)]
  const p = plan(wants, { solo: 60, m1: 50, m2: 20 }, hoursTo('10:40'))
  expect(order(p.items)).toEqual(['m1', 'm2'])
  expect(spill(p)).toEqual(['solo'])
})
