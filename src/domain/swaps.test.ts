import { describe, expect, test } from 'vitest'
import { SWAP_THRESHOLD_MINUTES, proposeSwap, scoreSwap, type SwapContext } from './swaps'
import { walkMinutes } from './geo'
import type { Attraction, DayPlan, LatLon, LiveWait, ParkId } from './types'

// One degree of latitude is ~2502 walking minutes under the geo model.
const BASE: LatLon = { lat: 28.47, lon: -81.47 }
const north = (min: number): LatLon => ({ lat: BASE.lat + min / 2500, lon: BASE.lon })

const NOW = '2027-06-13T15:00:00Z' // 11:00 in Orlando
const LATER = '2027-06-13T18:00:00Z'
const LATER2 = '2027-06-13T19:00:00Z'

const attr = (id: string, at: LatLon, parkId: ParkId = 'ioa'): Attraction =>
  ({ id, parkId, name: id, kind: 'ATTRACTION', ...at })
const live = (attractionId: string, waitMinutes: number | null, isOpen = true): LiveWait =>
  ({ attractionId, waitMinutes, isOpen, updatedAt: '' })
const flow = (attractionId: string, plannedStart: string, parkId: ParkId = 'ioa') =>
  ({ type: 'flow' as const, flow: { attractionId, parkId, expectedWaitMinutes: 40, walkMinutes: 0, durationMinutes: 5, plannedStart } })
const planOf = (...items: DayPlan['items']): DayPlan => ({ date: '2027-06-13', items, spilled: [] })

// Today's median is 40 (historical data is empty in practice), so expected = 40.
const FILLER = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'].map(id => live(id, 40))

function setup(over: Partial<SwapContext> = {}) {
  const catalogue = [attr('hulk', north(1)), attr('spidey', north(-3))]
  const plan = planOf(flow('hulk', LATER), flow('spidey', LATER2))
  const ctx: SwapContext = {
    now: NOW, parkId: 'ioa', catalogue, favourites: new Set(['hulk', 'spidey']), averages: {}, ...over,
  }
  return { plan, ctx, catalogue }
}

describe('scoreSwap', () => {
  test('computes gain minus detour exactly as specified', () => {
    // expected later 40, now 2, detour 4 -> net 34
    const s = scoreSwap({ expectedWait: 40, currentWait: 2, walks: { hereToRide: 3, rideToNext: 5, hereToNext: 4 } })
    expect(s).toEqual({ gain: 38, detour: 4, net: 34 })
  })
  test('with no position the detour is 0', () => {
    expect(scoreSwap({ expectedWait: 40, currentWait: 2, walks: null })).toEqual({ gain: 38, detour: 0, net: 38 })
  })
})

