import { expect, test } from 'vitest'
import { buildBrowse, isCharacterMeet } from './buildBrowse'
import type { Attraction, Showtime } from '../domain/types'

const P = { lat: 28.47, lon: -81.47 }
const a = (id: string, name: string, kind: Attraction['kind'], land?: string): Attraction =>
  ({ id, name, kind, parkId: 'epic', ...P, ...(land ? { land } : {}) })
const TZ = 'America/New_York'
const NOW = Date.parse('2027-06-07T14:10:00Z')
const live = (showtimes: Showtime[], fetchedAt = '2027-06-07T14:09:00Z') => ({ showtimes, fetchedAt })
const st = (attractionId: string, start: string): Showtime => ({ attractionId, start, label: 'x' })

test('the real character-meet names are meets; ordinary shows are not', () => {
  const meets = ['Meet Mario and Luigi', 'Meet Princess Peach', 'Meet Toothless and Friends', 'Meet Donkey Kong',
    'Meet Spider-Man and the Marvel Super Heroes', 'Raptor Encounter', 'Meet Moana', 'Meet Favorite Disney Pals', 'Character Zone']
  for (const n of meets) expect(isCharacterMeet(a('x', n, 'SHOW')), n).toBe(true)
  for (const n of ['Stunt Show', 'Fyre Drill', 'Mariachi Meetup', 'Frozen Sing-Along']) expect(isCharacterMeet(a('x', n, 'SHOW')), n).toBe(false)
})

test('a name with stray leading whitespace is still a meet', () => {
  expect(isCharacterMeet(a('x', '  Meet Moana', 'SHOW'))).toBe(true)
})

test('only a SHOW can be a character meet', () => {
  expect(isCharacterMeet(a('x', 'Meet Me at the Fountain', 'RESTAURANT'))).toBe(false)
  expect(isCharacterMeet(a('x', 'Meet Mario Ride', 'ATTRACTION'))).toBe(false)
})

const base = (o: Partial<Parameters<typeof buildBrowse>[0]> = {}) => buildBrowse({
  catalogue: [], favourites: [], live: undefined, liveFailed: false, nowMs: NOW, tz: TZ, ...o })

test('sections come in a fixed order with meets apart from shows, and empty kinds are omitted', () => {
  const s = base({ catalogue: [a('s', 'Stunt Show', 'SHOW'), a('m', 'Meet Moana', 'SHOW'), a('r', 'Yoshi', 'ATTRACTION'), a('f', 'Cafe', 'RESTAURANT')] })
  expect(s.sections.map(x => x.heading)).toEqual(['Rides', 'Character meets', 'Shows', 'Restaurants'])
  expect(base({ catalogue: [a('r', 'Yoshi', 'ATTRACTION')] }).sections.map(x => x.heading)).toEqual(['Rides'])
  expect(s.sections[1].items.map(i => i.name)).toEqual(['Meet Moana'])
  expect(s.sections[2].items.map(i => i.name)).toEqual(['Stunt Show'])
})

test('within a section items are alphabetical, whatever land the API might one day give', () => {
  const s = base({ catalogue: [a('1', 'Zed', 'ATTRACTION', 'Wild'), a('2', 'Abe', 'ATTRACTION'), a('3', 'Bob', 'ATTRACTION', 'Wild')] })
  expect(s.sections).toHaveLength(1)
  expect(s.sections[0].items.map(i => i.name)).toEqual(['Abe', 'Bob', 'Zed'])
})

test('favourite flag comes from the shared list', () => {
  const s = base({ catalogue: [a('1', 'A', 'ATTRACTION'), a('2', 'B', 'ATTRACTION')], favourites: ['2'] })
  expect(s.sections[0].items.map(i => i.favourite)).toEqual([false, true])
  expect(s.favouriteCount).toBe(1)
})

test('favouriteCount counts only this park, not ids from elsewhere in the shared list', () => {
  expect(base({ catalogue: [a('1', 'A', 'ATTRACTION')], favourites: ['1', 'other'] }).favouriteCount).toBe(1)
})

test('show and meet times are park-local, sorted, and only for the item they belong to', () => {
  const s = base({
    catalogue: [a('m', 'Meet Moana', 'SHOW'), a('r', 'Yoshi', 'ATTRACTION')],
    live: live([st('m', '2027-06-07T19:30:00Z'), st('m', '2027-06-07T15:05:00Z'), st('r', '2027-06-07T16:00:00Z')]),
  })
  expect(s.sections[0].items[0].times).toEqual([])      // ride
  expect(s.sections[1].items[0].times).toEqual(['11:05', '15:30'])
  expect(s.timesHidden).toBe(false)
})

