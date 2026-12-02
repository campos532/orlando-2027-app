import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { NextCard, resetLastPark, resetRecordedFetches, type NextCardDeps } from './NextCard'
import { MIN_INTERVAL_MS } from '../api/themeparks'
import { walkMinutes } from '../domain/geo'
import { initialState, useStore } from '../state/store'
import type { Anchor, Attraction, LatLon, LiveWait, ParkId, WaitAverages } from '../domain/types'

const NOW = '2027-06-07T14:42:00Z' // 10:42 in Orlando
const FETCHED = '2027-06-07T14:40:00Z'
const DATE = '2027-06-07'

const EPIC: LatLon = { lat: 28.4727, lon: -81.47 }
const ride = (id: string, name: string, parkId: ParkId, at: LatLon, land?: string): Attraction =>
  ({ id, name, parkId, kind: 'ATTRACTION', lat: at.lat, lon: at.lon, ...(land ? { land } : {}) })
// 60 m north of a point is a 2 minute walk under the spec's walking model (1.35 path factor, 1 m/s).
const near = (p: LatLon): LatLon => ({ lat: p.lat + 0.00054, lon: p.lon })

const MINE = ride('mine', 'Mine-Cart Madness', 'epic', EPIC, 'Super Nintendo World')
const HICCUP = ride('hiccup', "Hiccup's Wing Gliders", 'epic', { lat: EPIC.lat + 0.002, lon: EPIC.lon })
const avg = (m: Record<string, number>): WaitAverages =>
  Object.fromEntries(Object.entries(m).map(([id, v]) => [id, { hours: Array(24).fill(v), samples: 10 }]))
const wait = (attractionId: string, waitMinutes: number | null, isOpen = true): LiveWait =>
  ({ attractionId, waitMinutes, isOpen, updatedAt: FETCHED })

interface Setup {
  catalogue: Attraction[]
  showtimes?: Array<{ attractionId: string; start: string; end?: string; label: string }>
  waits?: LiveWait[]
  averages?: WaitAverages
  here?: LatLon | null
  fetchedAt?: string
  stale?: boolean
  now?: string
}
function deps(s: Setup): Partial<NextCardDeps> & { fetchLive: ReturnType<typeof vi.fn> } {
  const fetchLive = vi.fn(async (p: ParkId) => {
    const own = new Set(s.catalogue.filter(a => a.parkId === p).map(a => a.id))
    return { waits: (s.waits ?? []).filter(w => own.has(w.attractionId)),
      showtimes: (s.showtimes ?? []).filter(t => own.has(t.attractionId)),
      fetchedAt: s.fetchedAt ?? FETCHED, stale: s.stale ?? false }
  })
  return {
    now: () => s.now ?? NOW,
    here: s.here ?? null,
    averages: s.averages ?? {},
    fetchLive,
    fetchChildren: async p => s.catalogue.filter(a => a.parkId === p),
  }
}
const show = (date: string, s: Setup, strict = false, preview = false) => {
  const d = deps(s)
  const ui = <NextCard date={date} deps={d} preview={preview} />
  render(strict ? <StrictMode>{ui}</StrictMode> : ui)
  return d
}
const state = () => useStore.getState()
/** The big number of a stat, exactly: toHaveTextContent is a substring match and "2" would pass "12". */
const statValue = (name: string) => screen.getByRole('group', { name }).firstElementChild!.textContent

beforeEach(() => { localStorage.clear(); useStore.setState(initialState(), false); resetRecordedFetches(); resetLastPark() })
afterEach(cleanup)

const twoRides: Setup = {
  catalogue: [MINE, HICCUP],
  averages: avg({ mine: 55, hiccup: 30 }),
  waits: [wait('mine', 15), wait('hiccup', 25)],
  here: near(EPIC),
}

test('renders the next planned item with wait, walk and usual wait', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, twoRides)
  expect(await screen.findByText('Mine-Cart Madness')).toBeInTheDocument()
  expect(screen.getByText('Super Nintendo World')).toBeInTheDocument()
  expect(statValue('Wait')).toBe('15')
  expect(statValue('Walk')).toBe('2')
  expect(statValue('Usual wait')).toBe('55')
  expect(screen.getByText("Hiccup's Wing Gliders")).toBeInTheDocument() // in the "then" list
})

