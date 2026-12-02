import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ShareTrip } from './ShareTrip'
import { TripOverview } from './TripOverview'
import { initialState, useStore } from '../state/store'
import { encodeShare, type SharePayload } from '../state/shareCode'
import type { Anchor } from '../domain/types'

beforeEach(() => { localStorage.clear(); useStore.setState(initialState(), false); vi.unstubAllGlobals() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const anchor: Anchor = { id: 'dining:1', kind: 'dining', label: 'Toothsome', start: '2027-06-18T23:00:00.000Z', parkId: 'usf' }
const hersCode = (o: Partial<SharePayload> = {}) =>
  encodeShare({ favourites: ['hers-1', 'hers-2'], dayOverrides: {}, customAnchors: {}, ...o })

const paste = (code: string) => {
  fireEvent.change(screen.getByLabelText('Paste the code they sent you'), { target: { value: code } })
  fireEvent.click(screen.getByRole('button', { name: 'Check the code' }))
}

// --- it is on the trip overview -------------------------------------------------------------------

test('Share and Import live on the trip overview, which is where trip-level decisions are', () => {
  render(<TripOverview />)
  expect(screen.getByRole('region', { name: 'Share with the other phone' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Make a code' })).toBeInTheDocument()
  expect(screen.getByLabelText('Paste the code they sent you')).toBeInTheDocument()
})

// --- making a code ---------------------------------------------------------------------------------

test('the code is made on request, shown in full, and says what is in it', () => {
  const s = useStore.getState()
  s.toggleFavourite('a'); s.toggleFavourite('b')
  s.setDayParks('2027-06-18', ['epcot'])
  s.addAnchor('2027-06-18', anchor)
  render(<ShareTrip />)
  fireEvent.click(screen.getByRole('button', { name: 'Make a code' }))
  expect(screen.getByText('2 favourites, 1 day change, 1 booking')).toBeInTheDocument()
  const box = screen.getByLabelText('Your share code') as HTMLTextAreaElement
  expect(box.value).toBe(encodeShare({
    favourites: ['a', 'b'], dayOverrides: { '2027-06-18': { parkIds: ['epcot'] } },
    customAnchors: { '2027-06-18': [anchor] },
  }))
  expect(box.readOnly).toBe(true)
})

test('the code carries no progress, whatever has been ticked off today', () => {
  const s = useStore.getState()
  s.toggleFavourite('a')
  s.markComplete('2027-06-18', 'ridden', { at: '2027-06-18T14:00:00.000Z', waited: 55 })
  s.markSkipped('2027-06-18', 'dropped')
  s.spendOneShot('2027-06-18', 'burned')
  render(<ShareTrip />)
  fireEvent.click(screen.getByRole('button', { name: 'Make a code' }))
  const code = (screen.getByLabelText('Your share code') as HTMLTextAreaElement).value
  const json = atob(code.replace(/-/g, '+').replace(/_/g, '/') + '=='.slice(0, (4 - (code.length % 4)) % 4))
  expect(json).toContain('"a"')
  for (const trace of ['ridden', 'dropped', 'burned']) expect(json, trace).not.toContain(trace)
})

test('with a share sheet the button sends, and says so', async () => {
  const share = vi.fn(() => Promise.resolve())
  vi.stubGlobal('navigator', { share })
  render(<ShareTrip />)
  fireEvent.click(screen.getByRole('button', { name: 'Make a code' }))
  const code = (screen.getByLabelText('Your share code') as HTMLTextAreaElement).value
  fireEvent.click(screen.getByRole('button', { name: 'Send the code' }))
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Sent.'))
  expect(share).toHaveBeenCalledWith(expect.objectContaining({ text: code }))
})

test('with no share sheet it falls back to the clipboard', async () => {
  const writeText = vi.fn(() => Promise.resolve())
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  render(<ShareTrip />)
  fireEvent.click(screen.getByRole('button', { name: 'Make a code' }))
  const code = (screen.getByLabelText('Your share code') as HTMLTextAreaElement).value
  fireEvent.click(screen.getByRole('button', { name: 'Copy the code' }))
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Copied.'))
  expect(writeText).toHaveBeenCalledWith(code)
})

test('with neither, the box itself is the fallback', () => {
  vi.stubGlobal('navigator', {})
  render(<ShareTrip />)
  fireEvent.click(screen.getByRole('button', { name: 'Make a code' }))
  fireEvent.click(screen.getByRole('button', { name: 'Select the code below' }))
  expect(screen.getByRole('status')).toHaveTextContent('Selected. Copy it and send it however you like.')
  expect((screen.getByLabelText('Your share code') as HTMLTextAreaElement).value).not.toBe('')
})

test('a share sheet that fails or is dismissed points at the box instead of dead-ending', async () => {
  vi.stubGlobal('navigator', { share: () => Promise.reject(new Error('dismissed')) })
  render(<ShareTrip />)
  fireEvent.click(screen.getByRole('button', { name: 'Make a code' }))
  fireEvent.click(screen.getByRole('button', { name: 'Send the code' }))
  await waitFor(() => expect(screen.getByRole('status'))
    .toHaveTextContent("That didn't work. The code is in the box below — select it and copy it."))
  expect((screen.getByLabelText('Your share code') as HTMLTextAreaElement).value).not.toBe('')
})

// --- importing -------------------------------------------------------------------------------------

test('a good code is summarised and applied only after a confirmation', () => {
  render(<ShareTrip />)
  paste(hersCode({ dayOverrides: { '2027-06-18': { parkIds: ['epcot'] } }, customAnchors: { '2027-06-18': [anchor] } }))
  expect(screen.getByText('This code has 2 favourites, 1 day change, 1 booking.')).toBeInTheDocument()
  // Nothing has happened yet.
  expect(useStore.getState().theirFavourites).toEqual([])
  expect(useStore.getState().dayOverrides).toEqual({})

  fireEvent.click(screen.getByRole('button', { name: 'Import it' }))
  expect(useStore.getState().theirFavourites).toEqual(['hers-1', 'hers-2'])
  expect(useStore.getState().dayOverrides).toEqual({ '2027-06-18': { parkIds: ['epcot'] } })
  expect(useStore.getState().customAnchors).toEqual({ '2027-06-18': [anchor] })
  expect(screen.getByRole('status')).toHaveTextContent('Imported: 2 favourites, 1 day change, 1 booking.')
})

test('Cancel leaves everything exactly as it was', () => {
  render(<ShareTrip />)
  paste(hersCode())
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(useStore.getState().theirFavourites).toEqual([])
  expect(screen.queryByRole('group', { name: 'Confirm the import' })).toBeNull()
})

test('a broken code says so and changes nothing', () => {
  useStore.getState().importShared({ favourites: ['already'], dayOverrides: {}, customAnchors: {} })
  render(<ShareTrip />)
  paste('this is not a code')
  expect(screen.getByRole('alert'))
    .toHaveTextContent("That code can't be read. Copy the whole thing — it is long — and paste it again.")
  expect(screen.queryByRole('button', { name: 'Import it' })).toBeNull()
  expect(useStore.getState().theirFavourites).toEqual(['already'])
})

test('a wrong-version code fails loudly and changes nothing', () => {
  render(<ShareTrip />)
  paste(btoa(JSON.stringify({ v: 7, favourites: ['x'], dayOverrides: {}, customAnchors: {} })))
  expect(screen.getByRole('alert')).toHaveTextContent('version 7')
  expect(useStore.getState().theirFavourites).toEqual([])
})

test('an empty box asks for the code rather than calling it broken', () => {
  render(<ShareTrip />)
  fireEvent.click(screen.getByRole('button', { name: 'Check the code' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Paste the code into the box first.')
})

test('a second import warns that it replaces the first, and then does', () => {
  useStore.getState().importShared({ favourites: ['old-1', 'old-2', 'old-3'], dayOverrides: {}, customAnchors: {} })
  render(<ShareTrip />)
  expect(screen.getByText(/3 favourites imported from the other phone/)).toBeInTheDocument()
  paste(hersCode())
  expect(screen.getByText('This replaces the 3 favourites imported last time. Your own stars are not touched.'))
    .toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Import it' }))
  expect(useStore.getState().theirFavourites).toEqual(['hers-1', 'hers-2'])
})

test('a first import carries no replace warning', () => {
  render(<ShareTrip />)
  paste(hersCode())
  expect(screen.queryByText(/replaces the/)).toBeNull()
})

// --- forgetting ---------------------------------------------------------------------------------------

test('the imported list can be forgotten, behind a confirmation, leaving your own stars alone', () => {
  useStore.getState().toggleFavourite('mine')
  useStore.getState().importShared({ favourites: ['hers-1', 'hers-2'], dayOverrides: { d: { decided: true } }, customAnchors: {} })
  render(<ShareTrip />)
  fireEvent.click(screen.getByRole('button', { name: 'Forget their list' }))
  const group = within(screen.getByRole('group', { name: 'Forget their list' }))
  expect(group.getByText('Forgets 2 of their picks and 1 day change. Your own stars are not touched.')).toBeInTheDocument()

  fireEvent.click(group.getByRole('button', { name: 'Keep it' }))
  expect(useStore.getState().theirFavourites).toEqual(['hers-1', 'hers-2'])

  fireEvent.click(screen.getByRole('button', { name: 'Forget their list' }))
  fireEvent.click(screen.getByRole('button', { name: 'Forget it' }))
  expect(useStore.getState().theirFavourites).toEqual([])
  expect(useStore.getState().favourites).toEqual(['mine'])
  expect(useStore.getState().dayOverrides).toEqual({})
  expect(screen.getByRole('status')).toHaveTextContent('Their list has been forgotten.')
})

test('with nothing imported there is nothing to forget', () => {
  render(<ShareTrip />)
  expect(screen.queryByRole('button', { name: 'Forget their list' })).toBeNull()
})

test('the confirmation names what will be kept because it was edited since, and the deed matches', () => {
  useStore.getState().importShared({ favourites: ['h1', 'h2'], dayOverrides: { '2027-06-18': { parkIds: ['epcot'] }, '2027-06-19': { parkIds: ['usf'] } }, customAnchors: {} })
  useStore.getState().setDayParks('2027-06-18', ['busch'])
  render(<ShareTrip />)
  fireEvent.click(screen.getByRole('button', { name: 'Forget their list' }))
  const group = within(screen.getByRole('group', { name: 'Forget their list' }))
  expect(group.getByText('Forgets 2 of their picks and 1 day change. Keeps the 18 Jun change, which you have edited since. Your own stars are not touched.')).toBeInTheDocument()
  fireEvent.click(group.getByRole('button', { name: 'Forget it' }))
  expect(useStore.getState().dayOverrides).toEqual({ '2027-06-18': { parkIds: ['busch'] } })
})

test('a code with day changes but no picks can still be forgotten', () => {
  useStore.getState().importShared({ favourites: [], dayOverrides: { '2027-06-18': { decided: true } }, customAnchors: {} })
  render(<ShareTrip />)
  fireEvent.click(screen.getByRole('button', { name: 'Forget their list' }))
  expect(screen.getByText('Forgets 1 day change. Your own stars are not touched.')).toBeInTheDocument()
})
