// Needs a day on which a one-shot and a swap are both available, which the real pass table never
// produces (every pass-covered ride is excluded from swaps). So the pass for one date is faked.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('../data/passes', () => ({
  passFor: (date: string) => date === '2027-06-07'
    ? { kind: 'unlimited_with_oneshots', parkIds: ['epic'], coveredAttractionIds: ['spend'],
        oneShotAttractionNames: ['Spendable'], assumedWaitMinutes: 10 }
    : { kind: 'none', parkIds: [], coveredAttractionIds: [], oneShotAttractionNames: [], assumedWaitMinutes: 0 },
}))

import { NextCard, resetLastPark, resetRecordedFetches } from './NextCard'
import { initialState, useStore } from '../state/store'
import type { Attraction, LiveWait } from '../domain/types'

const at = (id: string, name: string, dlat: number): Attraction =>
  ({ id, name, parkId: 'epic', kind: 'ATTRACTION', lat: 28.4727 + dlat, lon: -81.47 })
const catalogue = [at('spend', 'Spendable', 0), at('big', 'Big Coaster', 0.002), at('quick', 'Quick Ride', 0.004)]
const wait = (attractionId: string, waitMinutes: number): LiveWait =>
  ({ attractionId, waitMinutes, isOpen: true, updatedAt: '2027-06-07T14:40:00Z' })
const averages = Object.fromEntries([['big', 70], ['quick', 55], ['spend', 20]]
  .map(([id, v]) => [id, { hours: Array(24).fill(v), samples: 10 }]))

beforeEach(() => {
  localStorage.clear(); resetRecordedFetches(); resetLastPark()
  useStore.setState({ ...initialState(), favourites: ['big', 'quick'],
    observedWaits: { '2027-06-07': { spend: [30, 40, 60] } } }, false)
})
afterEach(cleanup)

const deps = (waits: LiveWait[]) => ({
  now: () => '2027-06-07T14:42:00Z', here: { lat: 28.4727, lon: -81.47 }, averages,
  fetchLive: async () => ({ waits, showtimes: [], fetchedAt: '2027-06-07T14:40:00Z', stale: false }),
  fetchChildren: async () => catalogue,
})

test('a one-shot proposal outranks a swap proposal', async () => {
  // big is planned first; quick (usual 55, now 10) would be a swap; spend is at its day's worst.
  render(<NextCard date="2027-06-07" deps={deps([wait('spend', 60), wait('big', 60), wait('quick', 10)])} />)
  expect(await screen.findByText(/worst it's been today/i)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Spendable')
  expect(screen.queryByText(/pulled forward/i)).not.toBeInTheDocument()
})

test('once the one-shot is spent the swap proposal takes its place', async () => {
  useStore.getState().spendOneShot('2027-06-07', 'spend')
  render(<NextCard date="2027-06-07" deps={deps([wait('spend', 60), wait('big', 60), wait('quick', 10)])} />)
  expect(await screen.findByText(/pulled forward/i)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Quick Ride')
})
