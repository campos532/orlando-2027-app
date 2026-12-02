import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Timeline } from './Timeline'
import { resetLastPark, resetRecordedFetches, type NextCardDeps } from './NextCard'
import { initialState, useStore } from '../state/store'
import type { Anchor, Attraction, LiveWait, ParkId, Showtime } from '../domain/types'

const DATE = '2027-06-07'
const NOW = '2027-06-07T14:10:00Z' // 10:10 in Orlando
const EPIC = { lat: 28.4727, lon: -81.47 }
const ride = (id: string, name: string): Attraction => ({ id, name, parkId: 'epic', kind: 'ATTRACTION', lat: EPIC.lat, lon: EPIC.lon })
const CATALOGUE = [ride('r1', 'Mario Kart'), ride('r2', 'Yoshi'), ride('r3', 'Stardust'), ride('r4', 'Hiccup')]

interface Setup { catalogue?: Attraction[]; waits?: LiveWait[]; showtimes?: Showtime[]; fetchedAt?: string; stale?: boolean; now?: string; fetchSchedule?: NextCardDeps['fetchSchedule'] }
const mount = (date: string, s: Setup = {}, preview = false) => {
  const catalogue = s.catalogue ?? CATALOGUE
  const deps: Partial<NextCardDeps> = {
    now: () => s.now ?? NOW, here: null, averages: {},
    fetchLive: async () => ({ waits: s.waits ?? [], showtimes: s.showtimes ?? [], fetchedAt: s.fetchedAt ?? '2027-06-07T14:09:00Z', stale: s.stale ?? false }),
    fetchChildren: async (p: ParkId) => catalogue.filter(a => a.parkId === p),
    fetchSchedule: s.fetchSchedule ?? (async () => null),
  }
  return render(<Timeline date={date} deps={deps} preview={preview} />)
}
const favAll = () => ['r1', 'r2', 'r3', 'r4'].forEach(id => useStore.getState().toggleFavourite(id))
const doneMario = () => useStore.getState().markComplete(DATE, 'r1', { at: '2027-06-07T13:40:00Z', waited: 20 })
const anchor = (a: Partial<Anchor>): Anchor => ({ id: 'x', kind: 'show', label: 'Dragon show', parkId: 'epic', start: '2027-06-07T17:40:00Z', end: '2027-06-07T18:00:00Z', ...a })

beforeEach(() => { localStorage.clear(); useStore.setState(initialState(), false); resetRecordedFetches(); resetLastPark() })
afterEach(cleanup)

test('completed items render struck through with the actual wait', async () => {
  favAll(); doneMario()
  mount(DATE)
  const name = await screen.findByText('Mario Kart')
  expect(name).toHaveStyle({ textDecoration: 'line-through' })
  expect(screen.getByText('posted wait 20 min')).toBeInTheDocument()
  // the rides still to do are not struck through
  expect(screen.getByText('Yoshi')).not.toHaveStyle({ textDecoration: 'line-through' })
})

test('the now-line renders with the drift figure', async () => {
  favAll(); doneMario()
  mount(DATE)
  // Mario Kart was due at 09:00 and they joined its queue at 09:40.
  expect(await screen.findByText('NOW · 40 MIN BEHIND')).toBeInTheDocument()
})

test('the figure says what it is measured against', async () => {
  favAll(); doneMario()
  mount(DATE)
  expect(await screen.findByText("vs this morning's plan")).toBeInTheDocument()
})

test('a dropped ride is shown dimmed and marked dropped', async () => {
  favAll(); useStore.getState().markSkipped(DATE, 'r2')
  mount(DATE)
  const row = (await screen.findByText('Yoshi')).closest('li')!
  expect(within(row).getByText('dropped')).toBeInTheDocument()
})

test('favourites that are all in other parks: says so, not "nothing favourited"', async () => {
  useStore.getState().toggleFavourite('elsewhere')
  mount(DATE)
  expect(await screen.findByText("None of your favourites are in today's parks.")).toBeInTheDocument()
  cleanup()
  useStore.setState(initialState(), false)
  mount(DATE)
  expect(await screen.findByText(/Nothing favourited yet/)).toBeInTheDocument()
})

