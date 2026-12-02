import { describe, expect, test } from 'vitest'
import { effectiveWait, isCovered, isOneShot } from './passes'
import type { Attraction } from './types'

const at = (id: string, parkId: Attraction['parkId'], name: string): Attraction =>
  ({ id, parkId, name, kind: 'ATTRACTION', lat: 0, lon: 0 })

const ironGwazi = at('gwazi', 'busch', 'Iron Gwazi')
const cheetah = at('cheetah', 'busch', 'Cheetah Hunt')
const mako = at('mako', 'seaworld', 'Mako')
const hulk = at('hulk', 'ioa', 'The Incredible Hulk Coaster')
const stardust = at('stardust', 'epic', 'Stardust Racers')

describe('passes', () => {
  test('Express covers an IOA ride on 10 June but not an Epic ride', () => {
    expect(isCovered(hulk.id, 'ioa', '2027-06-10')).toBe(true)
    expect(isCovered(stardust.id, 'epic', '2027-06-10')).toBe(false)
    expect(isCovered(stardust.id, 'epic', '2027-06-11')).toBe(false)
    expect(isCovered(hulk.id, 'ioa', '2027-06-13')).toBe(false)
  })

  test('coverage is decided by the park, not the attraction id alone', () => {
    // A pass never applies outside its parks, even for an id it would otherwise cover.
    expect(isCovered(hulk.id, 'epic', '2027-06-10')).toBe(false)
    expect(isCovered(mako.id, 'busch', '2027-06-12')).toBe(false)
  })

  test('an unlimited-covered ride has effectiveWait = assumedWaitMinutes', () => {
    expect(effectiveWait({ attraction: hulk, standbyWait: 80, date: '2027-06-10' })).toBe(10)
  })

  test('Express never reduces an Epic wait', () => {
    expect(effectiveWait({ attraction: stardust, standbyWait: 90, date: '2027-06-10' })).toBe(90)
    expect(effectiveWait({ attraction: stardust, standbyWait: 90, date: '2027-06-11' })).toBe(90)
  })

  test('an unspent one-shot ride has effectiveWait = assumedWaitMinutes', () => {
    expect(effectiveWait({ attraction: ironGwazi, standbyWait: 75, date: '2027-06-14' })).toBe(10)
    expect(effectiveWait({ attraction: ironGwazi, standbyWait: 75, date: '2027-06-14' })).toBe(10)
  })

  // CHANGED ASSERTION (Task 19): the old test expected a spent one-shot to cost full standby (75). Wrong: a plan
  // only holds a one-shot not yet ridden, so a spent one is the skip about to be used and costs the assumed wait.
  // Pricing therefore has no notion of "spent" at all; that distinction lives in the one-shot PROMPT
  // (proposeOneShot's own `spent` set and the store's isOneShotMuted).
  test('a one-shot ride is priced at the assumed wait whether or not its skip has been spent', () => {
    expect(effectiveWait({ attraction: ironGwazi, standbyWait: 75,
      date: '2027-06-14' })).toBe(10)
  })

  test('a non-one-shot ride on a one-shot day stays unlimited', () => {
    expect(isOneShot(cheetah, '2027-06-14')).toBe(false)
    expect(effectiveWait({ attraction: cheetah, standbyWait: 40, date: '2027-06-14' })).toBe(10)
  })

  test('one-shot name matching is case-insensitive and tolerates a miss', () => {
    expect(isOneShot(at('x', 'busch', 'IRON  GWAZI!'), '2027-06-14')).toBe(true)
    expect(isOneShot(at('p', 'seaworld', 'PIPELINE'), '2027-06-12')).toBe(true)
    // 'Penguin Trek' and 'Expedition Odyssey' match nothing here: ignored, no throw.
    expect(() => isOneShot(mako, '2027-06-12')).not.toThrow()
    expect(isOneShot(mako, '2027-06-12')).toBe(false)
    expect(effectiveWait({ attraction: mako, standbyWait: 30, date: '2027-06-12' })).toBe(10)
  })

  test('the real SeaWorld API names are one-shots on 12 June', () => {
    expect(isOneShot(at('a', 'seaworld', 'Pipeline: The Surf Coaster'), '2027-06-12')).toBe(true)
    expect(isOneShot(at('b', 'seaworld', 'Expedition Odyssey Fire & Ice'), '2027-06-12')).toBe(true)
    expect(isOneShot(at('c', 'seaworld', 'Penguin Trek'), '2027-06-12')).toBe(true)
    expect(isOneShot(at('d', 'busch', 'Iron Gwazi'), '2027-06-14')).toBe(true)
  })

  test('prefix matching works in both directions and an empty name never matches', () => {
    expect(isOneShot(at('a', 'seaworld', 'Pipeline'), '2027-06-12')).toBe(true)
    expect(isOneShot(at('b', 'seaworld', 'Expedition Odyssey'), '2027-06-12')).toBe(true)
    expect(isOneShot(at('c', 'seaworld', '!!!'), '2027-06-12')).toBe(false)
  })

  test('a one-shot name never matches in a park the pass does not cover', () => {
    expect(isOneShot(at('g2', 'seaworld', 'Iron Gwazi'), '2027-06-14')).toBe(false)
    expect(effectiveWait({ attraction: at('g2', 'seaworld', 'Iron Gwazi'), standbyWait: 60, date: '2027-06-14' })).toBe(60)
  })

  test('on a day with no pass, effectiveWait is always the standby wait', () => {
    expect(effectiveWait({ attraction: ironGwazi, standbyWait: 75, date: '2027-06-13' })).toBe(75)
    expect(effectiveWait({ attraction: hulk, standbyWait: 55, date: '2027-06-20' })).toBe(55)
    expect(isOneShot(ironGwazi, '2027-06-13')).toBe(false)
  })
})
