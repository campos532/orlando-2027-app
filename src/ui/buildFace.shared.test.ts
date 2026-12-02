// Two phones, two lists. The day is planned from the UNION; every row says whose pick it is; and when
// the day cannot hold everything, the one-person pick is what gives way.
import { expect, test } from 'vitest'
import { markFor } from './attribution'
import { buildFace, type FaceInput } from './buildFace'
import { buildTimeline, type TimelineInput } from './buildTimeline'
import type { Attraction, WaitAverages } from '../domain/types'

const EPIC = { lat: 28.4727, lon: -81.47 }
// All at one point, so no walk is ever part of the arithmetic.
const ride = (id: string, name: string): Attraction =>
  ({ id, name, parkId: 'epic', kind: 'ATTRACTION', lat: EPIC.lat, lon: EPIC.lon })
const MINE = ride('mine', 'Mine-Cart Madness')
const SHARED = ride('shared', 'Stardust Racers')
const HERS = ride('hers', 'Hiccup\'s Wing Gliders')
const CATALOGUE = [MINE, SHARED, HERS]

const DATE = '2027-06-07' // Epic Universe, one park, no pass
const flat = (m: number) => ({ hours: Array<number>(24).fill(m), samples: 10 })

const input = (o: Partial<FaceInput> = {}): FaceInput => ({
  date: DATE, nowIso: '2027-06-07T13:00:00Z', parkIds: ['epic'], catalogue: CATALOGUE, here: null, previousPark: null,
  lives: {}, averages: {}, favourites: [], completedEarlier: {}, completed: [], skipped: [], spent: [], observed: {},
  anchors: [], isOneShotMuted: () => false, isSwapMuted: () => false, ...o,
})

type Face = ReturnType<typeof buildFace>
const planned = (d: Face) => d.plan.items.flatMap(i => (i.type === 'flow' ? [i.flow.attractionId] : []))
const spilled = (d: Face) => d.plan.spilled.map(f => f.attractionId).sort()

/** Every favourite the screen shows, with its mark: the one on the card, and every row under it. */
function marks(d: Face): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  if (d.face?.kind === 'ride') out[d.byId.get(d.face.attractionId)!.name] = markFor(d.face.attractionId, d.whose)
  for (const r of d.rows) out[r.name] = r.mark
  return out
}

// --- the planning set is the union --------------------------------------------------------------

test('a ride only she starred is planned, and counted in "to go"', () => {
  const d = buildFace(input({ favourites: ['mine'], theirFavourites: ['hers'] }))
  expect(planned(d).sort()).toEqual(['hers', 'mine'])
  expect(d.toGo).toBe(2)
  expect(d.empty).toBeNull()
})

test('with nothing imported the day is exactly the owner\'s own list', () => {
  const d = buildFace(input({ favourites: ['mine'] }))
  expect(planned(d)).toEqual(['mine'])
  expect(d.toGo).toBe(1)
})

test('an imported list and no stars of your own still builds a day', () => {
  const d = buildFace(input({ favourites: [], theirFavourites: ['hers', 'shared'] }))
  expect(planned(d).sort()).toEqual(['hers', 'shared'])
  expect(d.empty).toBeNull()
})

test('un-starring a shared pick leaves it in the plan, now hers alone', () => {
  const both = buildFace(input({ favourites: ['shared'], theirFavourites: ['shared'] }))
  expect(both.whose.mine.has('shared')).toBe(true)
  expect(markFor('shared', both.whose)).toBe('both')

  // The same day once the owner has un-starred it: the store never touched `theirFavourites`.
  const hersNow = buildFace(input({ favourites: [], theirFavourites: ['shared'] }))
  expect(planned(hersNow)).toEqual(['shared'])
  expect(markFor('shared', hersNow.whose)).toBe('theirs')
})

test('an imported pick the owner does not want is dropped by the ordinary skip', () => {
  const d = buildFace(input({ favourites: ['mine'], theirFavourites: ['hers'], skipped: ['hers'] }))
  expect(planned(d)).toEqual(['mine'])
  expect(d.toGo).toBe(1)
})

// --- attribution --------------------------------------------------------------------------------

test('each favourite on the screen says which of the three states it is in', () => {
  const d = buildFace(input({ favourites: ['mine', 'shared'], theirFavourites: ['shared', 'hers'] }))
  expect(marks(d)).toEqual({
    'Mine-Cart Madness': 'mine', 'Stardust Racers': 'both', 'Hiccup\'s Wing Gliders': 'theirs',
  })
})