describe('proposeSwap', () => {
  test('threshold is the named constant, 15', () => expect(SWAP_THRESHOLD_MINUTES).toBe(15))

  test('a near, unusually short, favourited ride is proposed', () => {
    const { plan, ctx } = setup()
    const p = proposeSwap(plan, BASE, [live('hulk', 2), live('spidey', 40), ...FILLER], ctx)
    expect(p).toMatchObject({ attractionId: 'hulk', currentWait: 2, usualWait: 40 })
    expect(p!.walkMinutes).toBe(walkMinutes(BASE, north(1)))
    expect(p!.saves).toBeGreaterThanOrEqual(SWAP_THRESHOLD_MINUTES)
  })

  test('the same ride across the park is not proposed', () => {
    // 2 min wait, but ~12 min walk each way to save ~38 -> net below threshold
    const catalogue = [attr('hulk', north(12)), attr('spidey', north(-12))]
    const { plan, ctx } = setup({ catalogue })
    expect(proposeSwap(plan, BASE, [live('hulk', 2), live('spidey', 40), ...FILLER], ctx)).toBeNull()
    // and the identical state, standing beside it, does propose (the walk is the only difference)
    expect(proposeSwap(plan, north(12), [live('hulk', 2), live('spidey', 40), ...FILLER], ctx)).not.toBeNull()
  })

  test('a ride in another park is never proposed', () => {
    const catalogue = [attr('hulk', north(1), 'usf'), attr('spidey', north(-3))]
    const plan = planOf(flow('hulk', LATER, 'usf'), flow('spidey', LATER2))
    const { ctx } = setup({ catalogue })
    expect(proposeSwap(plan, null, [live('hulk', 2), live('spidey', 40), ...FILLER], ctx)).toBeNull()
    // plan item claims the park but the catalogue disagrees (and vice versa)
    const plan2 = planOf(flow('hulk', LATER, 'usf'))
    expect(proposeSwap(plan2, BASE, [live('hulk', 2), ...FILLER], setup().ctx)).toBeNull()
  })

  test('a pass-covered ride is never proposed', () => {
    // 2027-06-10 has an Express pass for ioa (every ride covered); 2027-06-13 has none.
    const on = (d: string) => (t: string) => t.replace('2027-06-13', d)
    const at = on('2027-06-10')
    const plan = planOf(flow('hulk', at(LATER)), flow('spidey', at(LATER2)))
    const { ctx } = setup({ now: at(NOW) })
    const waits = [live('hulk', 2), live('spidey', 40), ...FILLER]
    expect(proposeSwap(plan, BASE, waits, ctx)).toBeNull()
    // the pass covers only its own parks: same day, same shape, uncovered park still proposes
    const epic = [attr('hulk', north(1), 'epic'), attr('spidey', north(-3), 'epic')]
    const planE = planOf(flow('hulk', at(LATER), 'epic'), flow('spidey', at(LATER2), 'epic'))
    const ctxE = setup({ now: at(NOW), parkId: 'epic', catalogue: epic }).ctx
    expect(proposeSwap(planE, BASE, waits, ctxE)?.attractionId).toBe('hulk')
  })

  test('a closed or null-wait ride is never proposed', () => {
    const { plan, ctx } = setup()
    expect(proposeSwap(plan, BASE, [live('hulk', 0, false), ...FILLER], ctx)).toBeNull()
    expect(proposeSwap(plan, BASE, [live('hulk', null), ...FILLER], ctx)).toBeNull()
    expect(proposeSwap(plan, null, [live('hulk', null), ...FILLER], ctx)).toBeNull()
    expect(proposeSwap(plan, BASE, [...FILLER], ctx)).toBeNull() // absent from live
    // a closed ride reporting a null wait, and a closed ride reporting 0, with every other gate open
    expect(proposeSwap(plan, null, [live('hulk', null, false), ...FILLER], ctx)).toBeNull()
    expect(proposeSwap(plan, null, [live('hulk', 0, false), ...FILLER], ctx)).toBeNull()
    // but the same ride open at 0 is proposed (the zero is not what blocks it)
    expect(proposeSwap(plan, null, [live('hulk', 0), ...FILLER], ctx)?.attractionId).toBe('hulk')
  })

  test('a ride not on the favourites list is never proposed', () => {
    const { plan, ctx } = setup({ favourites: new Set(['spidey']) })
    expect(proposeSwap(plan, BASE, [live('hulk', 2), live('spidey', 40), ...FILLER], ctx)).toBeNull()
  })

  test('with here === null, scoring drops the detour term and still proposes', () => {
    const { plan, ctx } = setup()
    const p = proposeSwap(plan, null, [live('hulk', 2), ...FILLER], ctx)
    expect(p?.walkMinutes).toBe(0)
    expect(p?.saves).toBe(38)
    // even a ride that would be far away is proposed on wait alone
    const far = setup({ catalogue: [attr('hulk', north(500)), attr('spidey', north(-500))] })
    expect(proposeSwap(far.plan, null, [live('hulk', 2), ...FILLER], far.ctx)?.walkMinutes).toBe(0)
  })

  test('a non-finite fix is treated as no position', () => {
    const { plan, ctx } = setup()
    const p = proposeSwap(plan, { lat: NaN, lon: 0 }, [live('hulk', 2), ...FILLER], ctx)
    expect(p?.walkMinutes).toBe(0)
  })

  test('only the highest-net candidate is returned', () => {
    const { plan, ctx } = setup()
    const p = proposeSwap(plan, BASE, [live('hulk', 10), live('spidey', 2), ...FILLER], ctx)
    expect(p?.attractionId).toBe('spidey')
    const q = proposeSwap(plan, BASE, [live('hulk', 2), live('spidey', 10), ...FILLER], ctx)
    expect(q?.attractionId).toBe('hulk')
  })

  test('a worthwhile but not extreme saving is proposed; the threshold alone decides', () => {
    const { plan, ctx } = setup()
    // 25 vs expected 40, one minute away: saves ~14-15 after a small detour; 20 vs 40 clearly clears it
    expect(proposeSwap(plan, BASE, [live('hulk', 20), ...FILLER], ctx)?.attractionId).toBe('hulk')
    // 30 vs 40: gain 10 < threshold, quiet
    expect(proposeSwap(plan, null, [live('hulk', 30), ...FILLER], ctx)).toBeNull()
    // exactly at the threshold fires (net 15 = 40 - 25), one below does not
    expect(proposeSwap(plan, null, [live('hulk', 25), ...FILLER], ctx)?.saves).toBe(15)
    expect(proposeSwap(plan, null, [live('hulk', 26), ...FILLER], ctx)).toBeNull()
  })

  test('malformed waits (undefined, NaN, negative, Infinity) are never proposed', () => {
    const { plan, ctx } = setup()
    const bad = (w: unknown): LiveWait => ({ attractionId: 'hulk', waitMinutes: w as number, isOpen: true, updatedAt: '' })
    for (const w of [undefined, NaN, -5, Infinity, '2']) {
      expect(proposeSwap(plan, null, [bad(w), ...FILLER], ctx)).toBeNull()
      expect(proposeSwap(plan, BASE, [bad(w), ...FILLER], ctx)).toBeNull()
    }
  })

  test('a catalogue ride with non-finite coordinates is never proposed', () => {
    const { plan, ctx } = setup({ catalogue: [attr('hulk', { lat: NaN, lon: BASE.lon }), attr('spidey', north(-3))] })
    expect(proposeSwap(plan, BASE, [live('hulk', 2), ...FILLER], ctx)).toBeNull()
  })

  test('a tie on net goes to the earlier planned ride, whatever order the plan lists them', () => {
    // two rides equidistant from here with identical waits; no next stop so detour is the one-way walk
    const catalogue = [attr('a', north(2)), attr('b', { lat: BASE.lat - 2 / 2500, lon: BASE.lon })]
    const waits = [live('a', 2), live('b', 2), ...FILLER]
    const { ctx } = setup({ catalogue, favourites: new Set(['a', 'b']) })
    const aFirst = planOf(flow('a', LATER), flow('b', LATER2))
    const bFirst = planOf(flow('b', LATER), flow('a', LATER2))
    // the same two rides listed in reverse array order must give the same answer
    expect(proposeSwap({ ...aFirst, items: [...aFirst.items].reverse() }, BASE, waits, ctx)?.attractionId).toBe('a')
    expect(proposeSwap({ ...bFirst, items: [...bFirst.items].reverse() }, BASE, waits, ctx)?.attractionId).toBe('b')
  })

  test('rides already started are not swap candidates', () => {
    const { ctx } = setup()
    const plan = planOf(flow('hulk', '2027-06-13T14:00:00Z'))
    expect(proposeSwap(plan, BASE, [live('hulk', 2), ...FILLER], ctx)).toBeNull()
  })
})
