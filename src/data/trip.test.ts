import { describe, expect, test } from 'vitest'
import { EXTRAS, HOTELS, TRIP_DAYS, dayFor, hasEarlyEntry } from './trip'
import { passFor } from './passes'
import { PARKS } from './parks'
import { TRANSIT_MINUTES } from './transit'

describe('trip data', () => {
  test('trip covers 5-20 June 2027 with no gaps and no duplicate dates', () => {
    const expected = Array.from({ length: 16 }, (_, i) => `2027-06-${String(5 + i).padStart(2, '0')}`)
    expect(TRIP_DAYS.map(d => d.date)).toEqual(expected)
    expect(new Set(TRIP_DAYS.map(d => d.date)).size).toBe(16)
  })

  test('Express applies on 10 and 11 June to usf and ioa only, never epic', () => {
    expect(passFor('2027-06-10').parkIds).toEqual(['usf', 'ioa'])
    expect(passFor('2027-06-11').parkIds).toEqual(['usf', 'ioa'])
    expect(passFor('2027-06-10').parkIds).not.toContain('epic')
    expect(passFor('2027-06-10').kind).toBe('unlimited')
    expect(passFor('2027-06-07').kind).toBe('none')
    expect(passFor('2027-06-08').kind).toBe('none')
    expect(passFor('2027-06-09').kind).toBe('none')
  })

  test('seaworld 12 June and busch 14 June are unlimited_with_oneshots', () => {
    expect(passFor('2027-06-12').kind).toBe('unlimited_with_oneshots')
    expect(passFor('2027-06-14').kind).toBe('unlimited_with_oneshots')
    expect(passFor('2027-06-14').oneShotAttractionNames).toContain('Iron Gwazi')
    expect(passFor('2027-06-12').oneShotAttractionNames).toEqual(['Penguin Trek', 'Pipeline: The Surf Coaster', 'Expedition Odyssey Fire & Ice'])
  })

  test('days 16 and 17 are non-park days; 18 is animalkingdom, 19 is epcot', () => {
    expect(dayFor('2027-06-16').parkIds).toEqual([])
    expect(dayFor('2027-06-17').parkIds).toEqual([])
    expect(dayFor('2027-06-18').parkIds).toEqual(['animalkingdom'])
    expect(dayFor('2027-06-19').parkIds).toEqual(['epcot'])
  })

  test('invariant: no day has Epic in its pass, and every pass park is one of that day\'s own parks', () => {
    for (const d of TRIP_DAYS) {
      expect(d.pass.parkIds, d.date).not.toContain('epic')
      for (const id of d.pass.parkIds) expect(d.parkIds, d.date).toContain(id)
    }
  })

  test('hotels are stored as check-in/check-out and follow the night of stay', () => {
    const rp = HOTELS.find(h => h.name === 'Royal Pacific')
    expect(rp).toMatchObject({ checkIn: '2027-06-10', checkOut: '2027-06-11', note: 'Unlimited Express, USF + IOA only' })
    expect(HOTELS.find(h => h.name === 'Cabana Bay')?.note).toContain('no Express')
    expect(HOTELS.find(h => h.name.startsWith('Hilton'))?.note).toContain('11th')
    expect(dayFor('2027-06-09').hotel).toBe('Cabana Bay')
    expect(dayFor('2027-06-10').hotel).toBe('Royal Pacific')
    expect(dayFor('2027-06-12').hotel).toBe('Hilton Grand Vacations SeaWorld')
    expect(dayFor('2027-06-14').hotel).toBe('Oasis Bay Suites, Tampa')
    expect(dayFor('2027-06-20').hotel).toBe('Sheraton Suites Orlando Airport')
  })

  test('discoverycove has planner:false; volcano has planner:true', () => {
    expect(PARKS.find(p => p.id === 'discoverycove')?.planner).toBe(false)
    expect(PARKS.find(p => p.id === 'volcano')?.planner).toBe(true)
    expect(PARKS).toHaveLength(10)
    expect(PARKS.every(p => p.timezone === 'America/New_York')).toBe(true)
  })

  test('transit matrix is symmetric', () => {
    expect(TRANSIT_MINUTES.usf?.ioa).toBe(10)
    expect(TRANSIT_MINUTES.usf?.epic).toBe(25)
    expect(TRANSIT_MINUTES.ioa?.epic).toBe(25)
    for (const [a, row] of Object.entries(TRANSIT_MINUTES))
      for (const [b, m] of Object.entries(row!))
        expect((TRANSIT_MINUTES as any)[b][a]).toBe(m)
  })

  test('pass objects are frozen', () => {
    expect(Object.isFrozen(passFor('2027-06-10'))).toBe(true)
    expect(Object.isFrozen(passFor('2027-06-10').parkIds)).toBe(true)
    expect(Object.isFrozen(passFor('2027-06-07'))).toBe(true)
  })

  test('Discovery Cove package carries real coverage data', () => {
    const dc = EXTRAS.find(e => e.label.startsWith('Discovery Cove'))
    expect(dc?.coversDates).toEqual(['2027-06-12', '2027-06-13', '2027-06-14'])
    expect(dc?.coversParkIds).toEqual(['seaworld', 'aquatica', 'busch'])
  })
})

describe('Early Park Admission is a hotel benefit, not a park property', () => {
  test('the Universal on-site stays grant it at the Universal parks', () => {
    // Cabana Bay, 6-10 June.
    expect(hasEarlyEntry('2027-06-07', 'epic')).toBe(true)
    expect(hasEarlyEntry('2027-06-08', 'usf')).toBe(true)
    // Royal Pacific, 10-11 June.
    expect(hasEarlyEntry('2027-06-10', 'ioa')).toBe(true)
    expect(hasEarlyEntry('2027-06-11', 'usf')).toBe(true)
  })

  test('the Sheraton Suites Orlando Airport grants nothing at Disney on the 18th and 19th', () => {
    expect(dayFor('2027-06-18').hotel).toBe('Sheraton Suites Orlando Airport')
    expect(hasEarlyEntry('2027-06-18', 'animalkingdom')).toBe(false)
    expect(hasEarlyEntry('2027-06-19', 'epcot')).toBe(false)
  })

  test('a Universal stay grants nothing at a park it does not cover, and an unknown date grants nothing', () => {
    expect(hasEarlyEntry('2027-06-07', 'seaworld')).toBe(false)
    expect(hasEarlyEntry('2027-06-12', 'seaworld')).toBe(false) // Hilton Grand Vacations
    expect(hasEarlyEntry('2026-01-01', 'epic')).toBe(false)
  })
})
