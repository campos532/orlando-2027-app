import { act, renderHook } from '@testing-library/react'
import { useRef } from 'react'
import { beforeEach, expect, test } from 'vitest'
import { DEFAULT_DEPS, resetLastPark, resetRecordedFetches, useDayData, type DayDeps } from './useDayData'
import { initialState, useStore } from '../state/store'
import type { ParkHours } from '../domain/types'

beforeEach(() => { localStorage.clear(); useStore.setState(initialState(), false); resetRecordedFetches(); resetLastPark() })

test("a date change never renders, even for one frame, with the previous day's hours", async () => {
  const hours: ParkHours = { date: '2027-06-07', opening: '2027-06-07T12:00:00Z', closing: '2027-06-08T02:00:00Z' }
  const deps: DayDeps = {
    ...DEFAULT_DEPS, now: () => '2027-06-07T14:00:00Z',
    fetchLive: () => new Promise(() => {}), fetchChildren: async () => [],
    fetchSchedule: async (_p, d) => (d === '2027-06-07' ? hours : new Promise(() => {})),
  }
  const seen: Array<{ date: string; hasHours: boolean }> = []
  const { rerender } = renderHook(({ date }) => {
    const ref = useRef(deps)
    const r = useDayData(date, deps, ref)
    seen.push({ date, hasHours: r.hours.epic !== undefined })
    return r
  }, { initialProps: { date: '2027-06-07' } })
  await act(async () => { await new Promise(r => setTimeout(r, 20)) })
  expect(seen.some(s => s.date === '2027-06-07' && s.hasHours)).toBe(true) // hours did arrive for the 7th
  await act(async () => { rerender({ date: '2027-06-08' }) }) // the 8th is Epic + USF in the trip, and its schedule never answers
  await act(async () => { await new Promise(r => setTimeout(r, 20)) })
  expect(seen.filter(s => s.date === '2027-06-08').every(s => !s.hasHours)).toBe(true)
  expect(seen.filter(s => s.date === '2027-06-08').length).toBeGreaterThan(0)
})