// Hiccup is planned first (longer usual queue); Mine-Cart is later and currently 15 against a usual 55.
const swapSetup: Setup = {
  catalogue: [MINE, HICCUP],
  averages: avg({ mine: 55, hiccup: 70 }),
  waits: [wait('mine', 15), wait('hiccup', 60)],
  here: near(EPIC),
}

test('a swap proposal replaces the next item and says why it was pulled forward', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, swapSetup)
  expect(await screen.findByText(/pulled forward/i)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Mine-Cart Madness')
  expect(statValue('Wait')).toBe('15')
  expect(statValue('Walk')).toBe('2')
  expect(statValue('Usual wait')).toBe('55')
  // the planned slot is not listed a second time
  expect(screen.getAllByText('Mine-Cart Madness')).toHaveLength(1)
})

test('a swap card offers "Do it now" and "Not now", not In the queue / Skip', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, swapSetup)
  await screen.findByText(/pulled forward/i)
  expect(screen.getByRole('button', { name: 'Do it now' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument()
})

test('"Do it now" accepts the swap', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, swapSetup)
  fireEvent.click(await screen.findByRole('button', { name: 'Do it now' }))
  expect(state().completed[DATE]).toEqual(['mine'])
})

test('"Not now" declines the suggestion only: the ride stays planned, nothing is skipped, and it does not re-fire', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, swapSetup)
  fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))
  // recorded at the net it was declined: 55 usual - 15 now - 2 walk = 38
  expect(state().dismissedSwaps[DATE]).toEqual({ mine: 38 })
  expect(state().skipped[DATE]).toBeUndefined()
  expect(state().completed[DATE]).toBeUndefined()
  // back to the plan: hiccup is next, and mine is still listed at its scheduled slot
  expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent("Hiccup's Wing Gliders")
  expect(screen.queryByText(/pulled forward/i)).not.toBeInTheDocument()
  const then = screen.getByRole('list')
  expect(within(then).getByText('Mine-Cart Madness')).toBeInTheDocument()
})

test('a declined swap speaks again once it is materially better', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  state().dismissSwap(DATE, 'mine', 38)
  show(DATE, swapSetup)
  await screen.findByText('MIN WAIT')
  expect(screen.queryByText(/pulled forward/i)).not.toBeInTheDocument()
  cleanup()
  // wait drops 15 -> 0: net 53, which is 38 + 15
  show(DATE, { ...swapSetup, waits: [wait('mine', 0), wait('hiccup', 60)], fetchedAt: '2027-06-07T14:41:00Z' })
  expect(await screen.findByText(/pulled forward/i)).toBeInTheDocument()
})

test('declining the best swap lets the next-best candidate through', async () => {
  const THIRD = ride('third', 'Third Ride', 'epic', { lat: EPIC.lat - 0.002, lon: EPIC.lon })
  for (const id of ['mine', 'hiccup', 'third']) state().toggleFavourite(id)
  state().dismissSwap(DATE, 'mine', 38)
  show(DATE, { catalogue: [MINE, HICCUP, THIRD], averages: avg({ mine: 55, hiccup: 70, third: 50 }),
    waits: [wait('mine', 15), wait('hiccup', 60), wait('third', 10)], here: near(EPIC) })
  expect(await screen.findByText(/pulled forward/i)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Third Ride')
})

test('a past anchor with coordinates does not become the walking origin', async () => {
  state().toggleFavourite('mine')
  // finished at 10:00, 500 m from Mine-Cart: if it were the origin the walk would be ~9 minutes, not 2
  const past: Anchor = { id: 'p', kind: 'meet', label: 'Earlier meet', start: '2027-06-07T13:45:00Z', end: '2027-06-07T14:00:00Z',
    parkId: 'epic', lat: EPIC.lat + 0.0045, lon: EPIC.lon }
  useStore.setState({ customAnchors: { [DATE]: [past] } })
  show(DATE, twoRides)
  await screen.findByText('MIN WAIT')
  expect(within(screen.getByRole('group', { name: 'Walk' })).getByText('2')).toBeInTheDocument()
  expect(screen.queryByText(/Earlier meet/)).not.toBeInTheDocument()
})

test('walks after a completion are measured from where they are now, not the day start', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  const d = deps(twoRides)
  const { rerender } = render(<NextCard date={DATE} deps={d} />)
  fireEvent.click(await screen.findByRole('button', { name: 'In the queue' }))
  // they have walked to a spot 60 m from Hiccup's
  rerender(<NextCard date={DATE} deps={{ ...d, here: near(HICCUP) }} />)
  await waitFor(() => expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent("Hiccup's Wing Gliders"))
  expect(within(screen.getByRole('group', { name: 'Walk' })).getByText('2')).toBeInTheDocument()
})

