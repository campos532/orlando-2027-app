import { describe, expect, test } from 'vitest'
import { TRANSIT_MINUTES } from '../data/transit'
import { walkMinutes } from './geo'
import { buildDayPlan, type PlannerWant } from './planner'
import { atParkTime } from './time'
import type { Anchor, FlowItem, LiveWait, ParkHours, ParkId, PlanItem, WaitAverages } from './types'

const TZ = 'America/New_York'
const EPIC_DAY = '2027-06-07' // no pass
const TWO_PARK_DAY = '2027-06-08' // USF + Epic, no pass
const EXPRESS_DAY = '2027-06-10' // Royal Pacific Express: USF + IOA, Epic excluded
const ONESHOT_DAY = '2027-06-12' // SeaWorld Quick Queue Unlimited PLUS

const t = (date: string, hhmm: string) => atParkTime(date, hhmm, TZ)
const minutesBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 60_000

const at = (
  id: string,
  parkId: ParkId,
  lat: number,
  lon: number,
  opts: { name?: string; durationMinutes?: number } = {},
): PlannerWant => ({
  id,
  parkId,
  name: opts.name ?? id,
  kind: 'ATTRACTION',
  lat,
  lon,
  ...(opts.durationMinutes === undefined ? {} : { durationMinutes: opts.durationMinutes }),
})

const flat = (minutes: number) => ({ hours: Array.from({ length: 24 }, () => minutes), samples: 10 })
const live = (attractionId: string, waitMinutes: number | null, isOpen = true): LiveWait =>
  ({ attractionId, waitMinutes, isOpen, updatedAt: '' })

const startOf = (i: PlanItem) => (i.type === 'anchor' ? i.anchor.start : i.flow.plannedStart)
const flowsOf = (items: PlanItem[]): FlowItem[] =>
  items.flatMap(i => (i.type === 'flow' ? [i.flow] : []))
const anchorsOf = (items: PlanItem[]): Anchor[] =>
  items.flatMap(i => (i.type === 'anchor' ? [i.anchor] : []))

// Epic rides ~111 m apart, so each hop is a short, non-zero walk.
const e1 = at('e1', 'epic', 28.444, -81.465)
const e2 = at('e2', 'epic', 28.445, -81.465)
const e3 = at('e3', 'epic', 28.446, -81.465)
const e4 = at('e4', 'epic', 28.447, -81.465)
const e5 = at('e5', 'epic', 28.448, -81.465)
// Universal Studios, a few km north: a walk between the parks would be absurd.
const u1 = at('u1', 'usf', 28.4752, -81.4678)
const u2 = at('u2', 'usf', 28.4762, -81.4678)

const averages: WaitAverages = {
  e1: flat(60), e2: flat(40), e3: flat(20), e4: flat(90), e5: flat(50),
  u1: flat(70), u2: flat(30),
}

const hours = (date: string, opening: string, closing: string): ParkHours =>
  ({ date, opening: t(date, opening), closing: t(date, closing) })

const base = {
  date: EPIC_DAY,
  parkIds: ['epic'] as ParkId[],
  anchors: [] as Anchor[],
  wants: [e1, e2, e3] as PlannerWant[],
  hours: hours(EPIC_DAY, '09:00', '21:00'),
  live: [] as LiveWait[],
  averages,
  startAt: t(EPIC_DAY, '09:00'),
  startFrom: { lat: e1.lat, lon: e1.lon },
}

