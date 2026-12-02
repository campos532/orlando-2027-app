import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App'
import { resetLastPark, resetRecordedFetches } from './useDayData'
import { initialState, STORAGE_KEY, useStore } from '../state/store'
import type { Attraction, LiveWait, ParkId } from '../domain/types'
import type { DayDeps } from './useDayData'

const NOW = '2027-06-07T14:42:00Z' // 10:42 in Orlando, a day at Epic Universe
const FETCHED = '2027-06-07T14:40:00Z'
const DATE = '2027-06-07'
const EPIC = { lat: 28.4727, lon: -81.47 }
const ride = (id: string, name: string): Attraction => ({ id, name, parkId: 'epic', kind: 'ATTRACTION', lat: EPIC.lat, lon: EPIC.lon })
const CATALOGUE = [ride('mine', 'Mine-Cart Madness'), ride('hiccup', "Hiccup's Wing Gliders")]
const live = (id: string, w: number): LiveWait => ({ attractionId: id, waitMinutes: w, isOpen: true, updatedAt: FETCHED })

const deps = (over: Partial<DayDeps> = {}): Partial<DayDeps> => ({
  now: () => NOW, averages: {},
  fetchLive: async () => ({ waits: [live('mine', 15), live('hiccup', 25)], showtimes: [], fetchedAt: FETCHED, stale: false }),
  fetchChildren: async (p: ParkId) => CATALOGUE.filter(a => a.parkId === p),
  fetchSchedule: async () => null,
  ...over,
})

const touch = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }], changedTouches: [{ clientX: x, clientY: y }] })
/** A finger that lands at (x0, y0) and lifts at (x1, y1) on the pager. */
const swipe = (x0: number, y0: number, x1: number, y1: number) => {
  const pager = screen.getByRole('region', { name: 'Today' })
  fireEvent.touchStart(pager, touch(x0, y0))
  fireEvent.touchEnd(pager, touch(x1, y1))
}
const onCard = () => screen.queryByText('DO THIS NEXT') !== null
const onTimeline = () => screen.queryByRole('list', { name: 'The day' }) !== null

beforeEach(() => { localStorage.clear(); useStore.setState(initialState(), false); resetRecordedFetches(); resetLastPark(); useStore.getState().toggleFavourite('mine') })
afterEach(() => { cleanup(); vi.useRealTimers(); Reflect.deleteProperty(navigator, 'geolocation') })