const SW = ride('pt', 'Penguin Trek', 'seaworld', { lat: 28.41, lon: -81.46 })
const D12 = '2027-06-12'
const NOW12 = '2027-06-12T14:42:00Z'
const FETCHED12 = '2027-06-12T14:40:00Z'
const oneShot = (current: number, o: Partial<Setup> = {}): Setup => ({
  catalogue: [SW], now: NOW12, fetchedAt: FETCHED12, waits: [wait('pt', current)], ...o,
})
const seedPeak = () => useStore.setState({ observedWaits: { [D12]: { pt: [40, 50, 60] } } })

test('a one-shot proposal renders the spend prompt with the day peak', async () => {
  seedPeak()
  show(D12, oneShot(60))
  expect(await screen.findByText(/worst it's been today/i)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Penguin Trek')
  expect(statValue('Wait')).toBe('60')
  expect(screen.getByRole('button', { name: 'Spend it' })).toBeInTheDocument()
})

test('Spend it records the spend; Not now records the wait they said it at', async () => {
  seedPeak()
  show(D12, oneShot(60))
  fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))
  expect(state().dismissedOneShots[D12]).toEqual({ pt: 60 })
  expect(screen.queryByText(/worst it's been today/i)).not.toBeInTheDocument()
  cleanup()

  useStore.setState({ dismissedOneShots: {} })
  seedPeak()
  show(D12, oneShot(60, { fetchedAt: '2027-06-12T14:41:00Z' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Spend it' }))
  expect(state().spentOneShots[D12]).toEqual(['pt'])
})

test('a dismissed one-shot stays quiet at the same wait but speaks again once it is materially worse', async () => {
  seedPeak()
  state().dismissOneShot(D12, 'pt', 60)
  show(D12, oneShot(60))
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/as of/i))
  expect(screen.queryByText(/worst it's been today/i)).not.toBeInTheDocument()
  cleanup()
  show(D12, oneShot(75, { fetchedAt: '2027-06-12T14:41:00Z' }))
  expect(await screen.findByText(/worst it's been today/i)).toBeInTheDocument()
})

test('"In the queue" marks the shown attraction complete', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, twoRides)
  fireEvent.click(await screen.findByRole('button', { name: 'In the queue' }))
  expect(state().completed[DATE]).toEqual(['mine'])
  expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent("Hiccup's Wing Gliders")
})

test('"Skip" marks the shown attraction skipped and advances to the following item', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, twoRides)
  expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent('Mine-Cart Madness')
  fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
  expect(state().skipped[DATE]).toEqual(['mine'])
  expect(state().completed[DATE]).toBeUndefined()
  expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent("Hiccup's Wing Gliders")
})

test('with no favourites it invites the user to pick some instead of rendering empty', async () => {
  show(DATE, twoRides)
  expect(await screen.findByText(/nothing favourited/i)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument()
})

test('favourites in other parks do not count as favourites for this day', async () => {
  state().toggleFavourite('elsewhere')
  show(DATE, twoRides)
  expect(await screen.findByText(/nothing favourited/i)).toBeInTheDocument()
})

test('with everything done it says the day is finished', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  state().markComplete(DATE, 'mine'); state().markSkipped(DATE, 'hiccup')
  show(DATE, twoRides)
  expect(await screen.findByText(/everything on your list is done/i)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument()
})

test('on a non-park day it says so rather than showing a plan, and fetches nothing', () => {
  const d = show('2027-06-15', twoRides)
  expect(screen.getByText(/no park today/i)).toBeInTheDocument()
  expect(screen.getByText(/beach, wander/i)).toBeInTheDocument()
  expect(d.fetchLive).not.toHaveBeenCalled()
})

test('a reservation-only park day has no queue plan either', () => {
  show('2027-06-06', twoRides)
  expect(screen.getByText(/no ride queues to plan today/i)).toBeInTheDocument()
})

test('a date outside the trip is treated as a non-park day, not a crash', () => {
  show('2030-01-01', twoRides)
  expect(screen.getByText(/no park today/i)).toBeInTheDocument()
})

// --- staleness -------------------------------------------------------------------------------

test('says how old the waits are, never silently implying now', async () => {
  state().toggleFavourite('mine')
  show(DATE, { ...twoRides, fetchedAt: '2027-06-07T14:28:00Z', stale: true })
  expect(await screen.findByRole('status')).toHaveTextContent(/as of 14 min ago/i)
  expect(screen.getByRole('status')).toHaveTextContent(/can't refresh/i)
})

test('a fresh fetch is labelled as of its own age, without the cannot-refresh warning', async () => {
  state().toggleFavourite('mine')
  show(DATE, twoRides)
  const s = await screen.findByText(/as of 2 min ago/i)
  expect(s).not.toHaveTextContent(/can't refresh/i)
})

test('a 14-day-old open ride is not presented as live and cannot trigger a swap', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, { ...swapSetup, fetchedAt: '2027-05-24T14:40:00Z', stale: true })
  expect(await screen.findByRole('status')).toHaveTextContent(/14 days ago/i)
  expect(screen.queryByText(/pulled forward/i)).not.toBeInTheDocument()
  expect(screen.getByText('EST. WAIT')).toBeInTheDocument()
  expect(screen.queryByText('MIN WAIT')).not.toBeInTheDocument()
  // and it is not recorded as today's observation
  expect(state().observedWaits).toEqual({})
})

test('an unknown wait before the first fetch lands is labelled as an estimate, not live', async () => {
  state().toggleFavourite('mine')
  const never = new Promise<never>(() => {})
  render(<NextCard date={DATE} deps={{ ...deps(twoRides), fetchLive: () => never }} />)
  expect(await screen.findByText('EST. WAIT')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent(/checking live waits/i)
})

// --- numbers that could mislead ----------------------------------------------------------------

test('an empty park never prints "usually 0": usual shows a dash', async () => {
  state().toggleFavourite('mine')
  show(DATE, { catalogue: [MINE, HICCUP], waits: [wait('mine', 0), wait('hiccup', 0)], here: near(EPIC) })
  await screen.findByText('MIN WAIT')
  expect(statValue('Usual wait')).toBe('—')
})

test('a usual wait that is only a guess (no history) is not printed as "usual"', async () => {
  state().toggleFavourite('mine')
  show(DATE, { catalogue: [MINE], waits: [wait('mine', 40)], here: near(EPIC) }) // no averages: 30-min default
  await screen.findByText('MIN WAIT')
  expect(statValue('Usual wait')).toBe('—')
  })

test('with no position the walk is a dash, never a made-up number', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, { ...twoRides, here: null })
  await screen.findByText('MIN WAIT')
  expect(statValue('Walk')).toBe('—')
})

test('a closed ride says closed instead of a wait', async () => {
  state().toggleFavourite('mine')
  show(DATE, { ...twoRides, waits: [wait('mine', null, false)] })
  await waitFor(() => expect(statValue('Wait')).toBe('Closed'))
})

// --- position and park -------------------------------------------------------------------------

test('standing outside every park suppresses swaps and shows no walk', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, { ...swapSetup, here: { lat: EPIC.lat + 1, lon: EPIC.lon } })
  await screen.findByText('MIN WAIT')
  expect(screen.queryByText(/pulled forward/i)).not.toBeInTheDocument()
  expect(statValue('Walk')).toBe('—')
})

