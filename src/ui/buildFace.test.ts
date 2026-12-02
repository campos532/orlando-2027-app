import { expect, test } from 'vitest'
import { buildFace, completedBefore, locate, type FaceInput } from './buildFace'
import type { Anchor, Attraction, LatLon } from '../domain/types'

const USF: LatLon = { lat: 28.4722, lon: -81.4678 }
const EPIC: LatLon = { lat: 28.355, lon: -81.444 } // ~13 km from USF
const ride = (id: string, name: string, parkId: 'usf' | 'epic', at: LatLon, dlat = 0): Attraction =>
  ({ id, name, parkId, kind: 'ATTRACTION', lat: at.lat + dlat, lon: at.lon })
const U1 = ride('u1', 'Hulk Coaster', 'usf', USF)
const U2 = ride('u2', 'Rip Ride Rockit', 'usf', USF, 0.001)
const E1 = ride('e1', 'Mine-Cart Madness', 'epic', EPIC)
const CATALOGUE = [U1, U2, E1]
const near = (p: LatLon): LatLon => ({ lat: p.lat + 0.0005, lon: p.lon })

const DATE = '2027-06-08' // usf then epic
const NOW = '2027-06-08T16:00:00Z' // 12:00 in Orlando
const transfer = (over: Partial<Anchor> = {}): Anchor => ({
  id: 't', kind: 'transfer', label: 'Transfer to Epic Universe', parkId: 'epic',
  start: '2027-06-08T15:00:00Z', end: '2027-06-08T15:30:00Z', ...over,
})

const input = (o: Partial<FaceInput> = {}): FaceInput => ({
  date: DATE, nowIso: NOW, parkIds: ['usf', 'epic'], catalogue: CATALOGUE, here: null, previousPark: null, lives: {}, averages: {},
  favourites: ['u1', 'u2', 'e1'], completedEarlier: {}, completed: [], skipped: [], spent: [], observed: {}, anchors: [],
  isOneShotMuted: () => false, isSwapMuted: () => false, ...o,
})

test('after a transfer was due, still standing in the first park: the rides around you are shown, not dropped', () => {
  const d = buildFace(input({ favourites: ['u1', 'u2'], anchors: [transfer()], here: near(USF) }))
  expect(d.face).not.toBeNull()
  expect(d.face!.kind).toBe('ride')
  expect(d.empty).toBeNull()
  expect(d.toGo).toBe(2)
})

test('after a transfer, position unknown, rides left only in the earlier park: never "all done"', () => {
  const d = buildFace(input({ favourites: ['u1', 'u2'], anchors: [transfer()], here: null }))
  expect(d.face).toBeNull()
  // Everything left is in the park the plan no longer covers: its own state, not "nothing fits".
  expect(d.empty).toBe('all-elsewhere')
  expect(d.toGo).toBe(2)
  const left = d.rows.filter(r => r.muted).map(r => r.name).sort()
  expect(left).toEqual(['Hulk Coaster', 'Rip Ride Rockit'])
})

test('after a transfer, standing in the second park: plan from there, earlier-park rides stay visible and counted', () => {
  const d = buildFace(input({ favourites: ['u1', 'e1'], anchors: [transfer()], here: near(EPIC) }))
  expect(d.face?.kind === 'ride' && d.face.attractionId).toBe('e1')
  expect(d.toGo).toBe(2)
  expect(d.rows).toContainEqual(expect.objectContaining({ name: 'Hulk Coaster', muted: true }))
})

test('after a transfer, position unknown, rides in the destination: the plan starts at the destination', () => {
  const d = buildFace(input({ favourites: ['e1'], anchors: [transfer()] }))
  expect(d.face?.kind === 'ride' && d.face.attractionId).toBe('e1')
})

test('a transfer still ahead does not move the plan', () => {
  const d = buildFace(input({ favourites: ['u1', 'e1'], anchors: [transfer({ start: '2027-06-08T18:00:00Z', end: '2027-06-08T18:30:00Z' })] }))
  expect(d.face?.kind === 'ride' && d.face.attractionId).toBe('u1')
})