test('App shows NextCard by default and Timeline on swipe left', async () => {
  render(<App deps={deps()} />)
  expect(await screen.findByText('DO THIS NEXT')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Mine-Cart Madness' })).toBeInTheDocument()
  expect(onTimeline()).toBe(false)

  await act(async () => { swipe(300, 400, 120, 410) })
  expect(await screen.findByRole('list', { name: 'The day' })).toBeInTheDocument()
  expect(onCard()).toBe(false)
})

test('a swipe right from the timeline returns to the card', async () => {
  render(<App deps={deps()} />)
  await screen.findByText('DO THIS NEXT')
  await act(async () => { swipe(300, 400, 120, 400) })
  await screen.findByRole('list', { name: 'The day' })
  await act(async () => { swipe(100, 400, 300, 400) })
  expect(await screen.findByText('DO THIS NEXT')).toBeInTheDocument()
  expect(onTimeline()).toBe(false)
})

test('a swipe right on the card, a short drag and a mostly vertical scroll do not change the pane', async () => {
  render(<App deps={deps()} />)
  await screen.findByText('DO THIS NEXT')
  await act(async () => { swipe(100, 400, 300, 400) }) // right, from the first pane: nowhere to go
  await act(async () => { swipe(300, 400, 270, 400) }) // too short
  await act(async () => { swipe(300, 200, 150, 500) }) // a scroll with some drift
  expect(onCard()).toBe(true)
  expect(onTimeline()).toBe(false)
})

test('the two panes are also reachable without swiping, by buttons at least 44px tall', async () => {
  render(<App deps={deps()} />)
  await screen.findByText('DO THIS NEXT')
  const toTimeline = screen.getByRole('button', { name: 'Timeline' })
  expect(parseInt(toTimeline.style.minHeight, 10)).toBeGreaterThanOrEqual(44)
  expect(screen.getByRole('button', { name: 'Next' })).toHaveAttribute('aria-pressed', 'true')
  await act(async () => { fireEvent.click(toTimeline) })
  expect(await screen.findByRole('list', { name: 'The day' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Timeline' })).toHaveAttribute('aria-pressed', 'true')
})

test('the tab bar reaches the trip, the park browser and the day editor, and Today comes back', async () => {
  render(<App deps={deps()} />)
  await screen.findByText('DO THIS NEXT')
  const bar = screen.getByRole('navigation', { name: 'Sections' })
  for (const b of within(bar).getAllByRole('button')) expect(parseInt(b.style.minHeight, 10)).toBeGreaterThanOrEqual(44)
  expect(within(bar).getAllByRole('button').map(b => b.textContent)).toEqual(['Today', 'Trip', 'Browse', 'Edit day'])

  await act(async () => { fireEvent.click(within(bar).getByRole('button', { name: 'Trip' })) })
  expect(screen.getByRole('list', { name: 'The trip' })).toBeInTheDocument()
  await act(async () => { fireEvent.click(within(bar).getByRole('button', { name: 'Browse' })) })
  // opens at today's park (Epic), not the first park in the list
  expect(await screen.findByRole('button', { name: 'Mine-Cart Madness', pressed: true })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Epic Universe' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByRole('list', { name: 'The trip' })).toBeNull()
  await act(async () => { fireEvent.click(within(bar).getByRole('button', { name: 'Edit day' })) })
  expect(screen.getByRole('button', { name: /Save/i })).toBeInTheDocument()
  await act(async () => { fireEvent.click(within(bar).getByRole('button', { name: 'Today' })) })
  expect(await screen.findByText('DO THIS NEXT')).toBeInTheDocument()
})

test("Edit on a day in the trip overview opens the editor for THAT day, not today's", async () => {
  render(<App deps={deps()} />)
  await screen.findByText('DO THIS NEXT')
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Trip' })) })
  const row = screen.getByRole('listitem', { name: /^2027-06-12/ })
  await act(async () => { fireEvent.click(within(row).getByRole('button', { name: /^Edit/ })) })
  expect(screen.getByRole('navigation', { name: 'Sections' })).toBeInTheDocument()
  expect(screen.getByText('SeaWorld', { selector: 'div' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Edit day' })).toHaveAttribute('aria-current', 'page')
})

test('the shell says when it is not showing today: before the trip', async () => {
  render(<App deps={deps({ now: () => '2026-11-30T09:00:00Z' })} />)
  expect(await screen.findByRole('status', { name: 'Which day' })).toHaveTextContent('The trip starts on 5 June. Showing day one.')
})

test('during the trip there is no such notice', async () => {
  render(<App deps={deps()} />)
  await screen.findByText('DO THIS NEXT')
  expect(screen.queryByRole('status', { name: 'Which day' })).toBeNull()
})

test('a denied location permission leaves the card working, with the walk unknown', async () => {
  let fail: (e: { code: number }) => void = () => {}
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
    watchPosition: (_ok: unknown, f: typeof fail) => { fail = f; return 1 }, clearWatch: () => {} } })
  render(<App deps={deps()} />)
  await screen.findByText('DO THIS NEXT')
  act(() => fail({ code: 1 }))
  expect(screen.getByRole('group', { name: 'Walk' }).firstElementChild!.textContent).toBe('—')
  expect(screen.getByRole('heading', { name: 'Mine-Cart Madness' })).toBeInTheDocument()
})

test('a good fix inside the park is passed down: the walk becomes a number', async () => {
  let ok: (p: { coords: { latitude: number; longitude: number; accuracy: number } }) => void = () => {}
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
    watchPosition: (o: typeof ok) => { ok = o; return 1 }, clearWatch: () => {} } })
  render(<App deps={deps()} />)
  await screen.findByText('DO THIS NEXT')
  act(() => ok({ coords: { latitude: EPIC.lat + 0.00054, longitude: EPIC.lon, accuracy: 15 } }))
  expect(screen.getByRole('group', { name: 'Walk' }).firstElementChild!.textContent).toBe('2')
  // and a vague one indoors does not replace it
  act(() => ok({ coords: { latitude: 10, longitude: 10, accuracy: 900 } }))
  expect(screen.getByRole('group', { name: 'Walk' }).firstElementChild!.textContent).toBe('2')
})

test('StrictMode double-invoked effects record a fetch once through the whole shell', async () => {
  render(<StrictMode><App deps={deps()} /></StrictMode>)
  await screen.findByText('DO THIS NEXT')
  await waitFor(() => expect(useStore.getState().observedWaits[DATE]).toBeDefined())
  expect(useStore.getState().observedWaits[DATE]).toEqual({ mine: [15], hiccup: [25] })
})

test('StrictMode records once on the timeline too, and swiping between panes does not record the same fetch again', async () => {
  render(<StrictMode><App deps={deps()} /></StrictMode>)
  await screen.findByText('DO THIS NEXT')
  await act(async () => { swipe(300, 400, 120, 400) })
  await screen.findByRole('list', { name: 'The day' })
  await act(async () => { swipe(100, 400, 300, 400) })
  await screen.findByText('DO THIS NEXT')
  expect(useStore.getState().observedWaits[DATE]).toEqual({ mine: [15], hiccup: [25] })
})

// --- offline ------------------------------------------------------------------------------------

test('App renders with fetch unavailable: the shell, the trip and the park browser all open, nothing throws', async () => {
  vi.stubGlobal('fetch', undefined)
  render(<StrictMode><App deps={{ now: () => NOW }} /></StrictMode>)
  // nothing cached and no network: the card says so plainly instead of failing
  expect(await screen.findByText("Couldn't load the ride list.")).toBeInTheDocument()
  const bar = screen.getByRole('navigation', { name: 'Sections' })
  await act(async () => { fireEvent.click(within(bar).getByRole('button', { name: 'Trip' })) })
  expect(within(screen.getByRole('list', { name: 'The trip' })).getAllByRole('listitem')).toHaveLength(16)
  await act(async () => { fireEvent.click(within(bar).getByRole('button', { name: 'Browse' })) })
  expect(bar).toBeInTheDocument()
  vi.unstubAllGlobals()
})

test('App renders the plan from what an earlier session cached when the network is gone', async () => {
  // What a previous launch left behind: the ride list and the last live waits, both old.
  const EPIC_ID = '12dbb85b-265f-44e6-bccf-f1faa17211fc'
  const put = (name: string, at: number, raw: unknown) =>
    localStorage.setItem(`tpw:v2:${name}:${EPIC_ID}`, JSON.stringify({ v: { at, raw }, exp: Date.now() + 14 * 86_400_000 }))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
  const at = Date.now() - 20 * 60_000
  put('children', Date.now() - 2 * 86_400_000, { children: [
    { id: 'mine', name: 'Mine-Cart Madness', entityType: 'ATTRACTION', location: { latitude: EPIC.lat, longitude: EPIC.lon } }] })
  put('live', at, { liveData: [{ id: 'mine', entityType: 'ATTRACTION', status: 'OPERATING', queue: { STANDBY: { waitTime: 40 } } }] })
  vi.stubGlobal('fetch', undefined)
  render(<App />) // the REAL api client, no injected deps
  expect(await screen.findByRole('heading', { name: 'Mine-Cart Madness' })).toBeInTheDocument()
  // the 20-minute-old reading says it is old and that it cannot be refreshed: the shell does not make it look live
  expect(screen.getByRole('status').textContent).toBe("Waits as of 20 min ago (can't refresh right now)")
  vi.unstubAllGlobals()
})

test('the shell renders when localStorage itself throws', async () => {
  const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
  render(<App deps={deps()} />)
  expect(await screen.findByText('DO THIS NEXT')).toBeInTheDocument()
  get.mockRestore(); set.mockRestore()
})

// --- persistence at boot (the zustand hydration hazard) ------------------------------------------

test('booting main.tsx hydrates the saved trip and keeps writing it back', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { favourites: ['saved-ride'], dayOverrides: { '2027-06-18': { parkIds: ['busch'], decided: true } } }, version: 1 }))
  document.body.innerHTML = '<div id="root"></div>'
  vi.resetModules()
  await act(async () => { await import('../main'); await new Promise(r => setTimeout(r, 50)) })
  const { useStore: boot } = await import('../state/store')
  // hydrated, with the saved values: not the empty initial state that a swallowed ReferenceError leaves
  expect(boot.getState().favourites).toEqual(['saved-ride'])
  expect(boot.getState().dayOverrides['2027-06-18']).toEqual({ parkIds: ['busch'], decided: true })
  expect(await screen.findByRole('navigation', { name: 'Sections' })).toBeInTheDocument()
  act(() => { boot.getState().toggleFavourite('another') })
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).state.favourites).toEqual(['saved-ride', 'another'])
  document.body.innerHTML = ''
})