test('on a two-park day, standing in the second park plans from there and measures walks from there', async () => {
  const USF1 = ride('u1', 'Hulk Coaster', 'usf', { lat: 28.4722, lon: -81.4678 })
  const EP = ride('mine', 'Mine-Cart Madness', 'epic', { lat: 28.3550, lon: -81.4440 })
  state().toggleFavourite('u1'); state().toggleFavourite('mine')
  // usf and epic are ~13 km apart: a walk measured across them would read in the hundreds of minutes.
  show('2027-06-08', { catalogue: [USF1, EP], here: near(EP), waits: [wait('u1', 5), wait('mine', 40)],
    averages: avg({ u1: 90, mine: 40 }) })
  expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent('Mine-Cart Madness')
  expect(statValue('Walk')).toBe('2')
  expect(screen.queryByText(/pulled forward/i)).not.toBeInTheDocument()
})

// --- time ---------------------------------------------------------------------------------------

test('anchors in the list are shown in park-local time', async () => {
  state().toggleFavourite('mine')
  const meet: Anchor = { id: 'm', kind: 'meet', label: 'Meet Mario', start: '2027-06-07T15:30:00Z', end: '2027-06-07T15:45:00Z', parkId: 'epic' }
  useStore.setState({ customAnchors: { [DATE]: [meet] } })
  show(DATE, twoRides)
  const row = (await screen.findByText(/Meet Mario/)).closest('li')!
  expect(within(row).getByText('11:30')).toBeInTheDocument()
})

