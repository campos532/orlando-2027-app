import { expect, test } from 'vitest'
import { buildTimeline, type TimelineInput } from './buildTimeline'
import type { Anchor, Attraction } from '../domain/types'

const EPIC = { lat: 28.4727, lon: -81.47 }
const ride = (id: string, name: string): Attraction => ({ id, name, parkId: 'epic', kind: 'ATTRACTION', lat: EPIC.lat, lon: EPIC.lon })
const R1 = ride('r1', 'Mario Kart'), R2 = ride('r2', 'Yoshi'), R3 = ride('r3', 'Stardust'), R4 = ride('r4', 'Hiccup')

const DATE = '2027-06-07'
// No averages: every ride is the 30 minute wait default plus the 10 minute duration default, no walk.
// Baseline from 09:00 Orlando (13:00Z): r1 13:00, r2 13:40, r3 14:20, r4 15:00.
const input = (o: Partial<TimelineInput> = {}): TimelineInput => ({
  date: DATE, nowIso: '2027-06-07T14:10:00Z', parkIds: ['epic'], catalogue: [R1, R2, R3, R4], here: null, previousPark: null, lives: {}, averages: {},
  favourites: ['r1', 'r2', 'r3', 'r4'], completedEarlier: {}, completed: ['r1'], skipped: [], spent: [], observed: {}, anchors: [],
  completions: { r1: { at: '2027-06-07T13:40:00Z', waited: 20 } },
  isOneShotMuted: () => false, isSwapMuted: () => false, ...o,
})
const names = (t: ReturnType<typeof buildTimeline>) => t.entries.map(e => e.kind === 'now' ? 'NOW' : e.name)

test('drift is measured against the schedule the day started with, not a plan rebuilt from now', () => {
  // A tick means "I have just joined this queue". r1 was due at 13:00Z and they joined it at 13:40Z,
  // so they are 40 minutes late to start it; the 30 minutes they have since spent queueing are the
  // plan's own 35, not lateness, and the figure holds at 40 for as long as they are in it.
  expect(buildTimeline(input()).drift).toBe(40)
  // Once that item has run longer than the plan gave it (40 minutes), the clock resumes against r2.
  expect(buildTimeline(input({ nowIso: '2027-06-07T14:25:00Z' })).drift).toBe(45)
  // A tick that has not happened yet cannot put them mid-item: r2 was due at 13:40Z.
  expect(buildTimeline(input({ nowIso: '2027-06-07T13:20:00Z' })).drift).toBe(-20)
})

test('the figure does not jump a whole ride the instant they tap "In the queue"', () => {
  // Exactly on plan all the way: joined r1 at its own 13:00Z slot, and it is 10 minutes later.
  const onTime = { completed: ['r1'], completions: { r1: { at: '2027-06-07T13:00:00Z', waited: 30 } } }
  expect(buildTimeline(input({ ...onTime, nowIso: '2027-06-07T13:00:00Z' })).drift).toBe(0)
  expect(buildTimeline(input({ ...onTime, nowIso: '2027-06-07T13:10:00Z' })).drift).toBe(0)
  expect(buildTimeline(input({ ...onTime, nowIso: '2027-06-07T13:39:00Z' })).drift).toBe(0)
  // ...and the hand-over to the next slot is smooth, not a swing back from "40 ahead".
  expect(buildTimeline(input({ ...onTime, nowIso: '2027-06-07T13:40:00Z' })).drift).toBe(0)
  expect(buildTimeline(input({ ...onTime, nowIso: '2027-06-07T13:50:00Z' })).drift).toBe(10)
})

test('with no record of when a ride was ticked off, the plain count formula still answers', () => {
  // r1 done, no completions entry: nothing says they are mid-item, so the yardstick is the next slot.
  expect(buildTimeline(input({ completions: {} })).drift).toBe(30)
})

test('drift is by count: rides done in a different order than the plan do not make the day look late', () => {
  // r3 and r4 started on pace, r1 and r2 not: two things started, so the plan's third slot (14:20Z) is
  // the yardstick, and at 14:20 the day is exactly on time whichever two rides those were.
  const t = buildTimeline(input({ completed: ['r3', 'r4'], completions: {}, nowIso: '2027-06-07T14:20:00Z' }))
  expect(t.drift).toBe(0)
  // and one started instead of two: the second slot was 13:40Z
  expect(buildTimeline(input({ completed: ['r4'], completions: {}, nowIso: '2027-06-07T14:20:00Z' })).drift).toBe(40)
})

