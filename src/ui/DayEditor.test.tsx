import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { DayEditor } from './DayEditor'
import { TripOverview } from './TripOverview'
import { initialState, STORAGE_KEY, useStore } from '../state/store'
import { buildDayPlan } from '../domain/planner'
import type { Attraction } from '../domain/types'

const D18 = '2027-06-18'
const D19 = '2027-06-19'
beforeEach(() => { localStorage.clear(); useStore.setState(initialState(), false) })
afterEach(cleanup)
const click = (el: HTMLElement) => act(() => { fireEvent.click(el) })

test('DayEditor can change a day\'s parks and the change persists', async () => {
  render(<DayEditor date={D18} />)
  click(screen.getByRole('checkbox', { name: 'Animal Kingdom' }))
  click(screen.getByRole('checkbox', { name: 'Volcano Bay' }))
  click(screen.getByRole('button', { name: 'Save parks' }))
  expect(useStore.getState().dayOverrides[D18]).toEqual({ parkIds: ['volcano'], decided: true })
  // survives a reload: what is in localStorage rehydrates into the same day
  const saved = localStorage.getItem(STORAGE_KEY)!
  cleanup() // unmount first: rehydrating under a mounted editor is an update outside act
  useStore.setState(initialState(), false)
  localStorage.setItem(STORAGE_KEY, saved)
  await useStore.persist.rehydrate()
  expect(useStore.getState().dayOverrides[D18]).toEqual({ parkIds: ['volcano'], decided: true })
})

test('saving with no park selected makes it a no-park day', () => {
  render(<DayEditor date={D18} />)
  click(screen.getByRole('checkbox', { name: 'Animal Kingdom' }))
  click(screen.getByRole('button', { name: 'Save parks' }))
  expect(useStore.getState().dayOverrides[D18]).toEqual({ parkIds: [], decided: true })
})

test('DayEditor can add a dining anchor that appears in that day\'s plan', () => {
  const date = '2027-06-08'
  render(<DayEditor date={date} />)
  fireEvent.change(screen.getByLabelText('Booking name'), { target: { value: 'Mythos' } })
  fireEvent.change(screen.getByLabelText('Time'), { target: { value: '12:00' } })
  click(screen.getByRole('button', { name: 'Add booking' }))
  const anchors = useStore.getState().customAnchors[date]
  expect(anchors).toHaveLength(1)
  expect(screen.getByText('12:00 Mythos')).toBeInTheDocument()
  const wants: Attraction[] = ['a', 'b'].map(id => ({ id, name: id, parkId: 'usf', kind: 'ATTRACTION', lat: 28.47, lon: -81.47 }))
  const plan = buildDayPlan({ date, parkIds: ['usf', 'epic'], anchors, wants, hours: null, live: [], averages: {}, startAt: '2027-06-08T13:00:00Z' })
  const pinned = plan.items.filter(i => i.type === 'anchor')
  expect(pinned).toHaveLength(1)
  expect(pinned[0].type === 'anchor' && pinned[0].anchor.start).toBe('2027-06-08T16:00:00.000Z')
})

test('a malformed time shows an error, adds nothing and does not crash', () => {
  render(<DayEditor date="2027-06-08" />)
  fireEvent.change(screen.getByLabelText('Booking name'), { target: { value: 'Mythos' } })
  fireEvent.change(screen.getByLabelText('Time'), { target: { value: '7pm' } })
  click(screen.getByRole('button', { name: 'Add booking' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter the time as HH:MM, for example 19:30.')
  expect(useStore.getState().customAnchors).toEqual({})
})

test('a stored anchor with a malformed time renders without crashing and can be removed', () => {
  const date = '2027-06-08'
  useStore.getState().addAnchor(date, { id: 'bad', kind: 'dining', label: 'Broken', start: 'tonight', parkId: 'usf' })
  render(<DayEditor date={date} />)
  expect(screen.getByText('Broken')).toBeInTheDocument()
  click(screen.getByRole('button', { name: 'Remove Broken' }))
  expect(useStore.getState().customAnchors).toEqual({})
})

test('a day with no park offers no booking form', () => {
  render(<DayEditor date="2027-06-15" />)
  expect(screen.queryByRole('button', { name: 'Add booking' })).toBeNull()
  expect(screen.getByText('Bookings are pinned into a park day. Pick a park above first.')).toBeInTheDocument()
})

test('DayEditor can swap Animal Kingdom and EPCOT between 18 and 19 June', () => {
  render(<DayEditor date={D18} />)
  fireEvent.change(screen.getByLabelText('Swap with'), { target: { value: D19 } })
  click(screen.getByRole('button', { name: 'Swap' }))
  const o = useStore.getState().dayOverrides
  expect(o[D18]).toEqual({ parkIds: ['epcot'], decided: true })
  expect(o[D19]).toEqual({ parkIds: ['animalkingdom'], decided: true })
  // the checkboxes follow the swap, so a later Save cannot undo it
  expect(screen.getByRole('checkbox', { name: 'EPCOT' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Animal Kingdom' })).not.toBeChecked()
  click(screen.getByRole('button', { name: 'Save parks' }))
  expect(useStore.getState().dayOverrides[D18]).toEqual({ parkIds: ['epcot'], decided: true })
  cleanup()
  render(<TripOverview />)
  const row = (d: string) => within(screen.getByRole('listitem', { name: new RegExp(`^${d}`) }))
  expect(row(D18).getByText('EPCOT')).toBeInTheDocument()
  expect(row(D19).getByText('Animal Kingdom')).toBeInTheDocument()
})

test('clearing a day asks first, then removes edits and bookings and the day is undecided again', () => {
  useStore.getState().applyDayParks({ [D18]: ['epcot'] })
  useStore.getState().addAnchor(D18, { id: 'k', kind: 'dining', label: 'Cafe', start: '2027-06-18T23:00:00.000Z', parkId: 'epcot' })
  render(<DayEditor date={D18} />)
  click(screen.getByRole('button', { name: 'Clear edits and bookings for this day' }))
  expect(screen.getByText('Back to the plan, and delete 1 booking?')).toBeInTheDocument()
  expect(useStore.getState().customAnchors[D18]).toHaveLength(1)
  click(screen.getByRole('button', { name: 'Keep' }))
  expect(useStore.getState().dayOverrides[D18]).toBeDefined()
  click(screen.getByRole('button', { name: 'Clear edits and bookings for this day' }))
  click(screen.getByRole('button', { name: 'Yes, clear' }))
  expect(useStore.getState().dayOverrides).toEqual({})
  expect(useStore.getState().customAnchors).toEqual({})
  expect(screen.getByRole('checkbox', { name: 'Animal Kingdom' })).toBeChecked()
  cleanup()
  render(<TripOverview />)
  expect(within(screen.getByRole('listitem', { name: /^2027-06-18/ })).getByText('Not decided yet')).toBeInTheDocument()
})