// --- recording ----------------------------------------------------------------------------------

test('StrictMode double-invoked effects record one fetch result once', async () => {
  show(DATE, { ...twoRides, waits: [wait('mine', 15)] }, true)
  await screen.findByText(/as of/i)
  expect(state().observedWaits[DATE]).toEqual({ mine: [15] })
})

test('a different fetch result is a new observation', async () => {
  show(DATE, { ...twoRides, waits: [wait('mine', 15)] })
  await screen.findByText(/as of 2 min/i)
  cleanup()
  show(DATE, { ...twoRides, waits: [wait('mine', 20)], fetchedAt: '2027-06-07T14:41:00Z' })
  await screen.findByText(/as of 1 min/i)
  expect(state().observedWaits[DATE].mine).toEqual([15, 20])
})

// --- touch and legibility -----------------------------------------------------------------------

test('buttons are at least 44px tall', async () => {
  state().toggleFavourite('mine')
  show(DATE, twoRides)
  for (const name of ['In the queue', 'Skip']) {
    const b = await screen.findByRole('button', { name })
    expect(parseInt(b.style.minHeight, 10)).toBeGreaterThanOrEqual(44)
    expect(parseInt(b.style.fontSize, 10)).toBeGreaterThanOrEqual(17)
  }
})

test('a fallback served after a failure is not recorded again as a new observation', async () => {
  state().toggleFavourite('mine')
  // same day, 25 minutes old: genuine data, but it was recorded when it was first fetched (possibly last session)
  show(DATE, { ...twoRides, fetchedAt: '2027-06-07T14:17:00Z', stale: true })
  await screen.findByText(/as of 25 min ago/i)
  expect(state().observedWaits).toEqual({})
})

test("a reading is only recorded against the day it was taken on", async () => {
  state().toggleFavourite('mine')
  // viewing the 8th with a fresh, non-stale reading taken at 22:59 on the 7th, park time
  show('2027-06-08', { ...twoRides, now: '2027-06-08T03:00:00Z', fetchedAt: '2027-06-08T02:59:00Z' })
  await screen.findByText(/as of 1 min ago/i)
  expect(state().observedWaits).toEqual({})
})

test('with no position a swap is still proposed but is not claimed as a net saving', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, { ...swapSetup, here: null })
  const reason = await screen.findByText(/pulled forward/i)
  expect(reason).toHaveTextContent(/of queueing, walk time unknown/i)
  expect(statValue('Walk')).toBe('—')
})

