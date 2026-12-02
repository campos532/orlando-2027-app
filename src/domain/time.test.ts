import { afterEach, describe, expect, test, vi } from 'vitest'
import { atParkTime, parkDate, parkHour, parkTimeLabel } from './time'

const NY = 'America/New_York'

describe('park-local time helpers', () => {
  test('parkHour returns park-local hour regardless of host timezone', () => {
    expect(parkHour('2027-06-10T18:30:00Z', NY)).toBe(14)
  })

  test('parkHour maps midnight to 0, never 24', () => {
    expect(parkHour('2027-06-10T04:00:00Z', NY)).toBe(0)
    expect(parkHour('2027-06-10T04:30:00Z', NY)).toBe(0)
  })

  test('parkTimeLabel renders 24h park-local with no device-locale leakage', () => {
    expect(parkTimeLabel('2027-06-10T18:30:00Z', NY)).toBe('14:30')
    expect(parkTimeLabel('2027-06-10T04:05:00Z', NY)).toBe('00:05')
    expect(parkTimeLabel('2027-06-10T13:00:00Z', NY)).toBe('09:00')
  })

  test('parkDate rolls correctly either side of midnight EDT', () => {
    expect(parkDate('2027-06-11T03:00:00Z', NY)).toBe('2027-06-10')
    expect(parkDate('2027-06-11T03:59:00Z', NY)).toBe('2027-06-10')
    expect(parkDate('2027-06-11T04:00:00Z', NY)).toBe('2027-06-11')
  })

  test('atParkTime returns the right instant', () => {
    expect(atParkTime('2027-06-10', '14:30', NY)).toBe('2027-06-10T18:30:00.000Z')
    expect(atParkTime('2027-06-10', '00:00', NY)).toBe('2027-06-10T04:00:00.000Z')
  })

  test('atParkTime round-trips through parkTimeLabel and parkDate for every trip hour', () => {
    for (const date of ['2027-06-05', '2027-06-12', '2027-06-20']) {
      for (let h = 0; h < 24; h++) {
        for (const m of [0, 30, 59]) {
          const hhmm = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
          const iso = atParkTime(date, hhmm, NY)
          expect(parkTimeLabel(iso, NY)).toBe(hhmm)
          expect(parkDate(iso, NY)).toBe(date)
        }
      }
    }
  })

  test('rejects instants without Z or offset, accepts both explicit forms', () => {
    expect(() => parkHour('2027-06-10T18:30:00', NY)).toThrow(RangeError)
    expect(() => parkTimeLabel('2027-06-10T18:30', NY)).toThrow(RangeError)
    expect(() => parkDate('2027-06-10', NY)).toThrow(RangeError)
    expect(parkTimeLabel('2027-06-10T18:30:00Z', NY)).toBe('14:30')
    expect(parkTimeLabel('2027-06-10T14:30:00-04:00', NY)).toBe('14:30')
  })

  test('no hard-coded offset: EST, other zones, and the spring-forward gap', () => {
    // EST (UTC-5), not EDT
    expect(atParkTime('2027-12-01', '09:00', NY)).toBe('2027-12-01T14:00:00.000Z')
    expect(parkTimeLabel('2027-12-01T14:00:00Z', NY)).toBe('09:00')
    // Spring forward 2027-03-14 02:00 EST -> 03:00 EDT; 03:30 is already EDT (needs the second pass)
    expect(atParkTime('2027-03-14', '03:30', NY)).toBe('2027-03-14T07:30:00.000Z')
    expect(atParkTime('2027-03-13', '12:00', NY)).toBe('2027-03-13T17:00:00.000Z')
    // Another zone: Lisbon is UTC+1 in June, UTC+0 in December
    expect(atParkTime('2027-06-10', '09:00', 'Europe/Lisbon')).toBe('2027-06-10T08:00:00.000Z')
    expect(atParkTime('2027-12-01', '09:00', 'Europe/Lisbon')).toBe('2027-12-01T09:00:00.000Z')
    expect(parkTimeLabel('2027-06-10T08:00:00Z', 'Europe/Lisbon')).toBe('09:00')
  })

  test('atParkTime rejects out-of-range and malformed input', () => {
    expect(() => atParkTime('2027-02-31', '09:00', NY)).toThrow(RangeError)
    expect(() => atParkTime('2027-06-10', '25:99', NY)).toThrow(RangeError)
    expect(() => atParkTime('2027-06-10', '24:00', NY)).toThrow(RangeError)
    expect(() => atParkTime('2027-13-01', '09:00', NY)).toThrow(RangeError)
    expect(() => atParkTime('2027-06-10', '9:00', NY)).toThrow(RangeError)
  })

  describe('with the host timezone set to Europe/Lisbon', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
    })

    test('helpers agree with the park clock, not the phone clock', () => {
      vi.stubEnv('TZ', 'Europe/Lisbon') // sets process.env.TZ; Node re-reads it on the fly
      // Prove the skew is real: the host is genuinely on Lisbon (WEST, UTC+1) and
      // a host-local read of this instant disagrees with the park-local hour.
      const iso = '2027-06-10T18:30:00Z'
      expect(new Date(iso).getTimezoneOffset()).toBe(-60)
      expect(new Date(iso).getHours()).toBe(19)

      expect(parkHour(iso, NY)).toBe(14)
      expect(parkTimeLabel(iso, NY)).toBe('14:30')
      // 01:30 Lisbon on the 11th is still 20:30 on the 10th at the park.
      expect(parkDate('2027-06-11T00:30:00Z', NY)).toBe('2027-06-10')
      expect(new Date('2027-06-11T00:30:00Z').getDate()).toBe(11) // host-local date differs
      expect(atParkTime('2027-06-10', '14:30', NY)).toBe('2027-06-10T18:30:00.000Z')
      expect(parkTimeLabel(atParkTime('2027-06-10', '09:15', NY), NY)).toBe('09:15')
    })
  })
})