test('"all done" needs every favourite completed or skipped, wherever it is', () => {
  const d = buildFace(input({ completed: ['u1', 'e1'], skipped: ['u2'] }))
  expect(d.face).toBeNull()
  expect(d.empty).toBe('all-done')
  expect(d.toGo).toBe(0)
  expect(d.doneCount).toBe(2)
})

test('nothing favourited for the day is its own state', () => {
  expect(buildFace(input({ favourites: ['elsewhere'] })).empty).toBe('nothing-favourited')
})

test('a malformed anchor is ignored instead of throwing', () => {
  const bad: Anchor = { id: 'x', kind: 'custom', label: 'Typo', start: 'noon', parkId: 'usf' }
  expect(() => buildFace(input({ anchors: [bad, transfer({ start: 'later' })] }))).not.toThrow()
  const d = buildFace(input({ anchors: [bad] }))
  expect(d.rows.some(r => r.name === 'Typo')).toBe(false)
})

// --- favourited shows and character meets ------------------------------------------------------

const MEET: Attraction = { id: 'm1', name: 'Meet Donkey Kong', parkId: 'usf', kind: 'SHOW', lat: USF.lat, lon: USF.lon }
const SHOW: Attraction = { id: 's1', name: 'Horror Make-Up Show', parkId: 'usf', kind: 'SHOW', lat: USF.lat, lon: USF.lon }
const DINER: Attraction = { id: 'f1', name: 'Leaky Cauldron', parkId: 'usf', kind: 'RESTAURANT', lat: USF.lat, lon: USF.lon }

const liveWith = (showtimes: Array<{ attractionId: string; start: string; end?: string }>) => ({
  usf: { waits: [], showtimes: showtimes.map(s => ({ ...s, label: 'Performance' })), fetchedAt: NOW, stale: false },
})

test('a favourited character meet with a posted time is pinned into the plan at that time', () => {
  const d = buildFace(input({
    parkIds: ['usf'], catalogue: [U1, MEET], favourites: ['u1', 'm1'],
    lives: liveWith([{ attractionId: 'm1', start: '2027-06-08T18:00:00Z' }]),
  }))
  const pinned = d.plan.items.filter(i => i.type === 'anchor').map(i => i.type === 'anchor' ? i.anchor : null!)
  expect(pinned.map(a => a.label)).toContain('Meet Donkey Kong')
  const meet = pinned.find(a => a.attractionId === 'm1')!
  expect(meet.kind).toBe('meet')
  expect(meet.start).toBe('2027-06-08T18:00:00Z')
  // The feed gave no end, so the meet still blocks the day rather than costing nothing.
  expect(meet.end).toBe('2027-06-08T18:20:00.000Z')
  expect(meet.lat).toBe(USF.lat)
})

test('a favourited show is a show anchor, and its declared end is kept', () => {
  const d = buildFace(input({
    parkIds: ['usf'], catalogue: [SHOW], favourites: ['s1'],
    lives: liveWith([{ attractionId: 's1', start: '2027-06-08T18:00:00Z', end: '2027-06-08T18:45:00Z' }]),
  }))
  const a = d.plan.items.flatMap(i => i.type === 'anchor' ? [i.anchor] : [])[0]
  expect(a.kind).toBe('show')
  expect(a.end).toBe('2027-06-08T18:45:00Z')
})

test('only the NEXT performance still to come is pinned, never every showtime', () => {
  const d = buildFace(input({
    parkIds: ['usf'], catalogue: [MEET], favourites: ['m1'],
    lives: liveWith([
      { attractionId: 'm1', start: '2027-06-08T14:00:00Z' }, // over: now is 16:00Z
      { attractionId: 'm1', start: '2027-06-08T18:00:00Z' },
      { attractionId: 'm1', start: '2027-06-08T20:00:00Z' },
    ]),
  }))
  const pinned = d.plan.items.flatMap(i => i.type === 'anchor' ? [i.anchor] : [])
  expect(pinned).toHaveLength(1)
  expect(pinned[0].start).toBe('2027-06-08T18:00:00Z')
})

