import { describe, expect, test } from 'vitest'
import { proposeOneShot } from './oneshot'
import { SWAP_THRESHOLD_MINUTES } from './swaps'
import { passFor } from '../data/passes'
import type { Attraction, LiveWait, ParkId } from './types'

const gwazi: Attraction = { id: 'gwazi', parkId: 'busch', name: 'Iron Gwazi', kind: 'ATTRACTION', lat: 28.03, lon: -82.42 }
const other: Attraction = { id: 'cheetah', parkId: 'busch', name: 'Cheetah Hunt', kind: 'ATTRACTION', lat: 28.03, lon: -82.42 }
const penguin: Attraction = { id: 'penguin', parkId: 'seaworld', name: 'Penguin Trek', kind: 'ATTRACTION', lat: 28.4, lon: -81.46 }
const attractions = [gwazi, other, penguin]

const live = (attractionId: string, waitMinutes: number | null, isOpen = true): LiveWait =>
  ({ attractionId, waitMinutes, isOpen, updatedAt: '' })

const base = () => ({
  date: '2027-06-14', park: 'busch' as ParkId,
  live: [live('gwazi', 75), live('cheetah', 90)],
  observedToday: { gwazi: [20, 35, 50], cheetah: [10, 20, 30] } as Record<string, number[]>,
  spent: new Set<string>(), attractions,
})

describe('proposeOneShot', () => {
  test('proposes spending when current wait is the worst observed today', () => {
    expect(proposeOneShot(base())).toEqual({ attractionId: 'gwazi', currentWait: 75 })
  })
  test('proposes when current equals the peak', () => {
    const a = base(); a.observedToday.gwazi = [20, 75, 50]
    expect(proposeOneShot(a)?.attractionId).toBe('gwazi')
  })
  test('does not propose below the day peak', () => {
    const a = base(); a.observedToday.gwazi = [20, 80, 50]
    expect(proposeOneShot(a)).toBeNull()
  })
  test('does not propose an already-spent one-shot', () => {
    const a = base(); a.spent = new Set(['gwazi'])
    expect(proposeOneShot(a)).toBeNull()
  })
  test('does not propose on a day with no one-shots', () => {
    expect(proposeOneShot({ ...base(), date: '2027-06-13' })).toBeNull()
  })
  test('does not propose with fewer than 3 observations today', () => {
    const a = base(); a.observedToday.gwazi = [20, 50]
    expect(proposeOneShot(a)).toBeNull()
    a.observedToday.gwazi = []
    expect(proposeOneShot(a)).toBeNull()
    delete a.observedToday.gwazi
    expect(proposeOneShot(a)).toBeNull()
  })
  test('never proposes a closed ride, even with a high wait', () => {
    const a = base(); a.live = [live('gwazi', 75, false)]
    expect(proposeOneShot(a)).toBeNull()
  })
  test('never proposes a null wait, and does not treat it as zero', () => {
    const a = base(); a.live = [live('gwazi', null)]
    expect(proposeOneShot(a)).toBeNull()
  })
  test('negative observations are junk, not a baseline', () => {
    const a = base(); a.observedToday.gwazi = [-5, -5, -5]
    expect(proposeOneShot(a)).toBeNull()
  })
  test('ignores non-finite observations when counting', () => {
    const a = base(); a.observedToday.gwazi = [20, NaN, 50]
    expect(proposeOneShot(a)).toBeNull()
  })
  test('does not propose a one-shot from another park', () => {
    expect(proposeOneShot({ ...base(), park: 'seaworld' })).toBeNull()
  })
  test('does not propose a ride with no live reading', () => {
    expect(proposeOneShot({ ...base(), live: [] })).toBeNull()
  })
  test('does not propose a non-one-shot ride even at its peak', () => {
    const a = base(); a.live = [live('cheetah', 90)]
    expect(proposeOneShot(a)).toBeNull()
  })
  test('with several candidates proposes the longest current wait', () => {
    const a = { ...base(), date: '2027-06-12', park: 'seaworld' as ParkId }
    const p2: Attraction = { ...penguin, id: 'pipeline', name: 'Pipeline: The Surf Coaster' }
    a.attractions = [penguin, p2]
    a.live = [live('penguin', 40), live('pipeline', 60)]
    a.observedToday = { penguin: [10, 20, 30], pipeline: [10, 20, 30] }
    expect(proposeOneShot(a)?.attractionId).toBe('pipeline')
    // Order must not matter: the longest wait wins even when listed first.
    a.attractions = [p2, penguin]
    a.live = [live('pipeline', 60), live('penguin', 40)]
    expect(proposeOneShot(a)?.attractionId).toBe('pipeline')
  })
  describe('saving floor (current - assumed >= swap threshold)', () => {
    const floor = passFor('2027-06-14').assumedWaitMinutes + SWAP_THRESHOLD_MINUTES
    const at = (obs: number[], now: number) => {
      const a = base(); a.observedToday.gwazi = obs; a.live = [live('gwazi', now)]
      return proposeOneShot(a)
    }
    test('floor is derived: 25 on these days', () => expect(floor).toBe(25))
    test('zero-minute flat day never fires', () => expect(at([0, 0, 0], 0)).toBeNull())
    test('flat 5-minute day never fires', () => expect(at([5, 5, 5], 5)).toBeNull())
    test('one minute under the boundary does not fire', () => expect(at([5, 10, 20], floor - 1)).toBeNull())
    test('exactly at the boundary fires', () => expect(at([5, 10, 20], floor)?.currentWait).toBe(floor))
  })
})