describe('buildDayPlan', () => {
  test('anchors appear at their own times and in chronological order', () => {
    const show: Anchor = { id: 'show', kind: 'show', label: 'Show', parkId: 'epic',
      start: t(EPIC_DAY, '13:00'), end: t(EPIC_DAY, '13:30') }
    const lunch: Anchor = { id: 'lunch', kind: 'dining', label: 'Lunch', parkId: 'epic',
      start: t(EPIC_DAY, '11:30'), end: t(EPIC_DAY, '12:30') }

    // Supplied out of order on purpose.
    const plan = buildDayPlan({ ...base, anchors: [show, lunch], wants: [e1, e2, e3, e4, e5] })

    const anchors = anchorsOf(plan.items)
    expect(anchors.map(a => a.id)).toEqual(['lunch', 'show'])
    expect(anchors.map(a => a.start)).toEqual([lunch.start, show.start])

    const times = plan.items.map(i => Date.parse(startOf(i)))
    expect(times).toEqual([...times].sort((a, b) => a - b))
  })

  test('flow items are placed between anchors without overlapping them', () => {
    const lunch: Anchor = { id: 'lunch', kind: 'dining', label: 'Lunch', parkId: 'epic',
      start: t(EPIC_DAY, '11:30'), end: t(EPIC_DAY, '12:30') }
    const plan = buildDayPlan({ ...base, anchors: [lunch], wants: [e1, e2, e3, e4, e5] })

    const flows = flowsOf(plan.items)
    expect(flows.length).toBeGreaterThan(1)
    for (const f of flows) {
      const start = Date.parse(f.plannedStart)
      const end = start + (f.walkMinutes + f.expectedWaitMinutes + f.durationMinutes) * 60_000
      const overlaps = start < Date.parse(lunch.end!) && end > Date.parse(lunch.start)
      expect(overlaps).toBe(false)
    }
    // The anchor really did split the day: items on both sides of it.
    expect(flows.some(f => Date.parse(f.plannedStart) < Date.parse(lunch.start))).toBe(true)
    expect(flows.some(f => Date.parse(f.plannedStart) >= Date.parse(lunch.end!))).toBe(true)
  })

  test('a ride the duration table knows is costed at its own length, not the default', () => {
    // The table is keyed by name, like the one-shot list. Without this wiring every ride on every day
    // would be costed as a ten-minute ride, and the spill list would name too little, too late.
    const safari = at('s1', 'epic', e1.lat, e1.lon, { name: 'Kilimanjaro Safaris' })
    const spinner = at('s2', 'epic', e1.lat, e1.lon, { name: 'Some Spinner Nobody Listed' })
    const flows = flowsOf(buildDayPlan({ ...base, wants: [safari, spinner] }).items)
    expect(flows.find(f => f.attractionId === 's1')!.durationMinutes).toBe(25)
    expect(flows.find(f => f.attractionId === 's2')!.durationMinutes).toBe(10)
    // ...and the cursor really advances by it: the second ride starts a whole safari later.
    expect(minutesBetween(flows[0].plannedStart, flows[1].plannedStart))
      .toBe(flows[0].walkMinutes + flows[0].expectedWaitMinutes + 25)
  })

  test('a want that states its own length overrides the table', () => {
    const safari = at('s1', 'epic', e1.lat, e1.lon, { name: 'Kilimanjaro Safaris', durationMinutes: 3 })
    const flows = flowsOf(buildDayPlan({ ...base, wants: [safari] }).items)
    expect(flows[0].durationMinutes).toBe(3)
  })

  test('a flow item reserves expectedWait + walk + duration', () => {
    const plan = buildDayPlan({ ...base, wants: [e1, at('e2', 'epic', e2.lat, e2.lon, { durationMinutes: 12 }), e3] })
    const flows = flowsOf(plan.items)

    expect(flows.map(f => f.attractionId)).toEqual(['e1', 'e2', 'e3'])
    expect(flows[0].plannedStart).toBe(t(EPIC_DAY, '09:00'))
    expect(flows[0].walkMinutes).toBe(0) // startFrom is e1
    expect(flows[0].expectedWaitMinutes).toBe(60)
    expect(flows[0].durationMinutes).toBe(10) // default when the name is not in the duration table

    expect(minutesBetween(flows[0].plannedStart, flows[1].plannedStart)).toBe(0 + 60 + 10)
    expect(flows[1].walkMinutes).toBe(walkMinutes(e1, e2))
    expect(flows[1].durationMinutes).toBe(12) // the want's own length, not the default
    expect(minutesBetween(flows[1].plannedStart, flows[2].plannedStart))
      .toBe(flows[1].walkMinutes + 40 + 12)
  })

  test('items that do not fit before closing land in spilled, not items', () => {
    const plan = buildDayPlan({ ...base, hours: hours(EPIC_DAY, '09:00', '10:00') })

    // e1 needs 0 + 60 + 5; only e2 (3 + 40 + 5) fits in the hour.
    expect(flowsOf(plan.items).map(f => f.attractionId)).toEqual(['e2'])
    expect(plan.spilled.map(f => f.attractionId)).toEqual(['e1', 'e3'])
    for (const spilled of plan.spilled) {
      expect(flowsOf(plan.items).some(f => f.attractionId === spilled.attractionId)).toBe(false)
      expect(spilled.parkId).toBe('epic')
    }
  })

  test('with hours null, the plan still builds using fallback 09:00-22:00', () => {
    const plan = buildDayPlan({ ...base, hours: null })
    expect(plan.items.length).toBeGreaterThan(0)

    // Nothing before the fallback opening, even when asked to start at dawn.
    const early = buildDayPlan({ ...base, hours: null, startAt: t(EPIC_DAY, '06:00') })
    expect(flowsOf(early.items)[0].plannedStart).toBe(t(EPIC_DAY, '09:00'))

    // Nothing past the fallback closing: a late start spills the lot.
    const late = buildDayPlan({ ...base, hours: null, startAt: t(EPIC_DAY, '21:50') })
    expect(flowsOf(late.items)).toEqual([])
    expect(late.spilled.map(f => f.attractionId)).toEqual(['e1', 'e2', 'e3'])
  })

  test('on an Express day, uncovered rides are scheduled before covered ones', () => {
    // Do not "simplify" this test into a single same-park covered/uncovered
    // pair on 10 June: no such pair exists. Express sets coveredAttractionIds
    // to 'all' for whole parks, so every ride in a park it covers is covered,
    // and every ride it does not cover is in a different park. The test is in
    // two halves for that reason, and both go through the same effectiveWait key.
    //
    // Half one: Express covers whole parks, so a covered ride's reservation
    // collapses to the pass's assumed 10 minutes...
    const express = buildDayPlan({ ...base, date: EXPRESS_DAY, parkIds: ['usf'], wants: [u1, u2],
      hours: hours(EXPRESS_DAY, '09:00', '21:00'), startAt: t(EXPRESS_DAY, '09:00'),
      startFrom: { lat: u1.lat, lon: u1.lon } })
    expect(flowsOf(express.items).map(f => f.expectedWaitMinutes)).toEqual([10, 10])

    // Half two used to pin a spent one-shot sorting ahead of covered rides. Pricing no longer knows "spent"
    // (Task 19), so the same-park covered/uncovered ordering is pinned in planner.effectiveSort.test.ts instead,
    // with a synthetic pass: no real pass config produces such a pair.
    const penguin = at('penguin', 'seaworld', 28.411, -81.461, { name: 'Penguin Trek' })
    const mako = at('mako', 'seaworld', 28.412, -81.461, { name: 'Mako' })
    const plan = buildDayPlan({
      ...base, date: ONESHOT_DAY, parkIds: ['seaworld'] as ParkId[], wants: [mako, penguin],
      averages: { penguin: flat(70), mako: flat(90) },
      hours: hours(ONESHOT_DAY, '09:00', '21:00'), startAt: t(ONESHOT_DAY, '09:00'),
      startFrom: { lat: mako.lat, lon: mako.lon },
    })
    expect(flowsOf(plan.items).map(f => f.expectedWaitMinutes)).toEqual([10, 10])
  })

  test('a two-park day places a transfer anchor and never walks between parks', () => {
    const plan = buildDayPlan({
      ...base, date: TWO_PARK_DAY, parkIds: ['usf', 'epic'], wants: [e1, e2, u1, u2],
      hours: hours(TWO_PARK_DAY, '09:00', '21:00'), startAt: t(TWO_PARK_DAY, '09:00'),
      startFrom: { lat: u1.lat, lon: u1.lon },
    })

    const transfers = anchorsOf(plan.items).filter(a => a.kind === 'transfer')
    expect(transfers).toHaveLength(1)
    const transfer = transfers[0]
    expect(transfer.parkId).toBe('epic') // a transfer anchor names the park you arrive in
    expect(minutesBetween(transfer.start, transfer.end!)).toBe(TRANSIT_MINUTES.usf!.epic)

    const transferAt = Date.parse(transfer.start)
    for (const f of flowsOf(plan.items)) {
      const started = Date.parse(f.plannedStart)
      expect(f.parkId).toBe(started < transferAt ? 'usf' : 'epic')
    }
    expect(flowsOf(plan.items).map(f => f.attractionId)).toEqual(['u1', 'u2', 'e1', 'e2'])

    // No walk may be a cross-park walk: the first ride after the transfer starts
    // from an unknown position, and nothing walks the 2 km between the parks.
    const crossPark = walkMinutes(u2, e1)
    expect(crossPark).toBeGreaterThan(30)
    const firstEpic = flowsOf(plan.items).find(f => f.parkId === 'epic')!
    expect(firstEpic.walkMinutes).toBe(0)
    for (const f of flowsOf(plan.items)) expect(f.walkMinutes).toBeLessThan(crossPark)
  })

  test('a busy first park spills its own overflow rather than swallowing the second', () => {
    // 8 June shaped: "Universal Studios + remainder of Epic", no Express, so USF
    // rides run ~45 minutes each and a long wants list would eat the whole day.
    const many = Array.from({ length: 14 }, (_, i) =>
      at(`m${i}`, 'usf', 28.4752 + i * 0.0005, -81.4678))
    const few = [at('x1', 'epic', 28.444, -81.465), at('x2', 'epic', 28.4445, -81.465)]
    const plan = buildDayPlan({
      ...base, date: TWO_PARK_DAY, parkIds: ['usf', 'epic'], wants: [...many, ...few],
      averages: Object.fromEntries([
        ...many.map(w => [w.id, flat(45)]),
        ...few.map(w => [w.id, flat(40)]),
      ]),
      hours: hours(TWO_PARK_DAY, '09:00', '21:00'), startAt: t(TWO_PARK_DAY, '09:00'),
      startFrom: { lat: many[0].lat, lon: many[0].lon },
    })

    // The day really is oversubscribed...
    expect(plan.spilled.length).toBeGreaterThan(0)
    // ...and what spills is the first park's overflow, never the second park.
    for (const s of plan.spilled) expect(s.parkId).toBe('usf')
    // Epic is reached and both of its rides are scheduled.
    expect(anchorsOf(plan.items).filter(a => a.kind === 'transfer')).toHaveLength(1)
    const epic = flowsOf(plan.items).filter(f => f.parkId === 'epic')
    expect(epic.map(f => f.attractionId)).toEqual(['x1', 'x2'])
    // USF still got the bulk of the day, not a token slot.
    expect(flowsOf(plan.items).filter(f => f.parkId === 'usf').length).toBeGreaterThan(8)
  })

  test('a crowded second park still leaves the first one real time', () => {
    // The inverse shape: few first-park wants, a long second-park list. The
    // first park must not be starved to nothing to make room for the second.
    const few = Array.from({ length: 3 }, (_, i) =>
      at(`f${i}`, 'usf', 28.4752 + i * 0.0005, -81.4678))
    const many = Array.from({ length: 14 }, (_, i) =>
      at(`n${i}`, 'epic', 28.444 + i * 0.0005, -81.465))
    const plan = buildDayPlan({
      ...base, date: TWO_PARK_DAY, parkIds: ['usf', 'epic'], wants: [...few, ...many],
      averages: Object.fromEntries([
        ...few.map(w => [w.id, flat(45)]),
        ...many.map(w => [w.id, flat(40)]),
      ]),
      hours: hours(TWO_PARK_DAY, '09:00', '21:00'), startAt: t(TWO_PARK_DAY, '09:00'),
      startFrom: { lat: few[0].lat, lon: few[0].lon },
    })

    expect(flowsOf(plan.items).filter(f => f.parkId === 'usf').length).toBeGreaterThan(0)
    expect(flowsOf(plan.items).filter(f => f.parkId === 'epic').length).toBeGreaterThan(5)
    expect(anchorsOf(plan.items).filter(a => a.kind === 'transfer')).toHaveLength(1)
    // Oversubscribed, so both parks give something up — not just one of them.
    expect(plan.spilled.some(s => s.parkId === 'usf')).toBe(true)
    expect(plan.spilled.some(s => s.parkId === 'epic')).toBe(true)
  })

  test('a two-park day that fits comfortably is not capped at all', () => {
    const plan = buildDayPlan({
      ...base, date: TWO_PARK_DAY, parkIds: ['usf', 'epic'], wants: [u1, u2, e1, e2],
      hours: hours(TWO_PARK_DAY, '09:00', '21:00'), startAt: t(TWO_PARK_DAY, '09:00'),
      startFrom: { lat: u1.lat, lon: u1.lon },
    })

    expect(plan.spilled).toEqual([])
    expect(flowsOf(plan.items).map(f => f.attractionId)).toEqual(['u1', 'u2', 'e1', 'e2'])

    // The transfer lands the moment USF runs out, not a minute of share later.
    const usf = flowsOf(plan.items).filter(f => f.parkId === 'usf')
    const last = usf[usf.length - 1]
    const finished = Date.parse(last.plannedStart)
      + (last.walkMinutes + last.expectedWaitMinutes + last.durationMinutes) * 60_000
    const transfer = anchorsOf(plan.items).find(a => a.kind === 'transfer')!
    expect(Date.parse(transfer.start)).toBe(finished)
  })

  test('a gap too small to ride in does not send the day to the other park', () => {
    // The gap before lunch fits the shuttle (25 min) but not a ride (37 min).
    // "Nothing fits here" must not be read as "this park is finished".
    const usf = Array.from({ length: 5 }, (_, i) =>
      at(`g${i}`, 'usf', 28.4752 + i * 0.0005, -81.4678))
    const epic = Array.from({ length: 2 }, (_, i) =>
      at(`h${i}`, 'epic', 28.444 + i * 0.0005, -81.465))
    const lunch: Anchor = { id: 'lunch', kind: 'dining', label: 'Lunch at USF', parkId: 'usf',
      start: t(TWO_PARK_DAY, '10:40'), end: t(TWO_PARK_DAY, '11:30') }
    const plan = buildDayPlan({
      ...base, date: TWO_PARK_DAY, parkIds: ['usf', 'epic'], anchors: [lunch],
      wants: [...usf, ...epic],
      averages: Object.fromEntries([...usf, ...epic].map(w => [w.id, flat(30)])),
      hours: hours(TWO_PARK_DAY, '09:00', '21:00'), startAt: t(TWO_PARK_DAY, '09:00'),
      startFrom: { lat: usf[0].lat, lon: usf[0].lon },
    })

    // The day fits comfortably, so nothing may spill and nothing may be stranded.
    expect(plan.spilled).toEqual([])
    expect(flowsOf(plan.items).filter(f => f.parkId === 'usf')).toHaveLength(5)
    expect(flowsOf(plan.items).filter(f => f.parkId === 'epic')).toHaveLength(2)

    // The transfer waits for the last USF ride, and for the lunch pinned at USF.
    const transfer = anchorsOf(plan.items).find(a => a.kind === 'transfer')!
    const usfFlows = flowsOf(plan.items).filter(f => f.parkId === 'usf')
    const last = usfFlows[usfFlows.length - 1]
    const lastEnd = Date.parse(last.plannedStart)
      + (last.walkMinutes + last.expectedWaitMinutes + last.durationMinutes) * 60_000
    expect(Date.parse(transfer.start)).toBe(lastEnd)
    expect(Date.parse(transfer.start)).toBeGreaterThan(Date.parse(lunch.end!))
  })

  test('an anchor in the other park does not move us, so walks here keep costing', () => {
    // A starred Epic show at 10:00 while the day is still riding USF. Taking its coordinates as "where
    // we are" would leave here.parkId as epic, and walkTo then costs every remaining USF ride at zero.
    const usf = Array.from({ length: 4 }, (_, i) => at(`g${i}`, 'usf', 28.4752 + i * 0.003, -81.4678))
    const show: Anchor = { id: 'show', kind: 'show', label: 'Monsters Unchained', parkId: 'epic',
      start: t(TWO_PARK_DAY, '10:00'), end: t(TWO_PARK_DAY, '10:30'), lat: 28.444, lon: -81.465 }
    const plan = buildDayPlan({
      ...base, date: TWO_PARK_DAY, parkIds: ['usf', 'epic'], anchors: [show], wants: usf,
      averages: Object.fromEntries(usf.map(w => [w.id, flat(20)])),
      hours: hours(TWO_PARK_DAY, '09:00', '21:00'), startAt: t(TWO_PARK_DAY, '09:00'),
      startFrom: { lat: usf[0].lat, lon: usf[0].lon },
    })
    const after = flowsOf(plan.items).filter(f => Date.parse(f.plannedStart) >= Date.parse(show.end!))
    expect(after).toHaveLength(3)
    expect(after.every(f => f.walkMinutes > 0)).toBe(true)
  })

  test('no transfer is invented when nothing could be ridden on arrival', () => {
    // One hour, one 50-minute ride in each park, 25 minutes on the bus. A plan
    // that is nothing but a shuttle to a park you cannot ride in is not a plan.
    const u = at('u0', 'usf', 28.4752, -81.4678)
    const e = at('e0', 'epic', 28.444, -81.465)
    const plan = buildDayPlan({
      ...base, date: TWO_PARK_DAY, parkIds: ['usf', 'epic'], wants: [u, e],
      averages: { u0: flat(50), e0: flat(50) },
      hours: hours(TWO_PARK_DAY, '09:00', '10:00'), startAt: t(TWO_PARK_DAY, '09:00'),
      startFrom: { lat: u.lat, lon: u.lon },
    })

    expect(anchorsOf(plan.items).filter(a => a.kind === 'transfer')).toEqual([])
    expect(plan.spilled.map(f => f.attractionId).sort()).toEqual(['e0', 'u0'])
  })

  test('a pinned anchor costs both parks their share, not whichever it falls in', () => {
    // The same oversubscribed day twice, with a 90-minute anchor early (inside
    // the first park's stretch) and late (inside the second's). The split is a
    // budget of riding time, so where the anchor sits must not move the line.
    const usf = Array.from({ length: 14 }, (_, i) =>
      at(`a${i}`, 'usf', 28.4752 + i * 0.0005, -81.4678))
    const epic = Array.from({ length: 4 }, (_, i) =>
      at(`b${i}`, 'epic', 28.444 + i * 0.0005, -81.465))
    const dinner = (from: string, to: string): Anchor =>
      ({ id: 'meal', kind: 'dining', label: 'Meal', parkId: 'usf',
        start: t(TWO_PARK_DAY, from), end: t(TWO_PARK_DAY, to) })
    const day = (anchor: Anchor) => buildDayPlan({
      ...base, date: TWO_PARK_DAY, parkIds: ['usf', 'epic'], anchors: [anchor],
      wants: [...usf, ...epic],
      averages: Object.fromEntries([
        ...usf.map(w => [w.id, flat(45)]),
        ...epic.map(w => [w.id, flat(40)]),
      ]),
      hours: hours(TWO_PARK_DAY, '09:00', '21:00'), startAt: t(TWO_PARK_DAY, '09:00'),
      startFrom: { lat: usf[0].lat, lon: usf[0].lon },
    })
    const count = (plan: ReturnType<typeof day>, parkId: ParkId) =>
      flowsOf(plan.items).filter(f => f.parkId === parkId).length

    const early = day(dinner('10:00', '11:30'))
    const late = day(dinner('18:00', '19:30'))
    const none = day(dinner('08:00', '08:00')) // zero-length: the same day, unanchored

    // Where the anchor sits does not move the line between the parks.
    expect(count(early, 'usf')).toBe(count(late, 'usf'))
    expect(count(early, 'epic')).toBe(count(late, 'epic'))

    // And the 90 minutes it costs come out of both parks' shares. If anchor
    // time were counted as rideable, the first park would keep its full share
    // and the second would silently absorb the whole anchor.
    expect(count(early, 'usf')).toBeLessThan(count(none, 'usf'))
    expect(count(early, 'epic')).toBeGreaterThanOrEqual(count(none, 'epic') - 1)

    // Both really are oversubscribed days.
    expect(early.spilled.length).toBeGreaterThan(0)
    expect(count(early, 'epic')).toBeGreaterThan(0)
  })

  test('a caller-supplied transfer anchor is honoured and no second one is invented', () => {
    const transfer: Anchor = { id: 'bus', kind: 'transfer', label: 'Shuttle to Epic', parkId: 'epic',
      start: t(TWO_PARK_DAY, '13:00'), end: t(TWO_PARK_DAY, '13:25') }
    const plan = buildDayPlan({
      ...base, date: TWO_PARK_DAY, parkIds: ['usf', 'epic'], anchors: [transfer],
      wants: [e1, e2, u1, u2], hours: hours(TWO_PARK_DAY, '09:00', '21:00'),
      startAt: t(TWO_PARK_DAY, '09:00'), startFrom: { lat: u1.lat, lon: u1.lon },
    })

    const transfers = anchorsOf(plan.items).filter(a => a.kind === 'transfer')
    expect(transfers.map(a => a.id)).toEqual(['bus'])
    expect(transfers[0].start).toBe(transfer.start)
    // Epic rides wait for the shuttle rather than being walked to.
    for (const f of flowsOf(plan.items).filter(f => f.parkId === 'epic')) {
      expect(Date.parse(f.plannedStart)).toBeGreaterThanOrEqual(Date.parse(transfer.end!))
    }
  })

  test('an anchor in the other park never becomes a walking start point', () => {
    // A show pinned at Epic while the flow is still at USF. The anchor is placed
    // at its own time, but the next USF ride must not be walked to from Epic.
    const epicShow: Anchor = { id: 'show', kind: 'show', label: 'Epic show', parkId: 'epic',
      lat: e1.lat, lon: e1.lon, start: t(TWO_PARK_DAY, '09:30'), end: t(TWO_PARK_DAY, '10:00') }
    const plan = buildDayPlan({
      ...base, date: TWO_PARK_DAY, parkIds: ['usf', 'epic'], anchors: [epicShow],
      wants: [u1, u2], hours: hours(TWO_PARK_DAY, '09:00', '21:00'),
      startAt: t(TWO_PARK_DAY, '09:00'), startFrom: { lat: u1.lat, lon: u1.lon },
    })

    const after = flowsOf(plan.items)
      .filter(f => Date.parse(f.plannedStart) >= Date.parse(epicShow.end!))
    expect(after.length).toBeGreaterThan(1)
    for (const f of after) expect(f.parkId).toBe('usf')
    // The first ride back costs no walk rather than the 3 km from Epic; the
    // ones after it walk normally, within USF.
    expect(after[0].walkMinutes).toBe(0)
    expect(walkMinutes(e1, u1)).toBeGreaterThan(30)
    expect(after[1].walkMinutes).toBe(walkMinutes(u1, u2))
  })

  test('wants in a park the day does not visit are spilled, never placed', () => {
    const plan = buildDayPlan({ ...base, wants: [e1, u1] })
    expect(flowsOf(plan.items).map(f => f.attractionId)).toEqual(['e1'])
    expect(plan.spilled.map(f => f.attractionId)).toEqual(['u1'])
    // Still costed honestly, so the offer-back card can say what it would take.
    expect(plan.spilled[0]).toMatchObject({ parkId: 'usf', expectedWaitMinutes: 70,
      durationMinutes: 10, walkMinutes: 0 })
  })

  test("one park's live waits never leak into the other park's fallback", () => {
    // No historical averages at all, so every wait comes from today's median.
    const plan = buildDayPlan({
      ...base, date: TWO_PARK_DAY, parkIds: ['usf', 'epic'], wants: [u1, e1], averages: {},
      live: [live('u1', 80)], hours: hours(TWO_PARK_DAY, '09:00', '21:00'),
      startAt: t(TWO_PARK_DAY, '09:00'), startFrom: { lat: u1.lat, lon: u1.lon },
    })
    const flows = flowsOf(plan.items)
    expect(flows.find(f => f.attractionId === 'u1')!.expectedWaitMinutes).toBe(80)
    // Epic has no live data of its own: the 30-minute default, not USF's 80.
    expect(flows.find(f => f.attractionId === 'e1')!.expectedWaitMinutes).toBe(30)
  })

  test('an attraction already pinned as an anchor is not scheduled again', () => {
    const meet: Anchor = { id: 'meet', kind: 'meet', label: 'Meet', parkId: 'epic',
      attractionId: 'e2', start: t(EPIC_DAY, '11:00'), end: t(EPIC_DAY, '11:20') }
    const plan = buildDayPlan({ ...base, anchors: [meet] })
    expect(flowsOf(plan.items).map(f => f.attractionId)).toEqual(['e1', 'e3'])
    expect(plan.spilled).toEqual([])
  })

  test('a repeated want is scheduled once', () => {
    const plan = buildDayPlan({ ...base, wants: [e1, e1, e2] })
    expect(flowsOf(plan.items).map(f => f.attractionId)).toEqual(['e1', 'e2'])
  })

  test('a parkClose anchor ends the day even when hours are null', () => {
    const close: Anchor = { id: 'close', kind: 'parkClose', label: 'Park closes', parkId: 'epic',
      start: t(EPIC_DAY, '10:00') }
    const plan = buildDayPlan({ ...base, hours: null, anchors: [close] })
    expect(flowsOf(plan.items).map(f => f.attractionId)).toEqual(['e2'])
    expect(plan.spilled.map(f => f.attractionId)).toEqual(['e1', 'e3'])
  })

  test('an earlyEntry anchor starts the day before the fallback opening', () => {
    const early: Anchor = { id: 'epa', kind: 'earlyEntry', label: 'Early Park Admission',
      parkId: 'epic', start: t(EPIC_DAY, '08:00') }
    const plan = buildDayPlan({ ...base, hours: null, anchors: [early], startAt: t(EPIC_DAY, '08:00') })
    expect(flowsOf(plan.items)[0].plannedStart).toBe(t(EPIC_DAY, '08:00'))
  })

  test('a day with nothing to do builds an empty plan rather than throwing', () => {
    const plan = buildDayPlan({ ...base, parkIds: [], wants: [], anchors: [], hours: null })
    expect(plan).toEqual({ date: EPIC_DAY, items: [], spilled: [] })
  })
})
