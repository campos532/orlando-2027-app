// Where the visitor is, or null. Never throws: a denied permission, a browser with no geolocation, a
// watchPosition that throws (insecure context), and a fix too vague to trust (indoors, a tunnel, a
// ride building) all read as "position unknown", and the whole app already plans without a position.
import { useEffect, useState } from 'react'
import type { LatLon } from '../domain/types'

/** A fix vaguer than this says nothing about which side of a ride entrance you are on. */
export const MAX_ACCURACY_METERS = 100
const PERMISSION_DENIED = 1
/** A fix this old is no longer where you are: after it, position is unknown again rather than shown as current. */
export const FIX_MAX_AGE_MS = 5 * 60_000

/** The coordinate to use, or null for a fix that is not usable. */
export function usableFix(c: { latitude: number; longitude: number; accuracy: number }): LatLon | null {
  const { latitude: lat, longitude: lon, accuracy } = c
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(accuracy)) return null
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || accuracy > MAX_ACCURACY_METERS) return null
  return { lat, lon }
}

export function useLocation(): LatLon | null {
  const [here, setHere] = useState<LatLon | null>(null)

  useEffect(() => {
    let geo: Geolocation | undefined
    try { geo = typeof navigator === 'undefined' ? undefined : navigator.geolocation } catch { geo = undefined }
    if (!geo) return
    let id: number
    let aging: ReturnType<typeof setTimeout> | undefined
    const expireIn = (ms: number | null) => {
      clearTimeout(aging)
      aging = ms === null ? undefined : setTimeout(() => setHere(null), ms)
    }
    try {
      id = geo.watchPosition(
        pos => {
          // A bad fix is dropped, not adopted: the last good one stands until a better one, a revocation, or it ages out.
          const fix = usableFix(pos.coords)
          if (fix) expireIn(FIX_MAX_AGE_MS)
          if (fix) setHere(prev => (prev && prev.lat === fix.lat && prev.lon === fix.lon ? prev : fix))
        },
        err => {
          // Revoked or denied: nothing is known. A timeout or a lost signal says nothing about where we are now.
          if (err.code === PERMISSION_DENIED) { expireIn(null); setHere(null) }
        },
        { enableHighAccuracy: true, maximumAge: 15_000, timeout: 30_000 },
      )
    } catch { return }
    return () => { clearTimeout(aging); try { geo.clearWatch(id) } catch { /* nothing to stop */ } }
  }, [])

  return here
}