test('no live data, or a closed park with no showtimes: no times, and that is not hidden data', () => {
  const m = [a('m', 'Meet Moana', 'SHOW')]
  expect(base({ catalogue: m }).sections[0].items[0].times).toEqual([])
  expect(base({ catalogue: m, live: live([]) }).timesHidden).toBe(false)
})

test('times older than the live cutoff are withheld and flagged, not shown as if current', () => {
  const m = [a('m', 'Meet Moana', 'SHOW')]
  const old = live([st('m', '2027-06-07T15:05:00Z')], '2027-06-07T13:00:00Z')
  const s = base({ catalogue: m, live: old })
  expect(s.sections[0].items[0].times).toEqual([])
  expect(s.timesHidden).toBe(true)
})

test('a showtime with a malformed instant is skipped, not thrown', () => {
  const s = base({ catalogue: [a('m', 'Meet Moana', 'SHOW')], live: live([st('m', '2027-06-07T15:05:00'), st('m', '2027-06-07T15:05:00Z')]) })
  expect(s.sections[0].items[0].times).toEqual(['11:05'])
})

test('duplicate times are listed once', () => {
  const s = base({ catalogue: [a('m', 'Meet Moana', 'SHOW')], live: live([st('m', '2027-06-07T15:05:00Z'), st('m', '2027-06-07T15:05:00Z')]) })
  expect(s.sections[0].items[0].times).toEqual(['11:05'])
})

test('the status line says what the times are, or why there are none', () => {
  const m = [a('m', 'Meet Moana', 'SHOW')]
  expect(base({ catalogue: m }).status).toBe('Checking live show times…')
  expect(base({ catalogue: m, liveFailed: true }).status).toBe('Live show times unavailable.')
  expect(base({ catalogue: m, live: live([st('m', '2027-06-07T15:05:00Z')]) }).status).toBe('Show times as of 1 min ago')
  expect(base({ catalogue: m, live: { ...live([st('m', '2027-06-07T15:05:00Z')]), stale: true } }).status).toBe("Show times as of 1 min ago (can't refresh right now)")
  expect(base({ catalogue: m, live: live([]) }).status).toBe('No show times posted right now. Checked 1 min ago.')
  expect(base({ catalogue: m, live: live([st('m', '2027-06-07T15:05:00Z')], '2027-06-07T12:00:00Z') }).status).toBe('Show times too old to show. Last update 2 h ago.')
})

// --- whose pick is whose ------------------------------------------------------------------------

const THREE = [a('1', 'Abe', 'ATTRACTION'), a('2', 'Bob', 'ATTRACTION'), a('3', 'Cal', 'ATTRACTION')]

test('each row carries its mark once a list has been imported', () => {
  const s = base({ catalogue: THREE, favourites: ['1', '2'], theirFavourites: ['2', '3'] })
  expect(s.sections[0].items.map(i => [i.name, i.mark])).toEqual([['Abe', 'mine'], ['Bob', 'both'], ['Cal', 'theirs']])
})

test('the star stays the owner\'s own list, whatever was imported', () => {
  // Tapping the star toggles `favourites`, so the star must draw `favourites` and nothing else.
  const s = base({ catalogue: THREE, favourites: ['1'], theirFavourites: ['2', '3'] })
  expect(s.sections[0].items.map(i => i.favourite)).toEqual([true, false, false])
  expect(s.favouriteCount).toBe(1)
})

test('with nothing imported no row is marked', () => {
  const s = base({ catalogue: THREE, favourites: ['1', '2'] })
  expect(s.sections[0].items.map(i => i.mark)).toEqual([null, null, null])
})

test('the sub-head counts the owner\'s own until a list is imported', () => {
  expect(base({ catalogue: THREE, favourites: [] }).favouritesLine).toBe('0 favourites here')
  expect(base({ catalogue: THREE, favourites: ['1'] }).favouritesLine).toBe('1 favourite here')
  expect(base({ catalogue: THREE, favourites: ['1', '2'] }).favouritesLine).toBe('2 favourites here')
})

test('once a list is imported the sub-head gives the three numbers', () => {
  expect(base({ catalogue: THREE, favourites: ['1', '2'], theirFavourites: ['2', '3'] }).favouritesLine)
    .toBe('3 to plan here · 1 both, 1 yours, 1 theirs')
  // Hers only, nothing starred here by the owner.
  expect(base({ catalogue: THREE, favourites: [], theirFavourites: ['3'] }).favouritesLine)
    .toBe('1 to plan here · 0 both, 0 yours, 1 theirs')
  // An imported id for a ride in another park counts for neither: this line is about THIS park.
  expect(base({ catalogue: THREE, favourites: ['1'], theirFavourites: ['elsewhere'] }).favouritesLine)
    .toBe('1 to plan here · 0 both, 1 yours, 0 theirs')
})
