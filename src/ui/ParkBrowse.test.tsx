import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { ParkBrowse } from './ParkBrowse'
import { initialState, useStore } from '../state/store'
import type { Attraction, ParkId, Showtime } from '../domain/types'

const NOW = '2027-06-07T14:10:00Z'
const P = { lat: 28.47, lon: -81.47 }
const a = (id: string, name: string, kind: Attraction['kind'], land?: string): Attraction =>
  ({ id, name, kind, parkId: 'epic', ...P, ...(land ? { land } : {}) })
const CATALOGUE = [
  a('r1', 'Mario Kart', 'ATTRACTION', 'Super Nintendo World'), a('r2', 'Yoshi', 'ATTRACTION', 'Super Nintendo World'),
  a('r3', 'Stardust', 'ATTRACTION', 'Celestial Park'),
  a('m1', 'Meet Mario and Luigi', 'SHOW', 'Super Nintendo World'), a('s1', 'Fyre Drill', 'SHOW', 'Celestial Park'),
  a('d1', 'Toadstool Cafe', 'RESTAURANT', 'Super Nintendo World'),
]
const mount = (o: { catalogue?: Attraction[]; showtimes?: Showtime[]; fail?: boolean; liveFail?: boolean; fetchedAt?: string; stale?: boolean } = {}) => {
  const catalogue = o.catalogue ?? CATALOGUE
  return render(<ParkBrowse parkId="epic" deps={{
    now: () => NOW,
    fetchChildren: async (p: ParkId) => { if (o.fail) throw new Error('offline'); return catalogue.filter(x => x.parkId === p) },
    fetchLive: async () => {
      if (o.liveFail) throw new Error('offline')
      return { waits: [], showtimes: o.showtimes ?? [], fetchedAt: o.fetchedAt ?? '2027-06-07T14:09:00Z', stale: o.stale ?? false }
    },
  }} />)
}

beforeEach(() => { localStorage.clear(); useStore.setState(initialState(), false) })
afterEach(cleanup)

