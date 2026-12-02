import { describe, expect, test } from 'vitest'
import { expectedWait, type ExpectedWaitContext } from './expectedWait'
import type { LiveWait } from './types'

const live = (attractionId: string, waitMinutes: number | null, isOpen = true): LiveWait =>
  ({ attractionId, waitMinutes, isOpen, updatedAt: '' })

const hours = (at: Record<number, number>) =>
  Array.from({ length: 24 }, (_, h) => (h in at ? at[h] : null))

describe('expectedWait', () => {
  test('uses the historical hour bucket when present', () => {
    const ctx: ExpectedWaitContext = {
      averages: { hulk: { hours: hours({ 14: 40 }), samples: 9 } },
      todaysWaits: [live('x', 10)],
    }
    expect(expectedWait('hulk', 14, ctx)).toBe(40)
  })

  test('falls back to the park-wide median of todays open waits', () => {
    const ctx: ExpectedWaitContext = {
      averages: { hulk: { hours: hours({ 9: 20 }), samples: 1 } }, // other hour only
      todaysWaits: [live('a', 10), live('b', 50), live('c', 30)],
    }
    expect(expectedWait('hulk', 14, ctx)).toBe(30)
    expect(expectedWait('unknown', 14, ctx)).toBe(30)
  })

  test('median of an even count is the mean of the middle two', () => {
    const ctx: ExpectedWaitContext = { averages: {}, todaysWaits: [live('a', 10), live('b', 20)] }
    expect(expectedWait('z', 14, ctx)).toBe(15)
  })

  test('falls back to defaultMinutes when there is no data at all', () => {
    expect(expectedWait('z', 14, { averages: {}, todaysWaits: [] })).toBe(30)
    expect(expectedWait('z', 14, { averages: {}, todaysWaits: [], defaultMinutes: 45 })).toBe(45)
  })

  test('closed rides and null waits are excluded from the fallback median', () => {
    const ctx: ExpectedWaitContext = {
      averages: {},
      todaysWaits: [live('a', null, false), live('b', 40)],
    }
    expect(expectedWait('z', 14, ctx)).toBe(40) // not 0
  })

  test('a closed ride that still carries a number is excluded too', () => {
    const ctx: ExpectedWaitContext = {
      averages: {},
      todaysWaits: [live('a', 0, false), live('b', 0, false), live('c', 40)],
    }
    expect(expectedWait('z', 14, ctx)).toBe(40)
  })

  test('only closed/null rides today falls through to the default, never 0', () => {
    const ctx: ExpectedWaitContext = {
      averages: {},
      todaysWaits: [live('a', null, false), live('b', null, true), live('c', 0, false)],
    }
    expect(expectedWait('z', 14, ctx)).toBe(30)
  })

  test('a missing, zero, negative or NaN defaultMinutes is the 30 default', () => {
    for (const d of [undefined, 0, -10, NaN]) {
      expect(expectedWait('z', 14, { averages: {}, todaysWaits: [], defaultMinutes: d })).toBe(30)
    }
  })

  test('a historical bucket of zero or garbage is treated as missing', () => {
    const ctx: ExpectedWaitContext = {
      averages: { r: { hours: hours({ 14: 0, 15: NaN, 16: -5 }), samples: 3 } },
      todaysWaits: [live('a', 20)],
    }
    expect(expectedWait('r', 14, ctx)).toBe(20)
    expect(expectedWait('r', 15, ctx)).toBe(20)
    expect(expectedWait('r', 16, ctx)).toBe(20)
  })

  test('out-of-range hour falls through instead of throwing', () => {
    const ctx: ExpectedWaitContext = {
      averages: { r: { hours: hours({ 14: 40 }), samples: 1 } },
      todaysWaits: [],
    }
    expect(expectedWait('r', 24, ctx)).toBe(30)
    expect(expectedWait('r', -1, ctx)).toBe(30)
    expect(expectedWait('r', 1.5, ctx)).toBe(30)
  })
})
