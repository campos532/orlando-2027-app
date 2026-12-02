// Mobile layout contract. jsdom has no layout engine, so these pin the styles that produced the real-device defects
// (measured in a 393x852 and 440x956 browser): serif fallback, nested 100vh, and unbreakable showtimes.
// @ts-expect-error vite resolves ?raw imports; the project ships no vite/client types
import html from '../../index.html?raw'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { App } from './App'
import { resetLastPark, resetRecordedFetches } from './useDayData'
import { initialState, useStore } from '../state/store'
import type { DayDeps } from './useDayData'

const deps: Partial<DayDeps> = {
  now: () => '2027-06-07T14:42:00Z', averages: {},
  fetchLive: async () => ({ waits: [], showtimes: [{ attractionId: 'a', start: '2027-06-07T15:05:00Z', label: 'x' }, { attractionId: 'a', start: '2027-06-07T15:25:00Z', label: 'x' }], fetchedAt: '2027-06-07T14:40:00Z', stale: false }),
  fetchChildren: async () => [{ id: 'a', name: 'Show A', parkId: 'epic', kind: 'SHOW', lat: 28.47, lon: -81.47 }],
  fetchSchedule: async () => null,
}
beforeEach(() => { localStorage.clear(); useStore.setState(initialState(), false); resetRecordedFetches(); resetLastPark() })
afterEach(cleanup)

test('the font stack is set once on html/body, and form controls inherit it', () => {
  expect(html).toMatch(/html,\s*body\s*{[^}]*font-family:[^;}]*-apple-system[^;}]*sans-serif/)
  expect(html).toMatch(/button,\s*input,\s*select,\s*textarea\s*{[^}]*font:\s*inherit/)
})

test('the shell owns the viewport height: vh fallback first, then dvh so it wins where supported', () => {
  expect(html).toMatch(/#root\s*{[^}]*min-height:\s*100vh;\s*min-height:\s*100dvh/)
})

test.each(['Today', 'Timeline', 'Trip', 'Browse', 'Edit day'])('%s: no screen demands its own viewport or sets its own font', async name => {
  const { container } = render(<App deps={deps} />)
  // Timeline is the second pane of Today, reached by the segmented button rather than the tab bar.
  if (name === 'Timeline') fireEvent.click(screen.getByRole('button', { name }))
  else fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name }))
  await waitFor(() => expect(container.querySelector('main')).not.toBeNull())
  const main = container.querySelector('main') as HTMLElement
  expect(main.style.minHeight).toBe('')
  expect(main.style.fontFamily).toBe('')
  expect(main.style.flexGrow).toBe('1') // fills what the shell gives it, so it never collapses and never overshoots
  for (const el of container.querySelectorAll<HTMLElement>('*')) expect(el.style.minHeight).not.toMatch(/vh/)
})

test('the shell root is a column that fills #root and counts its padding inside its height', () => {
  const { container } = render(<App deps={deps} />)
  const root = container.firstElementChild as HTMLElement
  expect(root.style.display).toBe('flex')
  expect(root.style.flexDirection).toBe('column')
  expect(root.style.flexGrow).toBe('1')
  expect(root.style.boxSizing).toBe('border-box')
})

test('showtimes wrap onto further lines instead of widening the page', async () => {
  const { container } = render(<App deps={deps} />)
  fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Browse' }))
  await waitFor(() => expect(container.querySelectorAll('li > div > span').length).toBe(2))
  expect((container.querySelector('li > div > span') as HTMLElement).parentElement!.style.flexWrap).toBe('wrap')
})