test('with nothing imported nothing is marked at all', () => {
  const d = buildFace(input({ favourites: ['mine', 'shared', 'hers'] }))
  expect(Object.values(marks(d))).toEqual([null, null, null])
})

test('a spilled row carries its mark, so "won\'t fit" says whose pick missed out', () => {
  const d = buildFace(input({
    favourites: ['mine'], theirFavourites: ['hers'],
    nowIso: '2027-06-08T01:20:00Z', // 21:20 in Orlando: 40 minutes before the fallback close
    averages: { mine: flat(60), hers: flat(10) } as WaitAverages,
  }))
  expect(d.rows.filter(r => r.right === "won't fit").map(r => [r.name, r.mark]))
    .toEqual([['Mine-Cart Madness', 'mine']])
})

// --- selection, through the real screen -----------------------------------------------------------

// 21:00 in Orlando, one hour before the 22:00 fallback close. `mine` costs 50 + 10 = 60 minutes and
// `shared` 20 + 10 = 30: either fits alone, the pair never does.
const LAST_HOUR = '2027-06-08T01:00:00Z'
const TIGHT = { mine: flat(50), shared: flat(20) } as WaitAverages

test('on a day that cannot hold both, the one they both want is what survives', () => {
  const d = buildFace(input({
    favourites: ['mine', 'shared'], theirFavourites: ['shared'], nowIso: LAST_HOUR, averages: TIGHT,
  }))
  expect(planned(d)).toEqual(['shared'])
  expect(spilled(d)).toEqual(['mine'])
})

test('the same day with nothing imported keeps the longer queue and spills the other', () => {
  // The trade, stated. Nothing vanishes either way — the spill list names it.
  const d = buildFace(input({ favourites: ['mine', 'shared'], nowIso: LAST_HOUR, averages: TIGHT }))
  expect(planned(d)).toEqual(['mine'])
  expect(spilled(d)).toEqual(['shared'])
})

// --- the timeline ---------------------------------------------------------------------------------

const timeline = (o: Partial<TimelineInput> = {}) => buildTimeline({ ...input(o), completions: {}, ...o })

test('the timeline marks the day\'s rides and the dropped ones', () => {
  const t = timeline({ favourites: ['mine', 'shared'], theirFavourites: ['shared', 'hers'], skipped: ['hers'] })
  expect(t.entries.flatMap(e => (e.kind === 'flow' ? [[e.name, e.mark]] : [])).sort())
    .toEqual([['Mine-Cart Madness', 'mine'], ['Stardust Racers', 'both']])
  expect(t.entries.flatMap(e => (e.kind === 'dropped' ? [[e.name, e.mark]] : [])))
    .toEqual([['Hiccup\'s Wing Gliders', 'theirs']])
})

test('a finished ride still says whose pick it was', () => {
  const t = timeline({
    favourites: ['shared'], theirFavourites: ['shared'], completed: ['shared'],
    completions: { shared: { at: '2027-06-07T13:10:00Z', waited: 20 } },
  })
  expect(t.entries.flatMap(e => (e.kind === 'done' ? [[e.name, e.mark]] : []))).toEqual([['Stardust Racers', 'both']])
})

test('the timeline spill list carries the mark', () => {
  const t = timeline({ favourites: ['mine'], theirFavourites: ['shared'], nowIso: LAST_HOUR, averages: TIGHT })
  expect(t.spilled).toEqual([{ id: 'shared', name: 'Stardust Racers', mark: 'theirs' }])
})

test('with nothing imported the timeline marks nothing', () => {
  const t = timeline({ favourites: ['mine', 'shared'] })
  const found = t.entries.flatMap(e => (e.kind === 'now' ? [] : [e.mark]))
  expect(found.length).toBeGreaterThan(0)
  expect(found).toEqual(found.map(() => null))
})

test('the drift yardstick is built from the union, not from one person\'s list', () => {
  // Her ride is in today's park and in the plan. A baseline that left it out would be a day that was
  // never planned, and the figure would read "finished" while a ride is still to come.
  const when = { completed: ['mine'], completions: { mine: { at: '2027-06-07T13:00:00Z', waited: 30 } }, nowIso: '2027-06-07T14:30:00Z' }
  expect(timeline({ favourites: ['mine'], theirFavourites: ['hers'], ...when }).drift).toBe(50)
  expect(timeline({ favourites: ['mine'], ...when }).drift).toBeNull()
})