test('groups a park by kind, with no land headings', async () => {
  mount()
  const rides = await screen.findByRole('region', { name: 'Rides' })
  expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toEqual(['Rides', 'Character meets', 'Shows', 'Restaurants'])
  expect(screen.queryByRole('heading', { level: 3 })).toBeNull()
  expect(within(rides).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(['Mario Kart', 'Stardust', 'Yoshi'])
  expect(within(rides).getByRole('button', { name: 'Mario Kart' })).toBeInTheDocument()
  expect(within(rides).queryByRole('button', { name: 'Toadstool Cafe' })).toBeNull()
  expect(within(screen.getByRole('region', { name: 'Restaurants' })).getByRole('button', { name: 'Toadstool Cafe' })).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Shows' })).getByRole('button', { name: 'Fyre Drill' })).toBeInTheDocument()
})

test('character meets appear under their own heading, not under Shows', async () => {
  mount()
  const meets = await screen.findByRole('region', { name: 'Character meets' })
  expect(within(meets).getByRole('button', { name: 'Meet Mario and Luigi' })).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Shows' })).queryByRole('button', { name: 'Meet Mario and Luigi' })).toBeNull()
})

test('tapping an item toggles the shared favourite', async () => {
  mount()
  const btn = await screen.findByRole('button', { name: 'Yoshi' })
  expect(btn).toHaveAttribute('aria-pressed', 'false')
  fireEvent.click(btn)
  expect(useStore.getState().favourites).toEqual(['r2'])
  expect(screen.getByRole('button', { name: 'Yoshi' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('button', { name: 'Yoshi' }))
  expect(useStore.getState().favourites).toEqual([])
})

test('a favourited item shows as favourited after remount', async () => {
  useStore.getState().toggleFavourite('m1')
  const first = mount()
  expect(await screen.findByRole('button', { name: 'Meet Mario and Luigi' })).toHaveAttribute('aria-pressed', 'true')
  first.unmount()
  mount()
  expect(await screen.findByRole('button', { name: 'Meet Mario and Luigi' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'Mario Kart' })).toHaveAttribute('aria-pressed', 'false')
})

test('renders from cache with no network: catalogue served, live feed down', async () => {
  mount({ liveFail: true })
  expect(await screen.findByRole('button', { name: 'Mario Kart' })).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Live show times unavailable.')
})

test('a catalogue that cannot be loaded says so', async () => {
  mount({ fail: true })
  expect(await screen.findByText("Couldn't load this park's list.")).toBeInTheDocument()
})

test('an empty catalogue says so', async () => {
  mount({ catalogue: [] })
  expect(await screen.findByText('Nothing listed for this park yet.')).toBeInTheDocument()
})

test('meet times show park-local when live, and nothing is shown when the park is closed', async () => {
  mount({ showtimes: [{ attractionId: 'm1', start: '2027-06-07T15:05:00Z', label: 'x' }] })
  const row = (await screen.findByRole('button', { name: 'Meet Mario and Luigi' })).closest('li')!
  expect(within(row).getByText('11:05')).toBeInTheDocument()
  cleanup()
  mount()
  const closed = (await screen.findByRole('button', { name: 'Meet Mario and Luigi' })).closest('li')!
  expect(closed.textContent).toBe('☆Meet Mario and Luigi')
})

test('stale live times say they are old rather than looking live', async () => {
  mount({ showtimes: [{ attractionId: 'm1', start: '2027-06-07T15:05:00Z', label: 'x' }], fetchedAt: '2027-06-07T12:00:00Z' })
  const row = (await screen.findByRole('button', { name: 'Meet Mario and Luigi' })).closest('li')!
  expect(within(row).queryByText('11:05')).toBeNull()
  expect(screen.getByRole('status')).toHaveTextContent('Show times too old to show. Last update 2 h ago.')
})

test('the favourites count is for this park and exact', async () => {
  useStore.getState().toggleFavourite('r1'); useStore.getState().toggleFavourite('m1'); useStore.getState().toggleFavourite('elsewhere')
  mount()
  expect(await screen.findByText('2 favourites here')).toBeInTheDocument()
})

test('switching park never shows the previous park\'s list under the new park\'s name', async () => {
  const ioa: Attraction = { id: 'i1', name: 'Hulk', kind: 'ATTRACTION', parkId: 'ioa', ...P }
  let release: (v: Attraction[]) => void = () => {}
  render(<ParkBrowse parkId="epic" deps={{
    now: () => NOW,
    fetchChildren: (p: ParkId) => p === 'epic' ? Promise.resolve(CATALOGUE) : new Promise<Attraction[]>(r => { release = r }),
    fetchLive: async () => ({ waits: [], showtimes: [], fetchedAt: '2027-06-07T14:09:00Z', stale: false }),
  }} />)
  await screen.findByRole('button', { name: 'Mario Kart' })
  fireEvent.click(screen.getByRole('button', { name: 'Islands of Adventure' }))
  expect(screen.getByText('Loading…')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Mario Kart' })).toBeNull()
  await act(async () => { release([ioa]) })
  expect(await screen.findByRole('button', { name: 'Hulk' })).toBeInTheDocument()
})

// --- whose pick is whose ---------------------------------------------------------------------------

const importHers = (favourites: string[]) =>
  useStore.getState().importShared({ favourites, dayOverrides: {}, customAnchors: {} })

test('each row says whose pick it is once a list has been imported', async () => {
  useStore.getState().toggleFavourite('r1'); useStore.getState().toggleFavourite('r2')
  importHers(['r2', 'r3'])
  mount()
  const rides = await screen.findByRole('region', { name: 'Rides' })
  // Alphabetical: Mario Kart (his), Stardust (hers), Yoshi (both).
  expect(within(rides).getAllByRole('button').map(b => b.textContent))
    .toEqual(['★Mario Kart YOURS', '☆Stardust THEIRS', '★Yoshi BOTH'])
})

test('a screen reader hears whose pick it is in the name, and the star as the toggle state', async () => {
  useStore.getState().toggleFavourite('r1'); useStore.getState().toggleFavourite('r2')
  importHers(['r2', 'r3'])
  mount()
  const rides = await screen.findByRole('region', { name: 'Rides' })
  expect(within(rides).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual([
    'Mario Kart, your pick', 'Stardust, their pick', 'Yoshi, you both picked it',
  ])
  expect(within(rides).getAllByRole('button').map(b => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'true'])
})

test('the star stays the owner\'s own list: starring hers makes it BOTH, not nothing', async () => {
  importHers(['r3'])
  mount()
  const row = await screen.findByRole('button', { name: 'Stardust, their pick' })
  expect(row.textContent).toBe('☆Stardust THEIRS')
  expect(row).toHaveAttribute('aria-pressed', 'false')
  fireEvent.click(row)
  expect(useStore.getState().favourites).toEqual(['r3'])
  expect(useStore.getState().theirFavourites).toEqual(['r3'])
  expect(screen.getByRole('button', { name: 'Stardust, you both picked it', pressed: true }).textContent).toBe('★Stardust BOTH')
  // Un-starring gives it back to her alone; it never leaves the imported list.
  fireEvent.click(screen.getByRole('button', { name: 'Stardust, you both picked it' }))
  expect(useStore.getState().theirFavourites).toEqual(['r3'])
  expect(screen.getByRole('button', { name: 'Stardust, their pick' }).textContent).toBe('☆Stardust THEIRS')
})

test('with nothing imported no row is marked and the sub-head is the old one', async () => {
  useStore.getState().toggleFavourite('r1')
  mount()
  const rides = await screen.findByRole('region', { name: 'Rides' })
  expect(within(rides).getAllByRole('button').map(b => b.textContent))
    .toEqual(['★Mario Kart', '☆Stardust', '☆Yoshi'])
  expect(screen.getByText('1 favourite here')).toBeInTheDocument()
})

test('the sub-head gives the three numbers once a list has been imported', async () => {
  useStore.getState().toggleFavourite('r1'); useStore.getState().toggleFavourite('r2')
  importHers(['r2', 'r3'])
  mount()
  await screen.findByRole('region', { name: 'Rides' })
  expect(screen.getByText('3 to plan here · 1 both, 1 yours, 1 theirs')).toBeInTheDocument()
})
