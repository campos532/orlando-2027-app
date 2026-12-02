// Pins controller ruling R4: the planner ranks by the EFFECTIVE wait (after the pass), not the raw average.
// SYNTHETIC pass: no real pass config yields two rides in one park where one is covered and one is not
// (Express and Quick Queue cover whole parks), so the pass is faked here, for this unit test only.
import { expect, test, vi } from 'vitest'
import type { DayPass } from './types'

vi.mock('../data/passes', () => ({
  passFor: (date: string): DayPass => date === '2027-06-07'
    ? { kind: 'unlimited', parkIds: ['epic'], coveredAttractionIds: ['covered'], oneShotAttractionNames: [], assumedWaitMinutes: 10 }
    : { kind: 'none', parkIds: [], coveredAttractionIds: [], oneShotAttractionNames: [], assumedWaitMinutes: 0 },
}))

const { buildDayPlan } = await import('./planner')
const { atParkTime } = await import('./time')

const flat = (n: number) => ({ hours: Array<number>(24).fill(n), samples: 10 })
const ride = (id: string, dlat: number) => ({ id, name: id, parkId: 'epic' as const, kind: 'ATTRACTION' as const, lat: 28.444 + dlat, lon: -81.465 })

test('same-park rides rank by effective wait: a covered ride with the higher raw average goes last', () => {
  const covered = ride('covered', 0)      // raw 90, effective 10
  const uncovered = ride('uncovered', 0.001) // raw 40, effective 40
  const date = '2027-06-07'
  const plan = buildDayPlan({
    date, parkIds: ['epic'], anchors: [], wants: [covered, uncovered], hours: null, live: [],
    averages: { covered: flat(90), uncovered: flat(40) }, startAt: atParkTime(date, '09:00', 'America/New_York'),
    startFrom: { lat: covered.lat, lon: covered.lon }, // standing at the covered ride, so proximity would favour it too
  })
  const flows = plan.items.flatMap(i => (i.type === 'flow' ? [i.flow] : []))
  expect(flows.map(f => f.attractionId)).toEqual(['uncovered', 'covered'])
  expect(flows.map(f => f.expectedWaitMinutes)).toEqual([40, 10])
})