test('a pinned meet takes the NEXT UP card when it is the next thing', () => {
  const d = buildFace(input({
    parkIds: ['usf'], catalogue: [MEET], favourites: ['m1'],
    lives: liveWith([{ attractionId: 'm1', start: '2027-06-08T18:00:00Z' }]),
  }))
  expect(d.face?.kind).toBe('anchor')
  expect(d.face?.kind === 'anchor' && d.face.anchor.attractionId).toBe('m1')
})

test('a favourited meet counts as still to do, and ticking it off completes it', () => {
  const withTimes = { parkIds: ['usf'] as const, catalogue: [MEET], favourites: ['m1'], lives: liveWith([{ attractionId: 'm1', start: '2027-06-08T18:00:00Z' }]) }
  expect(buildFace(input({ ...withTimes, parkIds: ['usf'] })).toGo).toBe(1)
  const done = buildFace(input({ ...withTimes, parkIds: ['usf'], completed: ['m1'] }))
  expect(done.toGo).toBe(0)
  expect(done.doneCount).toBe(1)
  expect(done.empty).toBe('all-done')
  expect(done.plan.items).toHaveLength(0)
})

test('a starred meet with no posted times is named, not silently dropped, and never reads as "all done"', () => {
  const d = buildFace(input({ parkIds: ['usf'], catalogue: [MEET], favourites: ['m1'], lives: {} }))
  expect(d.empty).not.toBe('all-done')
  expect(d.toGo).toBe(1)
  expect(d.unplanned).toEqual([{ id: 'm1', name: 'Meet Donkey Kong', reason: 'no-times' }])
  expect(d.rows).toContainEqual(expect.objectContaining({ name: 'Meet Donkey Kong', right: 'no times posted', muted: true }))
})

test('a performance already over is not pinned and does not count as a posted time', () => {
  const d = buildFace(input({
    parkIds: ['usf'], catalogue: [MEET], favourites: ['m1'],
    lives: liveWith([{ attractionId: 'm1', start: '2027-06-08T14:00:00Z' }]),
  }))
  expect(d.plan.items).toHaveLength(0)
  expect(d.unplanned.map(u => u.id)).toEqual(['m1'])
})

test('a favourited restaurant is surfaced as needing a booking time, and does not block "all done"', () => {
  const d = buildFace(input({ parkIds: ['usf'], catalogue: [U1, DINER], favourites: ['u1', 'f1'], completed: ['u1'] }))
  expect(d.unplanned).toEqual([{ id: 'f1', name: 'Leaky Cauldron', reason: 'book-it' }])
  expect(d.empty).toBe('all-done')
  expect(d.rows).toContainEqual(expect.objectContaining({ name: 'Leaky Cauldron', right: 'add a booking time' }))
})

test('a favourited show in the park the plan has left is listed as still to do elsewhere', () => {
  const d = buildFace(input({
    favourites: ['m1', 'e1'], catalogue: [MEET, E1], anchors: [transfer()], here: near(EPIC),
    lives: liveWith([{ attractionId: 'm1', start: '2027-06-08T18:00:00Z' }]),
  }))
  expect(d.elsewhere.map(a => a.id)).toEqual(['m1'])
  expect(d.plan.items.some(i => i.type === 'anchor' && i.anchor.attractionId === 'm1')).toBe(false)
})

// --- Early Park Admission is this party's entitlement, not the park's opening ------------------

