import { describe, expect, test } from 'vitest'
import averagesJson from '../data/wait-averages.json'
import type { WaitAverageFile } from '../domain/types'
import { buildExtras, buildOverview, dateLabel, effectiveParks, historyLine } from './buildOverview'

const row = (date: string, overrides = {}) => buildOverview(overrides).find(r => r.date === date)!

test('one row per trip date, 5 to 20 June', () => {
  const rows = buildOverview({})
  expect(rows).toHaveLength(16)
  expect(rows[0].date).toBe('2027-06-05')
  expect(rows[15].date).toBe('2027-06-20')
})

test('date labels carry the weekday, computed without the host timezone', () => {
  expect(dateLabel('2027-06-05')).toBe('Sat 5 Jun')
  expect(dateLabel('2027-06-20')).toBe('Sun 20 Jun')
  expect(dateLabel('garbage')).toBe('garbage')
})

test('a day carries its hotel, its hotel note, its parks and its pass', () => {
  const r = row('2027-06-10')
  expect(r.hotel).toBe('Royal Pacific')
  expect(r.hotelNote).toBe('Unlimited Express, USF + IOA only')
  expect(r.parks).toEqual(['Universal Studios Florida', 'Islands of Adventure'])
  expect(r.pass).toBe('Unlimited queue-skip · Universal Studios Florida, Islands of Adventure')
  expect(r.passUnused).toBe(false)
})

test('a day with no pass says none, and a hotel with no note has none', () => {
  const r = row('2027-06-07')
  expect(r.pass).toBeNull()
  expect(row('2027-06-05').hotelNote).toBeNull()
})

test('single-use rides are named on the pass', () => {
  expect(row('2027-06-14').pass).toBe('Queue-skip, single use on Iron Gwazi · Busch Gardens Tampa')
})

test('undecided days are the 18th and 19th, nothing else', () => {
  expect(buildOverview({}).filter(r => !r.decided).map(r => r.date)).toEqual(['2027-06-18', '2027-06-19'])
})

test('a day the user has settled is no longer undecided, and parks follow the override', () => {
  const r = row('2027-06-18', { '2027-06-18': { parkIds: ['epcot'], decided: true } })
  expect(r.decided).toBe(true)
  expect(r.parks).toEqual(['EPCOT'])
  expect(r.edited).toBe(true)
  expect(row('2027-06-18').edited).toBe(false)
})

test('a pass whose park the day no longer visits is flagged unused', () => {
  const r = row('2027-06-12', { '2027-06-12': { parkIds: ['epcot'] } })
  expect(r.passUnused).toBe(true)
  expect(r.pass).toBe('Queue-skip, single use on Penguin Trek, Pipeline: The Surf Coaster, Expedition Odyssey Fire & Ice · SeaWorld Orlando (not used: this day is at EPCOT)')
})

test('extras bought for a date appear on that date', () => {
  expect(row('2027-06-12').extras).toEqual([
    'Discovery Cove Ultimate package',
    'SeaWorld Quick Queue Unlimited PLUS + reserved seating, 12th',
  ])
  expect(row('2027-06-07').extras).toEqual([])
})

test('a malformed override cannot break the row', () => {
  expect(effectiveParks('2027-06-07', { '2027-06-07': { parkIds: 'epic' as never } })).toEqual(['epic'])
  expect(effectiveParks('2027-06-07', { '2027-06-07': { parkIds: ['nowhere'] as never } })).toEqual(['epic'])
})

test('Discovery Cove package coverage is rendered from data', () => {
  const dc = buildExtras().extras[0]
  expect(dc.label).toBe('Discovery Cove Ultimate package')
  expect(dc.coverage).toBe('Covers SeaWorld Orlando, Aquatica Orlando, Busch Gardens Tampa · 12 Jun, 13 Jun, 14 Jun')
})

test('every extra is listed, and none of them carries a price', () => {
  const { extras } = buildExtras()
  expect(extras).toHaveLength(7)
  expect(extras.find(e => e.label === 'Universal Photo Pass')!.coverage).toBeNull()
  // Prices were stripped when the repo went public. This repo is public: a
  // price reaching a built row means money is back in the source, where the
  // whole internet can read it.
  const text = JSON.stringify(extras)
  expect(text).not.toMatch(/[$\u20ac]\s*\d/)
})

describe('historyLine', () => {
  test('says how much history there is and when it was last collected', () => {
    expect(historyLine({ generatedAt: '2027-05-02T03:00:00.000Z', rides: 120, samples: 48000, hoursFilled: 900 }))
      .toBe('Usual waits: 48000 readings across 120 rides · 900 hours of the day covered · last collected 2 May')
  })

  test('a file with readings but no usable buckets says so, rather than sounding healthy', () => {
    expect(historyLine({ generatedAt: '2026-11-30T10:00:00.000Z', rides: 47, samples: 47, hoursFilled: 0 }))
      .toBe('Usual waits: 47 readings across 47 rides · not enough yet to beat the 30 minute default anywhere · last collected 30 Nov')
  })

  test('a collector that has never run says never, never a date', () => {
    expect(historyLine({ generatedAt: null, rides: 0, samples: 0, hoursFilled: 0 }))
      .toBe('Usual waits: 0 readings across 0 rides · not enough yet to beat the 30 minute default anywhere · last collected never')
  })

  test('singulars read as singulars', () => {
    expect(historyLine({ generatedAt: '2027-01-01T00:00:00.000Z', rides: 1, samples: 1, hoursFilled: 1 }))
      .toBe('Usual waits: 1 reading across 1 ride · 1 hour of the day covered · last collected 1 Jan')
  })

  test('the committed file is reported, whatever state it is in', () => {
    const file = averagesJson as WaitAverageFile
    expect(historyLine(file)).toContain(`${file.samples} reading`)
    expect(typeof file.generatedAt === 'string' || file.generatedAt === null).toBe(true)
  })
})