test('a favourite added mid-day that sorts first does not shift the figure', () => {
  // r0 would have been the 13:00 slot and pushed everything on 35 minutes. One thing started: the
  // yardstick is still the first slot, which is 13:00 either way.
  const r0 = ride('r0', 'Newly added')
  const t = buildTimeline(input({ catalogue: [r0, R1, R2, R3, R4], favourites: ['r0', 'r1', 'r2', 'r3', 'r4'] }))
  expect(t.drift).toBe(40)
  // Past the first item, where the slots do move: still the second slot, not a third shifted by r0.
  const past = { nowIso: '2027-06-07T14:25:00Z', catalogue: [r0, R1, R2, R3, R4], favourites: ['r0', 'r1', 'r2', 'r3', 'r4'] }
  expect(buildTimeline(input(past)).drift).toBe(45)
  expect(buildTimeline(input({ nowIso: past.nowIso })).drift).toBe(45)
})

test('a dropped ride neither counts as done nor holds a slot on the morning plan', () => {
  // r2 dropped: remaining slots r1 13:00, r3 13:40, r4 14:20. r1 was joined at 13:40 -> 40 late.
  expect(buildTimeline(input({ skipped: ['r2'] })).drift).toBe(40)
  // Dropping r2 removes a slot from the END of the morning plan, so the day runs out one ride sooner.
  // Four favourites, three slots, three started: nothing left to measure against.
  expect(buildTimeline(input({ skipped: ['r2'], completed: ['r1', 'r3', 'r4'], completions: {}, nowIso: '2027-06-07T15:30:00Z' })).drift).toBeNull()
  expect(buildTimeline(input({ completed: ['r1', 'r3', 'r4'], completions: {}, nowIso: '2027-06-07T15:30:00Z' })).drift).toBe(30)
})

test('a dropped ride stays on the timeline, marked', () => {
  const t = buildTimeline(input({ skipped: ['r2'] }))
  expect(t.entries.filter(e => e.kind === 'dropped').map(e => e.name)).toEqual(['Yoshi'])
  expect(t.entries.filter(e => e.kind === 'flow').map(e => e.name)).not.toContain('Yoshi')
})

test('before the day has begun there is no drift to report', () => {
  expect(buildTimeline(input({ nowIso: '2027-06-07T11:00:00Z', completed: [], completions: {} })).drift).toBeNull()
})

test('nothing left to do: no drift figure rather than "on time"', () => {
  // The one favourite was joined at 13:40 and the plan gave it 40 minutes: at 14:10 they are still
  // inside it, so the day is not over and the lateness is still worth saying.
  expect(buildTimeline(input({ favourites: ['r1'] })).drift).toBe(40)
  // Once it has run its planned course there is nothing left to be late for.
  expect(buildTimeline(input({ favourites: ['r1'], nowIso: '2027-06-07T14:25:00Z' })).drift).toBeNull()
})

test('entries run finished, now-line, upcoming', () => {
  const t = buildTimeline(input())
  expect(names(t)).toEqual(['Mario Kart', 'NOW', 'Yoshi', 'Stardust', 'Hiccup'])
})

test('a finished ride carries when (park-local) and the wait it was ticked at', () => {
  const done = buildTimeline(input()).entries[0]
  expect(done).toMatchObject({ kind: 'done', time: '09:40', waited: 20 })
})

test('a finished ride with no record is still listed, with neither time nor wait', () => {
  const done = buildTimeline(input({ completions: {} })).entries[0]
  expect(done).toMatchObject({ kind: 'done', name: 'Mario Kart', time: null, waited: null })
})

test('a PAST anchor stays on the timeline, before the now-line, in time order with finished rides', () => {
  const lunch: Anchor = { id: 'l', kind: 'dining', label: 'Lunch', start: '2027-06-07T13:50:00Z', end: '2027-06-07T14:00:00Z', parkId: 'epic' }
  const t = buildTimeline(input({ anchors: [lunch] }))
  expect(names(t)).toEqual(['Mario Kart', 'Lunch', 'NOW', 'Yoshi', 'Stardust', 'Hiccup'])
  expect(t.entries[1]).toMatchObject({ kind: 'anchor', past: true, time: '09:50' })
})