test('a Disney day on the Sheraton stay plans from the public gate, not the published early hour', () => {
  const ak: Attraction = { id: 'a1', name: 'Flight of Passage', parkId: 'animalkingdom', kind: 'ATTRACTION', lat: 28.355, lon: -81.59 }
  const hours = { animalkingdom: { date: '2027-06-18', opening: '2027-06-18T13:00:00Z', closing: '2027-06-19T01:00:00Z', earlyEntryOpening: '2027-06-18T12:30:00Z' } }
  const dayAt = (date: string) => buildFace(input({
    date, nowIso: `${date}T10:00:00Z`, parkIds: ['animalkingdom'], catalogue: [ak], favourites: ['a1'], hours: { ...hours, animalkingdom: { ...hours.animalkingdom, date } },
  }))
  // 18 June: Sheraton Suites Orlando Airport, so Disney's Early Theme Park Entry is not theirs.
  const first = dayAt('2027-06-18').plan.items[0]
  expect(first.type === 'flow' && first.flow.plannedStart).toBe('2027-06-18T13:00:00.000Z')
})

test('a Universal day on an on-site stay still opens on Early Park Admission', () => {
  const hours = { epic: { date: DATE, opening: '2027-06-08T13:00:00Z', closing: '2027-06-09T01:00:00Z', earlyEntryOpening: '2027-06-08T11:00:00Z' } }
  const d = buildFace(input({
    date: DATE, nowIso: '2027-06-08T10:00:00Z', parkIds: ['epic'], catalogue: [E1], favourites: ['e1'], hours,
  }))
  const first = d.plan.items[0]
  // 8 June: Cabana Bay, a Universal on-site stay.
  expect(first.type === 'flow' && first.flow.plannedStart).toBe('2027-06-08T11:00:00.000Z')
})

// --- progress carried between two days at the same park ----------------------------------------

test('completedBefore takes the latest earlier date and ignores today and later', () => {
  const completed = { '2027-06-07': ['u1', 'u2'], '2027-06-08': ['u1'], '2027-06-09': ['e1'] }
  expect(completedBefore(completed, '2027-06-09')).toEqual({ u1: '2027-06-08', u2: '2027-06-07' })
  expect(completedBefore(completed, '2027-06-07')).toEqual({})
})

test('a ride done on an earlier day at the same park is not re-planned, and is named with its date', () => {
  const d = buildFace(input({
    date: '2027-06-08', parkIds: ['usf'], catalogue: [U1, U2], favourites: ['u1', 'u2'],
    completedEarlier: { u1: '2027-06-07' },
  }))
  expect(d.carried).toEqual([{ id: 'u1', name: 'Hulk Coaster', date: '2027-06-07' }])
  expect(d.plan.items.some(i => i.type === 'flow' && i.flow.attractionId === 'u1')).toBe(false)
  expect(d.plan.spilled.some(f => f.attractionId === 'u1')).toBe(false)
  expect(d.toGo).toBe(1)
  // and the one they have not done is still planned
  expect(d.face?.kind === 'ride' && d.face.attractionId).toBe('u2')
})

test('on an unlimited-Express day re-riding is the point, so nothing is carried over', () => {
  // 11 June: Royal Pacific Express, unlimited at USF and IOA.
  const d = buildFace(input({
    date: '2027-06-11', nowIso: '2027-06-11T16:00:00Z', parkIds: ['usf'], catalogue: [U1],
    favourites: ['u1'], completedEarlier: { u1: '2027-06-10' },
  }))
  expect(d.carried).toEqual([])
  expect(d.plan.items.some(i => i.type === 'flow' && i.flow.attractionId === 'u1')).toBe(true)
})

test('a ride ticked off again today counts as today, not as carried over', () => {
  const d = buildFace(input({
    date: '2027-06-08', parkIds: ['usf'], catalogue: [U1], favourites: ['u1'],
    completed: ['u1'], completedEarlier: { u1: '2027-06-07' },
  }))
  expect(d.carried).toEqual([])
  expect(d.doneCount).toBe(1)
})

// --- which park they are standing in must not flip while they stand still ----------------------

