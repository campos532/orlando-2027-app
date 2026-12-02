import { expect, test } from 'vitest'
import { diningAnchor, moveTargets, swapChanges, togglePark } from './buildDayEditor'
import { buildDayPlan } from '../domain/planner'
import type { Attraction } from '../domain/types'

test('togglePark adds at the end (visit order) and removes in place', () => {
  expect(togglePark(['usf'], 'ioa')).toEqual(['usf', 'ioa'])
  expect(togglePark(['usf', 'ioa', 'epic'], 'ioa')).toEqual(['usf', 'epic'])
})

test('swapChanges exchanges the two days parks', () => {
  const parksOf = (d: string) => (d === 'a' ? ['animalkingdom'] : ['epcot']) as never
  expect(swapChanges('a', 'b', parksOf)).toEqual({ a: ['epcot'], b: ['animalkingdom'] })
})

const ok = (r: ReturnType<typeof diningAnchor>) => { if ('error' in r) throw new Error(r.error); return r.anchor }

test('a dining anchor is a Z instant at the park-local time', () => {
  const a = ok(diningAnchor({ date: '2027-06-08', parkId: 'usf', label: 'Mythos', time: '19:30', minutes: 90 }))
  // 19:30 EDT is 23:30Z; 90 minutes on.
  expect(a).toMatchObject({ kind: 'dining', label: 'Mythos', parkId: 'usf', start: '2027-06-08T23:30:00.000Z', end: '2027-06-09T01:00:00.000Z' })
})

test('malformed input yields an error and never throws', () => {
  const bad = (time: string, minutes = 60, label = 'x') => diningAnchor({ date: '2027-06-08', parkId: 'usf', label, time, minutes })
  expect(bad('7pm')).toEqual({ error: 'Enter the time as HH:MM, for example 19:30.' })
  expect(bad('25:00')).toEqual({ error: 'Enter the time as HH:MM, for example 19:30.' })
  expect(bad('')).toEqual({ error: 'Enter the time as HH:MM, for example 19:30.' })
  expect(bad('19:30', 0)).toEqual({ error: 'Length must be between 15 and 480 minutes.' })
  expect(bad('19:30', NaN)).toEqual({ error: 'Length must be between 15 and 480 minutes.' })
  expect(bad('19:30', 60, '   ')).toEqual({ error: 'Give the booking a name.' })
})

test('two bookings at different times are two anchors, the same time replaces', () => {
  const id = (t: string) => ok(diningAnchor({ date: '2027-06-08', parkId: 'usf', label: 'Mythos', time: t, minutes: 60 })).id
  expect(id('19:30')).not.toBe(id('12:00'))
  expect(id('19:30')).toBe(id('19:30'))
})

test('the planner pins the anchor and flows rides around it', () => {
  const anchor = ok(diningAnchor({ date: '2027-06-08', parkId: 'usf', label: 'Mythos', time: '12:00', minutes: 60 }))
  const wants: Attraction[] = ['a', 'b', 'c'].map(id => ({ id, name: id, parkId: 'usf', kind: 'ATTRACTION', lat: 28.47, lon: -81.47 }))
  const plan = buildDayPlan({ date: '2027-06-08', parkIds: ['usf'], anchors: [anchor], wants, hours: null, live: [], averages: {},
    startAt: '2027-06-08T13:00:00Z' })
  const pinned = plan.items.filter(i => i.type === 'anchor')
  expect(pinned).toHaveLength(1)
  expect(pinned[0].type === 'anchor' && pinned[0].anchor.start).toBe('2027-06-08T16:00:00.000Z')
})

test('move targets: other days whose parks include the ride park, ride not already done there', () => {
  const t = moveTargets({ from: '2027-06-10', parkId: 'usf', overrides: {}, completed: {} })
  expect(t).toEqual([
    { date: '2027-06-08', label: 'Tue 8 Jun' },
    { date: '2027-06-11', label: 'Fri 11 Jun' },
  ])
})

test('move targets honour the user\'s park changes and skip days where it is already ticked', () => {
  const overrides = { '2027-06-15': { parkIds: ['usf' as const] } }
  const t = moveTargets({ from: '2027-06-10', parkId: 'usf', overrides, completed: { '2027-06-11': ['r1'] }, attractionId: 'r1' })
  expect(t.map(x => x.date)).toEqual(['2027-06-08', '2027-06-15'])
})

test('a booking made for a favourited restaurant names it; a freehand one names nothing', () => {
  const named = diningAnchor({ date: '2027-06-08', parkId: 'usf', label: 'Leaky Cauldron', time: '18:00', minutes: 90, attractionId: 'f1' })
  expect('anchor' in named && named.anchor.attractionId).toBe('f1')
  const freehand = diningAnchor({ date: '2027-06-08', parkId: 'usf', label: 'Lunch', time: '12:00', minutes: 60 })
  expect('anchor' in freehand && freehand.anchor.attractionId).toBeUndefined()
})