test('an anchor still ahead is fixed and carries its window', () => {
  const show: Anchor = { id: 's', kind: 'show', label: 'Dragon show', start: '2027-06-07T17:40:00Z', end: '2027-06-07T18:00:00Z', parkId: 'epic' }
  const a = buildTimeline(input({ anchors: [show] })).entries.find(e => e.kind === 'anchor')
  expect(a).toMatchObject({ kind: 'anchor', past: false, time: '13:40', until: '14:00' })
})

test('a malformed anchor is dropped, not thrown on', () => {
  const bad: Anchor = { id: 'b', kind: 'custom', label: 'Bad', start: '2027-06-07 12:00', parkId: 'epic' }
  expect(() => buildTimeline(input({ anchors: [bad] }))).not.toThrow()
})

test('what no longer fits is listed by name, and is not also on the timeline', () => {
  // 01:00Z is 21:00 in Orlando, an hour before close: one 35 minute ride fits, four do not.
  const many = ['a', 'b', 'c', 'd', 'e'].map(id => ride(id, id.toUpperCase()))
  const t = buildTimeline(input({ nowIso: '2027-06-08T01:00:00Z', catalogue: many, favourites: ['a', 'b', 'c', 'd', 'e'], completed: [], completions: {} }))
  expect(t.entries.filter(e => e.kind === 'flow').map(e => e.name)).toEqual(['A'])
  expect(t.spilled.map(s => s.name)).toEqual(['B', 'C', 'D', 'E'])
})

test('favourites in a park the plan no longer covers are reported, not dropped', () => {
  const usf: Attraction = { id: 'u', name: 'Hulk', parkId: 'usf', kind: 'ATTRACTION', lat: 28.4722, lon: -81.4678 }
  const t = buildTimeline(input({
    date: '2027-06-08', parkIds: ['usf', 'epic'], catalogue: [usf, R1], favourites: ['u', 'r1'], completed: [], completions: {},
    nowIso: '2027-06-08T20:00:00Z',
    anchors: [{ id: 't', kind: 'transfer', label: 'Transfer', parkId: 'epic', start: '2027-06-08T15:00:00Z', end: '2027-06-08T15:30:00Z' }],
  }))
  expect(t.elsewhere.map(e => e.name)).toEqual(['Hulk'])
})

test('an empty park plans no wait (0, not the 30 minute default)', () => {
  const waits = ['r1', 'r2', 'r3', 'r4'].map(attractionId => ({ attractionId, waitMinutes: 0, isOpen: true, updatedAt: '2027-06-07T14:09:00Z' }))
  const lives = { epic: { waits, showtimes: [], fetchedAt: '2027-06-07T14:09:00Z', stale: false } }
  const t = buildTimeline(input({ lives }))
  expect(t.entries.find(e => e.kind === 'flow' && e.name === 'Yoshi')).toMatchObject({ wait: 0 })
})

test('live data older than the cutoff does not shape the plan', () => {
  const waits = ['r1', 'r2', 'r3', 'r4'].map(attractionId => ({ attractionId, waitMinutes: 0, isOpen: true, updatedAt: '2027-06-07T12:00:00Z' }))
  const lives = { epic: { waits, showtimes: [], fetchedAt: '2027-06-07T12:00:00Z', stale: false } }
  expect(buildTimeline(input({ lives })).entries.find(e => e.kind === 'flow' && e.name === 'Yoshi')).toMatchObject({ wait: 30 })
})