// USF and Islands of Adventure share a boundary. Two attractions ~600 m apart across it: anywhere in
// the middle stretch the two parks are within the 300 m margin of each other, which is the wobble band.
const SEAM = { lat: 28.4722, lon: -81.4678 }
const USF_EDGE: Attraction = { id: 'usfedge', name: 'Rockit', parkId: 'usf', kind: 'ATTRACTION', lat: SEAM.lat, lon: SEAM.lon }
const IOA_EDGE: Attraction = { id: 'ioaedge', name: 'Hulk', parkId: 'ioa', kind: 'ATTRACTION', lat: SEAM.lat + 0.0054, lon: SEAM.lon }
const SEAM_CATALOGUE = [USF_EDGE, IOA_EDGE]
/** 0 is standing on the USF attraction, 1 on the IOA one. */
const between = (f: number): LatLon => ({ lat: SEAM.lat + 0.0054 * f, lon: SEAM.lon })

test('with nothing decided yet, the nearest park wins', () => {
  expect(locate(between(0.1), SEAM_CATALOGUE, null)).toEqual({ kind: 'in', parkId: 'usf' })
  expect(locate(between(0.9), SEAM_CATALOGUE, null)).toEqual({ kind: 'in', parkId: 'ioa' })
  // Inside the margin band with nothing decided: the nearest still wins, there is nothing to keep.
  expect(locate(between(0.6), SEAM_CATALOGUE, null)).toEqual({ kind: 'in', parkId: 'ioa' })
})

test('a wobble across a shared boundary keeps the park already decided', () => {
  // Nearer to IOA now, but by well under the 300 m margin, so USF stands.
  expect(locate(between(0.6), SEAM_CATALOGUE, 'usf')).toEqual({ kind: 'in', parkId: 'usf' })
  expect(locate(between(0.4), SEAM_CATALOGUE, 'ioa')).toEqual({ kind: 'in', parkId: 'ioa' })
})

test('a real move beyond the margin does change the park', () => {
  expect(locate(between(0.9), SEAM_CATALOGUE, 'usf')).toEqual({ kind: 'in', parkId: 'ioa' })
  expect(locate(between(0.1), SEAM_CATALOGUE, 'ioa')).toEqual({ kind: 'in', parkId: 'usf' })
})

test('a park they are nowhere near never wins a tie between two others', () => {
  const far: Attraction = { id: 'far', name: 'Mine-Cart', parkId: 'epic', kind: 'ATTRACTION', lat: 28.355, lon: -81.444 }
  expect(locate(between(0.6), [...SEAM_CATALOGUE, far], 'epic')).toEqual({ kind: 'in', parkId: 'ioa' })
})

test('outside every park is "away" and no remembered park overrides it', () => {
  expect(locate({ lat: 29.5, lon: -82.5 }, SEAM_CATALOGUE, 'usf')).toEqual({ kind: 'away' })
  expect(locate(null, SEAM_CATALOGUE, 'usf')).toEqual({ kind: 'unknown' })
})

test('a wobble at the seam does not rearrange the day around a transfer that did not happen', () => {
  const day = { date: '2027-06-10', nowIso: '2027-06-10T16:00:00Z',
    catalogue: SEAM_CATALOGUE, favourites: ['usfedge', 'ioaedge'] }
  const settled = buildFace(input({ ...day, parkIds: ['usf', 'ioa'], here: between(0.1), previousPark: null }))
  expect(settled.where).toEqual({ kind: 'in', parkId: 'usf' })
  expect(settled.elsewhere).toEqual([])

  // The next fix lands the far side of the midpoint. Nothing has really changed.
  const wobbled = buildFace(input({ ...day, parkIds: ['usf', 'ioa'], here: between(0.6), previousPark: 'usf' }))
  expect(wobbled.where).toEqual({ kind: 'in', parkId: 'usf' })
  // Without hysteresis this starts the plan at IOA and pushes the USF favourite into "elsewhere".
  expect(wobbled.elsewhere).toEqual([])
  expect(buildFace(input({ ...day, parkIds: ['usf', 'ioa'], here: between(0.6), previousPark: null })).elsewhere
    .map(a => a.id)).toEqual(['usfedge'])
})

// --- a "swap" to the ride the plan was sending them to anyway ----------------------------------