test('with a position the swap copy states the net saving without the caveat', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, swapSetup)
  expect((await screen.findByText(/pulled forward/i)).textContent).not.toMatch(/walk time unknown/i)
})

test('a malformed typed anchor does not take the screen down', async () => {
  state().toggleFavourite('mine')
  const bad: Anchor = { id: 'bad', kind: 'custom', label: 'Typo', start: 'half past noon', parkId: 'epic' }
  useStore.setState({ customAnchors: { [DATE]: [bad] } })
  show(DATE, twoRides)
  expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent('Mine-Cart Madness')
})

test('the age label keeps moving between polls', async () => {
  state().toggleFavourite('mine')
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    let now = NOW
    const d = { ...deps(twoRides), now: () => now }
    render(<NextCard date={DATE} deps={d} />)
    await screen.findByText(/as of 2 min ago/i)
    now = '2027-06-07T14:52:00Z'
    act(() => { vi.advanceTimersByTime(30_000) })
    expect(screen.getByRole('status')).toHaveTextContent(/as of 12 min ago/i)
    now = '2027-06-07T15:30:00Z' // 50 min after the reading: beyond the 30-minute cutoff
    act(() => { vi.advanceTimersByTime(30_000) })
    expect(screen.getByRole('status')).toHaveTextContent(/too old to use/i)
    expect(screen.getByText('EST. WAIT')).toBeInTheDocument()
  } finally { vi.useRealTimers() }
})

test('a favourited character meet is shown as the next thing and can be ticked off', async () => {
  const meet: Attraction = { id: 'dk', name: 'Meet Donkey Kong', parkId: 'epic', kind: 'SHOW', lat: EPIC.lat, lon: EPIC.lon }
  useStore.setState({ favourites: ['dk'] })
  show(DATE, { catalogue: [meet], showtimes: [{ attractionId: 'dk', start: '2027-06-07T15:30:00Z', label: 'Meet' }] })
  await screen.findByText('Meet Donkey Kong')
  expect(screen.getByText('NEXT UP')).toBeInTheDocument()
  expect(screen.getByText('11:30')).toBeInTheDocument()
  expect(screen.getByText(/1 to go/)).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Seen it' }))
  expect(state().completed[DATE]).toEqual(['dk'])
  await screen.findByText(/Everything on your list is done/)
})

test('a starred meet with no posted times is named rather than silently dropped', async () => {
  const meet: Attraction = { id: 'dk', name: 'Meet Donkey Kong', parkId: 'epic', kind: 'SHOW', lat: EPIC.lat, lon: EPIC.lon }
  useStore.setState({ favourites: ['dk'] })
  show(DATE, { catalogue: [meet] })
  await screen.findByText('Meet Donkey Kong')
  expect(screen.getByText('no times posted')).toBeInTheDocument()
  expect(screen.queryByText(/Everything on your list is done/)).toBeNull()
})