test('ahead of schedule says ahead', async () => {
  favAll(); doneMario()
  mount(DATE, { now: '2027-06-07T13:20:00Z' })
  expect(await screen.findByText('NOW · 20 MIN AHEAD')).toBeInTheDocument()
})

test('anchors render with a fixed marker and their window', async () => {
  favAll()
  useStore.getState().addAnchor(DATE, anchor({}))
  mount(DATE)
  const row = (await screen.findByText('Dragon show')).closest('li')!
  expect(within(row).getByText('◆')).toBeInTheDocument()
  expect(within(row).getByText('13:40–14:00 · fixed')).toBeInTheDocument()
})

test('a finished anchor is still on the timeline, struck through', async () => {
  favAll()
  useStore.getState().addAnchor(DATE, anchor({ id: 'l', kind: 'dining', label: 'Lunch', start: '2027-06-07T13:50:00Z', end: '2027-06-07T14:00:00Z' }))
  mount(DATE)
  const lunch = await screen.findByText('Lunch')
  expect(lunch).toHaveStyle({ textDecoration: 'line-through' })
  const rows = screen.getAllByRole('listitem').map(li => li.textContent ?? '')
  const lunchAt = rows.findIndex(t => t.includes('Lunch'))
  const nowAt = rows.findIndex(t => /now/i.test(t))
  expect(lunchAt).toBeGreaterThanOrEqual(0)
  expect(lunchAt).toBeLessThan(nowAt)
})

test('times render park-local, not in the device timezone', async () => {
  favAll(); doneMario()
  mount(DATE)
  await screen.findByText('Mario Kart')
  // 13:40Z is 09:40 in Orlando. The plan restarts from now (14:10Z, 10:10): Yoshi, then 40 minutes on.
  expect(screen.getByText('09:40')).toBeInTheDocument()
  expect(screen.getByText('10:10')).toBeInTheDocument()
  expect(screen.getByText('10:50')).toBeInTheDocument()
  expect(screen.queryByText('13:40')).toBeNull()
  expect(screen.queryByText('14:10')).toBeNull()
})

const lateSetup: Setup = { now: '2027-06-08T01:00:00Z', catalogue: ['a', 'b', 'c', 'd', 'e'].map(id => ride(id, id.toUpperCase())) }
const favLate = () => ['a', 'b', 'c', 'd', 'e'].forEach(id => useStore.getState().toggleFavourite(id))

test('spilled items render in a warning offering to drop or move them', async () => {
  favLate()
  mount(DATE, lateSetup)
  const warn = await screen.findByRole('region', { name: 'No longer fits' })
  expect(within(warn).getAllByRole('listitem').map(li => li.textContent)).toEqual(
    ['B', 'C', 'D', 'E'].map(n => expect.stringContaining(n)))
  expect(within(warn).getByRole('button', { name: 'Drop B' })).toBeEnabled()
  expect(within(warn).getByRole('button', { name: 'Plan B on another day instead' })).toBeEnabled()
})

test('moving a spilled ride offers the other days at its park and records the move', async () => {
  favLate()
  mount(DATE, lateSetup)
  const warn = await screen.findByRole('region', { name: 'No longer fits' })
  await act(async () => { fireEvent.click(within(warn).getByRole('button', { name: 'Plan B on another day instead' })) })
  // Epic is also on 8 June; nothing else covers it
  const choices = within(screen.getByRole('group', { name: 'Plan B instead on' })).getAllByRole('button')
  expect(choices.map(b => b.textContent)).toEqual(['Tue 8 Jun'])
  await act(async () => { fireEvent.click(choices[0]) })
  expect(useStore.getState().skipped[DATE]).toEqual(['b'])
  expect(useStore.getState().skipped['2027-06-08']).toBeUndefined()
  expect(within(screen.getByRole('region', { name: 'No longer fits' })).queryByText('B')).toBeNull()
  // immediate feedback, so a missing row does not read as lost
  expect(within(screen.getByRole('region', { name: 'Just moved' })).getByText('Moved to Tue 8 Jun')).toBeInTheDocument()
})