// Waiting at the gate before opening: the plan's first ride starts at 09:00 local, which is still
// ahead of now, so it IS a swap candidate. This is the case the guard is for.
const GATE = '2027-06-08T12:00:00Z' // 08:00 in Orlando; the fallback opening is 09:00
const gateLive = (waits: Array<[string, number]>) => ({
  usf: { waits: waits.map(([attractionId, waitMinutes]) => ({ attractionId, waitMinutes, isOpen: true, updatedAt: GATE })),
    showtimes: [], fetchedAt: GATE, stale: false },
})
const flat24 = (m: Record<string, number>) =>
  Object.fromEntries(Object.entries(m).map(([id, v]) => [id, { hours: Array(24).fill(v), samples: 9 }]))

test('the card does not propose swapping to the ride it was about to send them to', () => {
  const d = buildFace(input({ nowIso: GATE, parkIds: ['usf'], catalogue: [U1, U2], favourites: ['u1', 'u2'],
    here: near(USF), lives: gateLive([['u1', 2], ['u2', 60]]), averages: flat24({ u1: 60, u2: 60 }) }))
  // u1 is both the obvious bargain and the plan's very next item: the right ride, told plainly, with
  // no "pulled forward from" copy about the slot it is already standing in.
  expect(d.plan.items[0].type === 'flow' && d.plan.items[0].flow.attractionId).toBe('u1')
  expect(d.face?.kind === 'ride' && d.face.attractionId).toBe('u1')
  expect(d.face?.kind === 'ride' && d.face.swap).toBeNull()
})

test('a real detour to a LATER planned ride is still proposed as a swap', () => {
  // u2 is planned second but its queue has collapsed: that is a genuine pull-forward.
  const d = buildFace(input({ nowIso: GATE, parkIds: ['usf'], catalogue: [U1, U2], favourites: ['u1', 'u2'],
    here: near(USF), lives: gateLive([['u1', 60], ['u2', 2]]), averages: flat24({ u1: 70, u2: 60 }) }))
  expect(d.plan.items[0].type === 'flow' && d.plan.items[0].flow.attractionId).toBe('u1')
  expect(d.face?.kind === 'ride' && d.face.attractionId).toBe('u2')
  expect(d.face?.kind === 'ride' && d.face.swap).not.toBeNull()
})

// --- a show is only pinned in the park the plan is actually in --------------------------------

const EPIC_SHOW: Attraction = { id: 's2', name: 'Monsters Unchained', parkId: 'epic', kind: 'SHOW', lat: EPIC.lat, lon: EPIC.lon }
const epicShowAt = (start: string) => ({
  epic: { waits: [], showtimes: [{ attractionId: 's2', start, label: 'Performance' }], fetchedAt: NOW, stale: false },
})

test("a starred show in the day's SECOND park is not pinned while the plan is still in the first", () => {
  // 8 June is USF then Epic, and the planner only transfers once USF runs out of wants. Pinned at its
  // own time, an Epic show would sit between two USF rides with no transfer drawn to reach it — a
  // commitment they cannot keep. It is named instead, and goes on the clock when the plan gets there.
  const d = buildFace(input({
    favourites: ['u1', 's2'], catalogue: [U1, EPIC_SHOW], lives: epicShowAt('2027-06-08T17:00:00Z'),
  }))
  expect(d.plan.items.some(i => i.type === 'anchor' && i.anchor.attractionId === 's2')).toBe(false)
  expect(d.unplanned).toEqual([{ id: 's2', name: 'Monsters Unchained', reason: 'other-park' }])
  expect(d.rows).toContainEqual(expect.objectContaining({ name: 'Monsters Unchained', right: 'in the next park', muted: true }))
  expect(d.toGo).toBe(2)
})

test('standing in that park, the same show is pinned at its posted time', () => {
  const d = buildFace(input({
    favourites: ['e1', 's2'], catalogue: [E1, EPIC_SHOW], here: near(EPIC), lives: epicShowAt('2027-06-08T17:00:00Z'),
  }))
  expect(d.plan.items.some(i => i.type === 'anchor' && i.anchor.attractionId === 's2')).toBe(true)
  expect(d.unplanned).toEqual([])
})

