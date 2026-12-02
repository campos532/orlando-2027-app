import { describe, expect, test } from 'vitest'
import { haversineMeters, PATH_FACTOR, WALK_SPEED_MPS, walkMinutes } from './geo'
import type { LatLon } from './types'

// Live themeparks.wiki coordinates, Epic Universe (Constellation Carousel -> Stardust Racers).
const CONSTELLATION: LatLon = { lat: 28.44033, lon: -81.44805 }
const STARDUST: LatLon = { lat: 28.441622, lon: -81.447095 }
const TRUE_METERS = 171.3

const METERS_PER_DEG_LAT = (6371000 * Math.PI) / 180

describe('geo', () => {
  test('model constants match the spec', () => {
    expect(PATH_FACTOR).toBe(1.35)
    expect(WALK_SPEED_MPS).toBe(1.0)
  })

  test('haversineMeters matches a known Epic Universe pair within 5%', () => {
    const d = haversineMeters(CONSTELLATION, STARDUST)
    expect(Math.abs(d - TRUE_METERS) / TRUE_METERS).toBeLessThan(0.05)
  })

  test('walkMinutes of the Epic Universe pair is 4', () => {
    // ceil(171.3 * 1.35 / 1.0 / 60) = ceil(3.855) = 4
    expect(walkMinutes(CONSTELLATION, STARDUST)).toBe(4)
  })

  test('walkMinutes applies the 1.35 path factor at 1.0 m/s', () => {
    // Pure north-south offset of 600 m -> 600 * 1.35 / 1.0 / 60 = 13.5 -> 14
    const a: LatLon = { lat: 28.44, lon: -81.44 }
    const b: LatLon = { lat: a.lat + 600 / METERS_PER_DEG_LAT, lon: a.lon }
    expect(haversineMeters(a, b)).toBeCloseTo(600, 0)
    expect(walkMinutes(a, b)).toBe(14)
  })

  test('walkMinutes of a point to itself is 0', () => {
    expect(walkMinutes(STARDUST, STARDUST)).toBe(0)
    expect(haversineMeters(STARDUST, STARDUST)).toBe(0)
  })
})