test('semantics: planning on another day only drops it here; a day already at the park already plans it', async () => {
  favLate()
  mount(DATE, lateSetup)
  const warn = await screen.findByRole('region', { name: 'No longer fits' })
  await act(async () => { fireEvent.click(within(warn).getByRole('button', { name: 'Plan B on another day instead' })) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Tue 8 Jun' })) })
  // favourites are shared and never per-day: the only per-day change is the skip on this day
  expect(useStore.getState().favourites).toEqual(['a', 'b', 'c', 'd', 'e'])
  expect(useStore.getState().skipped).toEqual({ [DATE]: ['b'] })
})

test('a spilled ride whose park is on no other day cannot be moved, and says so', async () => {
  useStore.getState().applyDayParks({ '2027-06-08': ['usf'] })
  favLate()
  mount(DATE, lateSetup)
  const warn = await screen.findByRole('region', { name: 'No longer fits' })
  await act(async () => { fireEvent.click(within(warn).getByRole('button', { name: 'Plan B on another day instead' })) })
  expect(screen.getByText('No other day is at this park. Add the park to a day first.')).toBeInTheDocument()
})

test('dropping a spilled item removes it from the warning and records the decision', async () => {
  favLate()
  mount(DATE, lateSetup)
  const warn = await screen.findByRole('region', { name: 'No longer fits' })
  await act(async () => { fireEvent.click(within(warn).getByRole('button', { name: 'Drop B' })) })
  expect(useStore.getState().skipped[DATE]).toEqual(['b'])
  expect(within(screen.getByRole('region', { name: 'No longer fits' })).queryByText('B')).toBeNull()
})

test('nothing spilled: no warning', async () => {
  favAll()
  mount(DATE)
  await screen.findByText('Yoshi')
  expect(screen.queryByRole('region', { name: 'No longer fits' })).toBeNull()
})

test('an empty park shows no wait on the row, not "0 min"', async () => {
  favAll()
  const waits = ['r1', 'r2', 'r3', 'r4'].map(attractionId => ({ attractionId, waitMinutes: 0, isOpen: true, updatedAt: '2027-06-07T14:09:00Z' }))
  mount(DATE, { waits })
  const row = (await screen.findByText('Yoshi')).closest('li')!
  expect(row.textContent).not.toMatch(/\b0 min/)
})

test('waits that could not be refreshed are labelled as such, and old ones as too old', async () => {
  favAll()
  mount(DATE, { stale: true })
  expect(await screen.findByRole('status')).toHaveTextContent("(can't refresh right now)")
  cleanup()
  mount(DATE, { fetchedAt: '2027-06-07T12:00:00Z' })
  expect(await screen.findByText(/too old to use/)).toBeInTheDocument()
})

test('a day with no park, and a reservation-only day, say so instead of an empty list', async () => {
  mount('2027-06-05')
  expect(await screen.findByText('No park today.')).toBeInTheDocument()
  cleanup()
  mount('2027-06-06') // Discovery Cove: a reservation, no queues
  expect(await screen.findByText('No ride queues to plan today.')).toBeInTheDocument()
})

test('a malformed anchor does not take the screen down', async () => {
  favAll()
  useStore.getState().addAnchor(DATE, anchor({ id: 'bad', label: 'Bad one', start: 'noon' }))
  mount(DATE)
  expect(await screen.findByText('Yoshi')).toBeInTheDocument()
  expect(screen.queryByText('Bad one')).toBeNull()
})

// --- park hours ---------------------------------------------------------------------------------

test('published park hours bound the day: a park that closes in twenty minutes spills the rest', async () => {
  favAll()
  const fetchSchedule = vi.fn(async (_p: ParkId, d: string) => ({ date: d, opening: '2027-06-07T13:00:00Z', closing: '2027-06-07T14:30:00Z' }))
  mount(DATE, { fetchSchedule })
  expect(await screen.findByRole('region', { name: 'No longer fits' })).toBeInTheDocument()
  expect(fetchSchedule).toHaveBeenCalledWith('epic', DATE)
})

test('no published hours (the normal case until about May 2027) falls back quietly: no error, nothing spilled', async () => {
  favAll()
  const fetchSchedule = vi.fn(async () => null)
  mount(DATE, { fetchSchedule })
  expect(await screen.findByText('Stardust')).toBeInTheDocument()
  expect(fetchSchedule).toHaveBeenCalled()
  expect(screen.queryByRole('region', { name: 'No longer fits' })).toBeNull()
  expect(screen.queryByText(/couldn't|error|failed/i)).toBeNull()
})

test('a schedule request that fails is the same as no hours, not an error screen', async () => {
  favAll()
  mount(DATE, { fetchSchedule: async () => { throw new Error('offline') } })
  expect(await screen.findByText('Stardust')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'No longer fits' })).toBeNull()
  expect(screen.queryByText(/couldn't|error|failed/i)).toBeNull()
})

// --- a new day is a new screen --------------------------------------------------------------------

test('"Just moved" feedback does not follow the screen to another day', async () => {
  favLate()
  const { rerender } = mount(DATE, lateSetup)
  const warn = await screen.findByRole('region', { name: 'No longer fits' })
  await act(async () => { fireEvent.click(within(warn).getByRole('button', { name: 'Plan B on another day instead' })) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Tue 8 Jun' })) })
  expect(screen.getByRole('region', { name: 'Just moved' })).toBeInTheDocument()
  const deps: Partial<NextCardDeps> = { now: () => '2027-06-09T14:10:00Z', here: null, averages: {}, fetchSchedule: async () => null,
    fetchLive: async () => ({ waits: [], showtimes: [], fetchedAt: '2027-06-09T14:09:00Z', stale: false }),
    fetchChildren: async (p: ParkId) => CATALOGUE.filter(a => a.parkId === p) }
  await act(async () => { rerender(<Timeline date="2027-06-08" deps={deps} />) })
  expect(screen.queryByRole('region', { name: 'Just moved' })).toBeNull()
})

test('"behind" is measured against the published opening: a day that opened at 08:00, not the 09:00 guess', async () => {
  favAll(); doneMario()
  mount(DATE, { fetchSchedule: async (_p: ParkId, d: string) => ({ date: d, opening: '2027-06-07T12:00:00Z', closing: '2027-06-08T02:00:00Z' }) })
  // The first ride was due at 08:00, not the 09:00 fallback, and they joined its queue at 09:40:
  // 100 minutes late to start the day, where the fallback opening would have said 40.
  expect(await screen.findByText('NOW · 100 MIN BEHIND')).toBeInTheDocument()
})

test('a dropped row is dimmed by colour, not by an opacity that takes it to 3:1', async () => {
  favAll(); useStore.getState().markSkipped(DATE, 'r2')
  mount(DATE)
  const row = (await screen.findByText('Yoshi')).closest('li')!
  expect(within(row).getByText('dropped')).toBeInTheDocument()
  expect(row).not.toHaveStyle({ opacity: '0.55' })
})

test('the "add a booking time" prompt can be answered where it is asked, and then stops asking', async () => {
  const diner: Attraction = { id: 'f1', name: 'Leaky Cauldron', parkId: 'epic', kind: 'RESTAURANT', lat: EPIC.lat, lon: EPIC.lon }
  useStore.getState().toggleFavourite('f1')
  mount(DATE, { catalogue: [...CATALOGUE, diner] })
  expect(await screen.findByText('add the booking as a time on this day')).toBeInTheDocument()

  fireEvent.click(screen.getByLabelText('Add a booking time for Leaky Cauldron'))
  fireEvent.change(screen.getByLabelText('Booking time for Leaky Cauldron'), { target: { value: '19:30' } })
  fireEvent.click(screen.getByText('Save booking'))

  // The booking is pinned on the day, named after the restaurant it answers...
  const anchors = useStore.getState().customAnchors[DATE] ?? []
  expect(anchors.map(a => a.attractionId)).toEqual(['f1'])
  // ...and the prompt is gone rather than repeating at this park for the rest of the trip.
  expect(screen.queryByText('add the booking as a time on this day')).toBeNull()
  expect(screen.queryByLabelText('No time to plan these')).toBeNull()
})

test('a malformed booking time is refused in place, and the prompt stays', async () => {
  const diner: Attraction = { id: 'f1', name: 'Leaky Cauldron', parkId: 'epic', kind: 'RESTAURANT', lat: EPIC.lat, lon: EPIC.lon }
  useStore.getState().toggleFavourite('f1')
  mount(DATE, { catalogue: [...CATALOGUE, diner] })
  fireEvent.click(await screen.findByLabelText('Add a booking time for Leaky Cauldron'))
  fireEvent.click(screen.getByText('Save booking'))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter the time as HH:MM')
  expect(useStore.getState().customAnchors[DATE] ?? []).toEqual([])
})

test('a show whose last performance is past says so, and can be dropped so the day can end', async () => {
  const meet: Attraction = { id: 'm1', name: 'Meet Donkey Kong', parkId: 'epic', kind: 'SHOW', lat: EPIC.lat, lon: EPIC.lon }
  useStore.getState().toggleFavourite('m1')
  mount(DATE, { catalogue: [meet], showtimes: [{ attractionId: 'm1', start: '2027-06-07T13:00:00Z', label: 'Meet' }] })

  // The times WERE posted. "No times posted yet" would be a straight falsehood.
  expect(await screen.findByText("today's performances are over")).toBeInTheDocument()
  expect(screen.queryByText('no times posted yet')).toBeNull()
  expect(screen.getByText(/1 to go/)).toBeInTheDocument()

  // It can never be ticked (it never becomes NEXT UP), so without a way out it would sit in "to go"
  // for the rest of the day and "Everything on your list is done" could never be reached.
  fireEvent.click(screen.getByLabelText('Drop Meet Donkey Kong'))
  expect(screen.queryByLabelText('No time to plan these')).toBeNull()
  expect(screen.getByText(/0 to go/)).toBeInTheDocument()
})

// --- whose pick is whose ---------------------------------------------------------------------------

const importHers = (favourites: string[]) =>
  useStore.getState().importShared({ favourites, dayOverrides: {}, customAnchors: {} })

test('the timeline says whose pick each ride was, in words', async () => {
  useStore.getState().toggleFavourite('r1'); useStore.getState().toggleFavourite('r2')
  importHers(['r2', 'r3'])
  mount(DATE)
  const mario = await screen.findByText('Mario Kart', { exact: false })
  expect(mario.textContent).toBe('Mario Kart YOURS')
  expect(screen.getByText('Yoshi', { exact: false }).textContent).toBe('Yoshi BOTH')
  expect(screen.getByText('Stardust', { exact: false }).textContent).toBe('Stardust THEIRS')
  // Not starred by either: no mark at all.
  expect(screen.queryByText(/Hiccup/)).toBeNull()
})

test('her picks are planned, and a dropped one still says it was hers', async () => {
  importHers(['r3'])
  useStore.getState().markSkipped(DATE, 'r3')
  mount(DATE)
  expect((await screen.findByText('Stardust', { exact: false })).textContent).toBe('Stardust THEIRS')
  expect(screen.getByText('dropped')).toBeInTheDocument()
})

test('with nothing imported no ride is marked', async () => {
  favAll()
  mount(DATE)
  await screen.findByText('Mario Kart')
  for (const name of ['Mario Kart', 'Yoshi', 'Stardust', 'Hiccup']) {
    expect(screen.getByText(name, { exact: false }).textContent, name).toBe(name)
  }
})

test('"none of your favourites" does not fire when the only favourites are hers', async () => {
  importHers(['r1'])
  mount(DATE)
  await screen.findByText('Mario Kart', { exact: false })
  expect(screen.queryByText("Nothing favourited yet. Pick a few rides and today's plan builds itself.")).toBeNull()
})

// --- the same facts, to a screen reader ------------------------------------------------------------

test('every mark carries a spoken phrase, in the timeline and in the spill list', async () => {
  useStore.getState().toggleFavourite('a')
  importHers(['a', 'b'])
  mount(DATE, lateSetup)
  const warn = await screen.findByRole('region', { name: 'No longer fits' })
  // Spilled: A is on both lists, B is hers. Everything else is neither, so it has no mark.
  const marks = within(warn).getAllByRole('img').map(i => [i.closest('li')!.querySelector('span')!.firstChild!.textContent, i.getAttribute('aria-label')])
  expect(marks).toEqual(expect.arrayContaining([['B', 'their pick']]))
  const all = screen.getAllByRole('img').map(i => i.getAttribute('aria-label'))
  expect(all.sort()).toEqual(['their pick', 'you both picked it'])
})

test('a plain timeline row has no image role when there is no mark', async () => {
  favAll()
  mount(DATE)
  await screen.findByText('Mario Kart')
  expect(screen.queryAllByRole('img')).toEqual([])
})

test('a finished anchor says it has passed, and the diamond is not read out', async () => {
  favAll()
  useStore.getState().addAnchor(DATE, anchor({ id: 'l', kind: 'dining', label: 'Lunch', start: '2027-06-07T13:50:00Z', end: '2027-06-07T14:00:00Z' }))
  useStore.getState().addAnchor(DATE, anchor({ id: 'later', label: 'Dragon show' }))
  mount(DATE)
  const lunch = (await screen.findByText('Lunch')).closest('li')!
  expect(within(lunch).getByText(', already past')).toBeInTheDocument()
  expect(within(lunch).getByText('◆')).toHaveAttribute('aria-hidden', 'true')
  expect(within(screen.getByText('Dragon show').closest('li')!).queryByText(', already past')).toBeNull()
})

test('previewing: the spill warning still lists what no longer fits, but offers no Drop or move that would write to that date', async () => {
  favLate()
  mount(DATE, { ...lateSetup, now: NOW, fetchSchedule: async (_p: ParkId, d: string) => ({ date: d, opening: '2027-06-07T13:00:00Z', closing: '2027-06-07T14:30:00Z' }) }, true)
  const warn = await screen.findByRole('region', { name: 'No longer fits' })
  expect(within(warn).getAllByRole('listitem').length).toBeGreaterThan(0)
  expect(within(warn).queryAllByRole('button')).toHaveLength(0)
})

test('previewing: a starred restaurant still says it needs a booking, with no button to add one or drop it', async () => {
  const diner: Attraction = { id: 'f1', name: 'Leaky Cauldron', parkId: 'epic', kind: 'RESTAURANT', lat: EPIC.lat, lon: EPIC.lon }
  useStore.getState().toggleFavourite('f1')
  mount(DATE, { catalogue: [...CATALOGUE, diner] }, true)
  expect(await screen.findByText('add the booking as a time on this day')).toBeInTheDocument()
  expect(screen.queryByLabelText('Add a booking time for Leaky Cauldron')).toBeNull()
  expect(screen.queryByLabelText('Drop Leaky Cauldron')).toBeNull()
})

test('previewing: an empty day says "this day", not "today"', async () => {
  mount('2027-06-05', {}, true)
  expect(await screen.findByText('No park on this day.')).toBeInTheDocument()
})

// ---- the planner's "now" while previewing ----
const PAST_EVENING = '2027-06-08T01:00:00Z' // 21:00 in Orlando on DATE: the day is effectively over

test('previewing a day whose evening has passed plans it as a fresh morning, not as everything spilled', async () => {
  favLate()
  mount(DATE, { ...lateSetup, now: PAST_EVENING }, true)
  expect(await screen.findByRole('list', { name: 'The day' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'No longer fits' })).toBeNull()
  const times = within(screen.getByRole('list', { name: 'The day' })).getAllByRole('listitem').map(li => li.textContent)
  expect(times).toHaveLength(5)
  expect(times[0]).toContain('09:00')
  expect(screen.queryByText(/MIN BEHIND|MIN AHEAD/)).toBeNull()
})

test('the same evening NOT previewing is still the real clock: everything left no longer fits', async () => {
  favLate()
  mount(DATE, { ...lateSetup, now: PAST_EVENING })
  expect(await screen.findByRole('region', { name: 'No longer fits' })).toBeInTheDocument()
})

test('previewing a past day still shows what really happened on it', async () => {
  favLate()
  useStore.getState().markComplete(DATE, 'a', { at: '2027-06-07T13:30:00Z', waited: 20 })
  mount(DATE, { ...lateSetup, now: PAST_EVENING }, true)
  expect(await screen.findByText('A')).toHaveStyle({ textDecoration: 'line-through' })
  expect(screen.getByText('posted wait 20 min')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'No longer fits' })).toBeNull()
})