// --- a detour may not cost them the thing they pinned -----------------------------------------

const swapDay = (meetStart: string) => input({
  parkIds: ['usf'], catalogue: [U1, U2, MEET], favourites: ['u1', 'u2', 'm1'], here: near(USF),
  averages: { u1: { hours: Array.from({ length: 24 }, () => 40), samples: 9 }, u2: { hours: Array.from({ length: 24 }, () => 40), samples: 9 } },
  lives: {
    usf: {
      waits: [{ attractionId: 'u1', waitMinutes: 40, isOpen: true, updatedAt: NOW },
        { attractionId: 'u2', waitMinutes: 2, isOpen: true, updatedAt: NOW }],
      showtimes: [{ attractionId: 'm1', start: meetStart, label: 'Performance' }], fetchedAt: NOW, stale: false,
    },
  },
})

test('a two-minute queue does not pull them off a character meet five minutes away', () => {
  // The meet is the next plan item, so there is no next-ride id to compare against: without checking
  // that the detour is over in time, a swap card reads "DO THIS NEXT" and the meet drops down the list.
  const d = buildFace(swapDay('2027-06-08T16:05:00Z'))
  expect(d.face?.kind).toBe('anchor')
  expect(d.face?.kind === 'anchor' && d.face.anchor.attractionId).toBe('m1')
})

test('the same detour is offered when the meet is an hour off and it comfortably fits', () => {
  const d = buildFace(swapDay('2027-06-08T17:00:00Z'))
  expect(d.face?.kind === 'ride' && d.face.attractionId).toBe('u2')
  expect(d.face?.kind === 'ride' && d.face.swap).not.toBeNull()
})

// --- a prompt that cannot be answered is a nag -------------------------------------------------

test("a restaurant whose booking is on the day stops asking for one", () => {
  const booked: Anchor = { id: 'dining:1', kind: 'dining', label: 'Leaky Cauldron', parkId: 'usf',
    start: '2027-06-08T22:00:00Z', end: '2027-06-08T23:30:00Z', attractionId: 'f1' }
  const day = { parkIds: ['usf' as const], catalogue: [U1, DINER], favourites: ['u1', 'f1'], completed: ['u1'] }
  const d = buildFace(input({ ...day, anchors: [booked] }))
  expect(d.unplanned).toEqual([])
  expect(d.rows.some(r => r.right === 'add a booking time')).toBe(false)
  // A booking for somewhere else on the same day is not an answer to this prompt.
  const other = buildFace(input({ ...day, anchors: [{ ...booked, attractionId: 'f9' }] }))
  expect(other.unplanned).toEqual([{ id: 'f1', name: 'Leaky Cauldron', reason: 'book-it' }])
})

test("after the last performance the show says its times are past, not that none were posted", () => {
  const over = buildFace(input({
    parkIds: ['usf'], catalogue: [MEET], favourites: ['m1'],
    lives: liveWith([{ attractionId: 'm1', start: '2027-06-08T14:00:00Z' }]),
  }))
  expect(over.unplanned).toEqual([{ id: 'm1', name: 'Meet Donkey Kong', reason: 'over' }])
  expect(over.rows).toContainEqual(expect.objectContaining({ name: 'Meet Donkey Kong', right: 'times are past' }))
  // Nothing published at all is a different fact and keeps its own words.
  const silent = buildFace(input({ parkIds: ['usf'], catalogue: [MEET], favourites: ['m1'], lives: liveWith([]) }))
  expect(silent.unplanned).toEqual([{ id: 'm1', name: 'Meet Donkey Kong', reason: 'no-times' }])
  // And a performance still to come is neither: it is simply not pinned yet, in the other park.
  const later = buildFace(input({
    parkIds: ['usf'], catalogue: [MEET], favourites: ['m1'],
    lives: liveWith([{ attractionId: 'm1', start: '2027-06-08T14:00:00Z' }, { attractionId: 'm1', start: '2027-06-08T23:00:00Z' }]),
  }))
  expect(later.unplanned).toEqual([])
})