test('a failed ride list is an alert with a retry, not a dead end', async () => {
  const mine = ride('mine', 'Mine-Cart Madness', 'epic', EPIC)
  useStore.setState({ favourites: ['mine'] })
  let fail = true
  render(<NextCard date={DATE} deps={{
    now: () => NOW, here: null, averages: {},
    fetchLive: async () => ({ waits: [], showtimes: [], fetchedAt: FETCHED, stale: false }),
    fetchChildren: async () => { if (fail) throw new Error('offline'); return [mine] },
  }} />)
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent("Couldn't load the ride list.")
  expect(screen.getByText(/Trying again by itself/)).toBeInTheDocument()

  fail = false
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })) })
  expect(await screen.findByText('Mine-Cart Madness')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a failed ride list retries by itself on the live-poll interval', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    const mine = ride('mine', 'Mine-Cart Madness', 'epic', EPIC)
    useStore.setState({ favourites: ['mine'] })
    let fail = true
    render(<NextCard date={DATE} deps={{
      now: () => NOW, here: null, averages: {},
      fetchLive: async () => ({ waits: [], showtimes: [], fetchedAt: FETCHED, stale: false }),
      fetchChildren: async () => { if (fail) throw new Error('offline'); return [mine] },
    }} />)
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    // Nobody touches the phone; the signal comes back.
    fail = false
    await act(async () => { vi.advanceTimersByTime(MIN_INTERVAL_MS) })
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(screen.getByText('Mine-Cart Madness')).toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

// --- numbers and contrast that could mislead ---------------------------------------------------

test('the planner\'s bare 30-minute default is a dash, like USUAL, not an "estimate"', async () => {
  // No history, no live reading for anything in the park: the planner's figure is tier 3, a shrug.
  const mine = ride('mine', 'Mine-Cart Madness', 'epic', EPIC)
  state().toggleFavourite('mine')
  show(DATE, { catalogue: [mine], waits: [] })
  await screen.findByText('Mine-Cart Madness')
  expect(screen.getByText('EST. WAIT')).toBeInTheDocument()
  expect(statValue('Wait')).toBe('—')
  expect(statValue('Usual wait')).toBe('—')
})

test('an estimate backed by history is still shown as a number', async () => {
  const mine = ride('mine', 'Mine-Cart Madness', 'epic', EPIC)
  state().toggleFavourite('mine')
  show(DATE, { catalogue: [mine], waits: [], averages: avg({ mine: 45 }) })
  await screen.findByText('Mine-Cart Madness')
  expect(statValue('Wait')).toBe('45')
  expect(statValue('Usual wait')).toBe('45')
})

test('an estimate backed by today\'s park median is still shown as a number', async () => {
  const mine = ride('mine', 'Mine-Cart Madness', 'epic', EPIC)
  const other = ride('other', 'Stardust Racers', 'epic', EPIC)
  state().toggleFavourite('mine')
  // mine has no reading of its own; the park does, so the median is real data.
  show(DATE, { catalogue: [mine, other], waits: [wait('other', 50)] })
  await screen.findByText('Mine-Cart Madness')
  expect(statValue('Wait')).toBe('50')
})

test('the one-shot walk uses the domain walking model, not a copy of it', async () => {
  seedPeak()
  // 150 m away, where the spec's 1.35 path factor changes the answer: 4 minutes, not 3.
  const here = { lat: 28.41 + 0.00135, lon: -81.46 }
  show(D12, oneShot(60, { here }))
  await screen.findByText('SPEND YOUR SKIP?')
  expect(walkMinutes(here, SW)).toBe(4)
  expect(statValue('Walk')).toBe(String(walkMinutes(here, SW)))
})

test('muted rows are dimmed by colour, not by an opacity that takes them to 3:1', async () => {
  const mine = ride('mine', 'Mine-Cart Madness', 'epic', EPIC)
  const diner: Attraction = { id: 'diner', name: 'Toothsome Chocolate', parkId: 'epic', kind: 'RESTAURANT', lat: EPIC.lat, lon: EPIC.lon }
  state().toggleFavourite('mine'); state().toggleFavourite('diner')
  show(DATE, { catalogue: [mine, diner] })
  await screen.findByText('Mine-Cart Madness')
  // A favourited restaurant is a muted row: it is the one the old 0.55 opacity made hardest to read.
  const row = screen.getByText('Toothsome Chocolate').closest('li')!
  expect(within(row).getByText('add a booking time')).toBeInTheDocument()
  expect(row).not.toHaveStyle({ opacity: '0.55' })
})

test('the two "nothing left" states say which one they are, and "here" is only claimed when position is known', async () => {
  // Everything that is left is in the other park: that is not "nothing fits before closing".
  const usf = ride('usf1', 'Rip Ride Rockit', 'usf', { lat: 28.4722, lon: -81.4678 })
  const ioa = ride('ioa1', 'Hulk Coaster', 'ioa', { lat: 28.4722 + 0.0054, lon: -81.4678 })
  state().toggleFavourite('usf1')
  show('2027-06-10', { catalogue: [usf, ioa], now: '2027-06-10T22:00:00Z', fetchedAt: '2027-06-10T21:59:00Z',
    here: { lat: 28.4722 + 0.0054, lon: -81.4678 } })
  expect(await screen.findByText(/Everything left is in another park/)).toBeInTheDocument()
  expect(screen.queryByText(/Nothing else fits/)).toBeNull()
})

test('with position unknown the empty card says "today", never "here"', async () => {
  const mine = ride('mine', 'Mine-Cart Madness', 'epic', EPIC)
  state().toggleFavourite('mine')
  // Long past closing: nothing fits, and nobody knows where they are.
  show(DATE, { catalogue: [mine], now: '2027-06-08T03:00:00Z', fetchedAt: '2027-06-08T02:59:00Z', here: null })
  expect(await screen.findByText(/Nothing else fits before closing today\./)).toBeInTheDocument()
})

// --- whose pick is whose ---------------------------------------------------------------------------

const importHers = (favourites: string[]) =>
  state().importShared({ favourites, dayOverrides: {}, customAnchors: {} })

test('the THEN rows say whose pick each one is', async () => {
  state().toggleFavourite('mine')
  importHers(['mine', 'hiccup'])
  show(DATE, twoRides)
  await screen.findByText('Mine-Cart Madness')
  // Mine-Cart is on the card; Hiccup is the row under THEN, and it is hers alone. The row shows the
  // planner's expected wait for its slot (the 30 minute average), not the live reading.
  const row = screen.getByText("Hiccup's Wing Gliders").closest('li')!
  expect(row.textContent).toBe("Hiccup's Wing Gliders THEIRS30 min")
})

test('a row she starred and he did not is still planned and still counted', async () => {
  importHers(['hiccup'])
  show(DATE, twoRides)
  expect(await screen.findByText("Hiccup's Wing Gliders")).toBeInTheDocument()
  expect(screen.getByText('0 done · 1 to go')).toBeInTheDocument()
})

test('with nothing imported the rows read exactly as they did before', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, twoRides)
  await screen.findByText('Mine-Cart Madness')
  expect(screen.getByText("Hiccup's Wing Gliders").closest('li')!.textContent)
    .toBe("Hiccup's Wing Gliders30 min")
})

