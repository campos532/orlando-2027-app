import type { LatLon } from './types'

// Walking model: straight-line distance scaled by a path factor for real routes,
// walked at a fixed pace. Both values are fixed by the spec.
export const PATH_FACTOR = 1.35
export const WALK_SPEED_MPS = 1.0

const EARTH_RADIUS_M = 6371000

const toRad = (deg: number): number => (deg * Math.PI) / 180

export function haversineMeters(a: LatLon, b: LatLon): number {
  const dLat = toRad(b.lat - a.lat)
  const dLon = toRad(b.lon - a.lon)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function walkMinutes(a: LatLon, b: LatLon): number {
  const seconds = (haversineMeters(a, b) * PATH_FACTOR) / WALK_SPEED_MPS
  return Math.ceil(seconds / 60)
}
