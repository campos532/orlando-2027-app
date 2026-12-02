import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { TripOverview } from './TripOverview'
import { initialState, useStore } from '../state/store'

beforeEach(() => { localStorage.clear(); useStore.setState(initialState(), false) })
afterEach(cleanup)

const rowOf = (date: string) => screen.getByRole('listitem', { name: new RegExp(`^${date}`) })

test('lists all 16 dates with hotel, park and pass', () => {
  render(<TripOverview />)
  const days = within(screen.getByRole('list', { name: 'The trip' })).getAllByRole('listitem')
  expect(days).toHaveLength(16)
  const r = within(rowOf('2027-06-10'))
  expect(r.getByText('Thu 10 Jun')).toBeInTheDocument()
  expect(r.getByText('Royal Pacific')).toBeInTheDocument()
  expect(r.getByText('Universal Studios Florida, Islands of Adventure')).toBeInTheDocument()
  expect(r.getByText('Unlimited queue-skip · Universal Studios Florida, Islands of Adventure')).toBeInTheDocument()
})

test('undecided days are marked as undecided', () => {
  render(<TripOverview />)
  expect(within(rowOf('2027-06-18')).getByText('Not decided yet')).toBeInTheDocument()
  expect(within(rowOf('2027-06-19')).getByText('Not decided yet')).toBeInTheDocument()
  expect(within(rowOf('2027-06-17')).queryByText('Not decided yet')).toBeNull()
  expect(screen.getAllByText('Not decided yet')).toHaveLength(2)
})

test('a day settled in the editor loses the undecided mark', () => {
  useStore.getState().applyDayParks({ '2027-06-18': ['epcot'] })
  render(<TripOverview />)
  expect(within(rowOf('2027-06-18')).queryByText('Not decided yet')).toBeNull()
  expect(within(rowOf('2027-06-18')).getByText('EPCOT')).toBeInTheDocument()
})

test('extras render with the Discovery Cove package coverage noted', () => {
  render(<TripOverview />)
  const extras = screen.getByRole('region', { name: 'Extras bought' })
  expect(within(extras).getByText('Discovery Cove Ultimate package')).toBeInTheDocument()
  expect(within(extras).getByText('Covers SeaWorld Orlando, Aquatica Orlando, Busch Gardens Tampa · 12 Jun, 13 Jun, 14 Jun')).toBeInTheDocument()
  // The repo is public, so the Trip screen must show what you have without
  // showing what it cost.
  expect(extras.textContent ?? '').not.toMatch(/[$\u20ac]\s*\d/)
})

test('choosing a day calls onEdit with its date', () => {
  const got: string[] = []
  render(<TripOverview onEdit={d => got.push(d)} />)
  within(rowOf('2027-06-18')).getByRole('button', { name: /Edit/ }).click()
  expect(got).toEqual(['2027-06-18'])
})

test('the trip screen says what state the wait-time history is in', () => {
  render(<TripOverview />)
  const section = screen.getByRole('region', { name: 'Wait-time history' })
  expect(within(section).getByText(/Usual waits: \d+ reading/)).toBeInTheDocument()
  expect(within(section).getByText(/last collected /)).toBeInTheDocument()
})

test('every day has a Preview button at least 44px tall that reports its date', () => {
  const got: Array<string | null> = []
  render(<TripOverview onPreview={d => got.push(d)} />)
  const btn = within(rowOf('2027-06-12')).getByRole('button', { name: 'Preview Sat 12 Jun' })
  expect(btn.style.minHeight).toBe('44px')
  btn.click()
  expect(got).toEqual(['2027-06-12'])
  expect(screen.getAllByRole('button', { name: /^Preview / })).toHaveLength(16)
})

test('the previewed day offers to stop, and the others still offer to preview', () => {
  const got: Array<string | null> = []
  render(<TripOverview onPreview={d => got.push(d)} previewing="2027-06-12" />)
  const on = within(rowOf('2027-06-12')).getByRole('button', { name: 'Stop previewing Sat 12 Jun' })
  expect(on).toHaveAttribute('aria-pressed', 'true')
  on.click()
  expect(got).toEqual([null])
  expect(screen.getAllByRole('button', { name: /^Preview / })).toHaveLength(15)
})

test('without onPreview there is no Preview button', () => {
  render(<TripOverview />)
  expect(screen.queryByRole('button', { name: /^Preview/ })).toBeNull()
})