test('the THEN row says, in words, whose pick it is', async () => {
  state().toggleFavourite('mine')
  importHers(['mine', 'hiccup'])
  show(DATE, twoRides)
  await screen.findByText('Mine-Cart Madness')
  const row = screen.getByText("Hiccup's Wing Gliders").closest('li')!
  expect(within(row).getByRole('img')).toHaveAccessibleName('their pick')
})

// ---- previewing: the card is a look at a date, with no button that writes to that date's record ----
const noButtons = () => expect(screen.queryAllByRole('button')).toHaveLength(0)

test('previewing a swap card shows the proposal and offers no buttons', async () => {
  state().toggleFavourite('mine'); state().toggleFavourite('hiccup')
  show(DATE, swapSetup, false, true)
  await screen.findByText(/pulled forward/i)
  noButtons()
})

test('previewing a one-shot card shows the prompt and offers no buttons', async () => {
  useStore.setState({ observedWaits: { [D12]: { pt: [40, 50, 60] } } })
  show(D12, oneShot(60), false, true)
  expect(await screen.findByText(/worst it's been today/i)).toBeInTheDocument()
  noButtons()
})

test('previewing a show shows it as next with no Seen it / Skip', async () => {
  const meet: Attraction = { id: 'dk', name: 'Meet Donkey Kong', parkId: 'epic', kind: 'SHOW', lat: EPIC.lat, lon: EPIC.lon }
  useStore.setState({ favourites: ['dk'] })
  show(DATE, { catalogue: [meet], showtimes: [{ attractionId: 'dk', start: '2027-06-07T15:30:00Z', label: 'Meet' }] }, false, true)
  await screen.findByText('Meet Donkey Kong')
  noButtons()
})

test('previewing a plain ride shows it with no In the queue / Skip, and an empty day says "this day"', async () => {
  state().toggleFavourite('mine')
  show(DATE, twoRides, false, true)
  await screen.findByText('DO THIS NEXT')
  noButtons()
  cleanup()
  show('2027-06-05', twoRides, false, true)
  expect(await screen.findByText('No park on this day.')).toBeInTheDocument()
})