// ---------- preview a day ----------
const PRE = '2026-12-02T10:00:00Z' // December: the app clamps to 5 June, a non-park day
const previewDay = async (date: string) => {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Trip' })) })
  const row = screen.getByRole('listitem', { name: new RegExp(`^${date}`) })
  await act(async () => { fireEvent.click(within(row).getByRole('button', { name: /^Preview/ })) })
}
const persisted = () => JSON.stringify({ s: useStore.getState().dayOverrides, c: useStore.getState().completed, k: useStore.getState().skipped,
  o: useStore.getState().observedWaits, p: useStore.getState().spentOneShots, a: useStore.getState().customAnchors, f: useStore.getState().favourites, ls: localStorage.getItem(STORAGE_KEY) })

test('previewing a park day shows that day, with one banner that says the queues are today\'s and not the clamp notice', async () => {
  render(<App deps={deps({ now: () => PRE })} />)
  await screen.findByRole('status', { name: 'Which day' })
  await previewDay('2027-06-07')
  expect(await screen.findByText('DO THIS NEXT')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Mine-Cart Madness' })).toBeInTheDocument()
  const banners = screen.getAllByRole('status', { name: 'Which day' })
  expect(banners).toHaveLength(1)
  expect(banners[0]).toHaveTextContent("Previewing Mon 7 Jun. Queue times are today's live waits, not that day's.Back to today")
  expect(screen.queryByText(/Showing day one/)).toBeNull()
})

test('Back to today returns to the clamped day with its own notice, and the timeline previews too', async () => {
  render(<App deps={deps({ now: () => PRE })} />)
  await previewDay('2027-06-07')
  await screen.findByText('DO THIS NEXT')
  fireEvent.click(screen.getByRole('button', { name: 'Timeline' }))
  expect(await screen.findByRole('list', { name: 'The day' })).toBeInTheDocument()
  expect(within(screen.getByRole('list', { name: 'The day' })).getByText('Mine-Cart Madness')).toBeInTheDocument()
  const back = screen.getByRole('button', { name: 'Back to today' })
  expect(back.style.minHeight).toBe('44px')
  await act(async () => { fireEvent.click(back) })
  expect(screen.getByRole('status', { name: 'Which day' })).toHaveTextContent('The trip starts on 5 June. Showing day one.')
  expect(screen.queryByRole('button', { name: 'Back to today' })).toBeNull()
})

test('previewing a non-park day says so instead of rendering an empty shell', async () => {
  render(<App deps={deps({ now: () => PRE })} />)
  await previewDay('2027-06-05')
  expect(await screen.findByText('No park on this day.')).toBeInTheDocument()
  expect(screen.queryByText('No park today.')).toBeNull()
  expect(screen.getByRole('status', { name: 'Which day' })).toHaveTextContent('Previewing Sat 5 Jun.')
})

test('a preview writes nothing: not to the store, not to localStorage, and a remount is back on today', async () => {
  const { unmount } = render(<App deps={deps({ now: () => PRE })} />)
  await screen.findByRole('status', { name: 'Which day' })
  const before = persisted()
  await previewDay('2027-06-07')
  await screen.findByText('DO THIS NEXT')
  fireEvent.click(screen.getByRole('button', { name: 'Timeline' }))
  await screen.findByRole('list', { name: 'The day' })
  expect(persisted()).toBe(before)
  unmount()
  render(<App deps={deps({ now: () => PRE })} />)
  expect(await screen.findByRole('status', { name: 'Which day' })).toHaveTextContent('Showing day one')
})

test('a preview is read-only: no tick, skip or drop buttons that would write to that date\'s real record', async () => {
  render(<App deps={deps({ now: () => PRE })} />)
  await previewDay('2027-06-07')
  await screen.findByText('DO THIS NEXT')
  for (const n of ['In the queue', 'Skip', 'Do it now', 'Spend it', 'Seen it']) expect(screen.queryByRole('button', { name: n })).toBeNull()
})

test('the same card off a preview still has its buttons', async () => {
  render(<App deps={deps()} />)
  await screen.findByText('DO THIS NEXT')
  expect(screen.getByRole('button', { name: 'In the queue' })).toBeInTheDocument()
})

test('during the trip a preview of another day replaces nothing about today afterwards', async () => {
  render(<App deps={deps()} />)
  await screen.findByText('DO THIS NEXT')
  await previewDay('2027-06-05')
  expect(await screen.findByText('No park on this day.')).toBeInTheDocument()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Back to today' })) })
  expect(await screen.findByText('DO THIS NEXT')).toBeInTheDocument()
  expect(screen.queryByRole('status', { name: 'Which day' })).toBeNull()
})

test("previewing today's own date during the trip is not a preview: no banner", async () => {
  render(<App deps={deps()} />)
  await screen.findByText('DO THIS NEXT')
  await previewDay(DATE)
  expect(await screen.findByText('DO THIS NEXT')).toBeInTheDocument()
  expect(screen.queryByRole('status', { name: 'Which day' })).toBeNull()
})

const LATE = '2027-06-08T01:00:00Z' // 21:00 on 7 June in Orlando
const timelineHtml = () => screen.getByRole('list', { name: 'The day' }).closest('main')!.innerHTML

test("during the trip, previewing today's own date renders byte-for-byte what not previewing renders", async () => {
  useStore.getState().toggleFavourite('hiccup')
  const a = render(<App deps={deps({ now: () => LATE })} />)
  fireEvent.click(screen.getByRole('button', { name: 'Timeline' }))
  await screen.findByRole('list', { name: 'The day' })
  const plain = timelineHtml()
  expect(plain).toContain('No longer fits') // the real clock: the evening is over
  a.unmount()
  render(<App deps={deps({ now: () => LATE })} />)
  await previewDay(DATE)
  fireEvent.click(screen.getByRole('button', { name: 'Timeline' }))
  await screen.findByRole('list', { name: 'The day' })
  expect(timelineHtml()).toBe(plain)
  expect(screen.queryByRole('status', { name: 'Which day' })).toBeNull()
})

test('during the trip, previewing an earlier day is a morning plan while today stays on the real clock', async () => {
  useStore.getState().toggleFavourite('hiccup')
  render(<App deps={deps({ now: () => '2027-06-09T16:00:00Z' })} />)
  await previewDay('2027-06-07')
  fireEvent.click(screen.getByRole('button', { name: 'Timeline' }))
  await screen.findByRole('list', { name: 'The day' })
  expect(screen.queryByText(/No longer fits/)).toBeNull()
})

test("previewing a June day from December still uses today's live waits: a reading's age is judged against the real clock", async () => {
  const fetchedAt = '2026-12-02T09:59:00Z'
  render(<App deps={deps({ now: () => PRE, fetchLive: async () => ({ waits: [{ attractionId: 'mine', waitMinutes: 15, isOpen: true, updatedAt: fetchedAt }], showtimes: [], fetchedAt, stale: false }) })} />)
  await previewDay('2027-06-07')
  await screen.findByText('DO THIS NEXT')
  expect(screen.getByText('MIN WAIT')).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Wait' }).firstElementChild!.textContent).toBe('15')
})

test('during the trip, the card for an earlier day is a morning plan too, not "nothing fits before closing"', async () => {
  render(<App deps={deps({ now: () => '2027-06-09T16:00:00Z' })} />)
  await previewDay('2027-06-07')
  expect(await screen.findByText('DO THIS NEXT')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Mine-Cart Madness' })).toBeInTheDocument()
})