test('a favourited character meet is drawn on the timeline at its posted time, and the morning baseline knows about it', () => {
  const meet: Attraction = { id: 'm1', name: 'Meet Donkey Kong', parkId: 'epic', kind: 'SHOW', lat: EPIC.lat, lon: EPIC.lon }
  const lives = { epic: { waits: [], showtimes: [{ attractionId: 'm1', start: '2027-06-07T14:30:00Z', label: 'Meet' }], fetchedAt: '2027-06-07T14:10:00Z', stale: false } }
  const day = { catalogue: [R1, R2, R3, R4, meet], favourites: ['r1', 'r2', 'r3', 'r4', 'm1'], completed: ['r1', 'r2'], completions: {} }
  const t = buildTimeline(input({ ...day, lives }))

  const drawn = t.entries.find(e => e.kind === 'anchor' && e.name === 'Meet Donkey Kong')
  expect(drawn).toBeDefined()
  expect(drawn!.kind === 'anchor' && drawn!.time).toBe('10:30') // 14:30Z, park-local
  expect(t.unplanned).toEqual([])

  // The morning baseline is pinned to the same meet: no ride fits the gap before 14:30, so the third
  // slot moves from 14:20 to 14:50. With two rides started that slot is the yardstick, and the same
  // day reads 40 minutes ahead instead of 10. The meet really is in the plan both screens use.
  expect(t.drift).toBe(-40)
  expect(buildTimeline(input({ ...day, lives: {} })).drift).toBe(-10)
})
test('a favourited meet with no posted times is named on the timeline instead of vanishing', () => {
  const meet: Attraction = { id: 'm1', name: 'Meet Donkey Kong', parkId: 'epic', kind: 'SHOW', lat: EPIC.lat, lon: EPIC.lon }
  const t = buildTimeline(input({ catalogue: [R1, meet], favourites: ['r1', 'm1'], completed: ['r1'] }))
  expect(t.unplanned).toEqual([{ id: 'm1', name: 'Meet Donkey Kong', reason: 'no-times', mark: null }])
  expect(t.dec.empty).not.toBe('all-done')
})

test('a ride done on an earlier day at this park is drawn as done, with the date, not as "won\'t fit"', () => {
  const t = buildTimeline(input({ completedEarlier: { r2: '2027-06-06' } }))
  const carried = t.entries.find(e => e.kind === 'carried')
  expect(carried).toBeDefined()
  expect(carried!.kind === 'carried' && carried!.name).toBe('Yoshi')
  expect(carried!.kind === 'carried' && carried!.when).toBe('6 Jun')
  expect(t.entries.filter(e => e.kind === 'flow').map(e => e.name)).not.toContain('Yoshi')
  expect(t.spilled.map(s => s.name)).not.toContain('Yoshi')
})

// --- the morning yardstick has to be the day that was actually planned -------------------------

test('the morning yardstick leaves out rides already done on an earlier day at this park', () => {
  // 8 June is "Universal Studios + remainder of Epic": the rides done on the 7th are not planned again,
  // so they are not slots either. r2 is also the day's longest queue, and the baseline ranks by wait
  // descending — keeping it would hand it the 09:00 slot and push every real ride back 100 minutes,
  // so the day would read AHEAD by an hour it never had.
  const slow = { r2: { hours: Array.from({ length: 24 }, () => 90), samples: 10 } }
  const carried = { completedEarlier: { r2: '2027-06-06' }, averages: slow, completions: {}, completed: ['r1'] }
  expect(buildTimeline(input(carried)).drift).toBe(30)
  expect(buildTimeline(input({ ...carried, completedEarlier: {} })).drift).toBe(-30)
})

test('with the carried rides out of the baseline, the day can reach its end and the figure falls silent', () => {
  // Four favourites, one carried over, the other three started: there is nothing left to be late for.
  const finished = { completedEarlier: { r2: '2027-06-06' }, completed: ['r1', 'r3', 'r4'], completions: {}, nowIso: '2027-06-07T15:30:00Z' }
  expect(buildTimeline(input(finished)).drift).toBeNull()
  // A baseline that keeps the carried ride has a fourth slot nobody can ever fill, so the now-line
  // would go on reporting lateness against it for the rest of the day.
  expect(buildTimeline(input({ ...finished, completedEarlier: {} })).drift).toBe(30)
})

test('a show already seen today does not hold a block on the morning yardstick', () => {
  // Seen at the 10:00 performance; the feed still posts the 10:00 one this evening. The live plan does
  // not pin it (it is completed), so the baseline must not pin it either.
  const meet: Attraction = { id: 'm1', name: 'Meet Donkey Kong', parkId: 'epic', kind: 'SHOW', lat: EPIC.lat, lon: EPIC.lon }
  const lives = { epic: { waits: [], showtimes: [{ attractionId: 'm1', start: '2027-06-07T14:00:00Z', label: 'Meet' }], fetchedAt: '2027-06-07T14:10:00Z', stale: false } }
  const day = { catalogue: [R1, R2, R3, meet], favourites: ['r1', 'r2', 'r3', 'm1'], completions: {}, lives }
  expect(buildTimeline(input({ ...day, completed: ['r1', 'm1'] })).drift).toBe(30)
  // Not yet seen, the same meet is a real 14:00 commitment and the second slot really does move.
  expect(buildTimeline(input({ ...day, completed: ['r1'] })).drift).toBe(-10)
})
