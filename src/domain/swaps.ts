import { parkById } from '../data/parks'
import { expectedWait, type ExpectedWaitContext } from './expectedWait'
import { walkMinutes } from './geo'
import { isCovered } from './passes'
import { parkDate, parkHour, toMs } from './time'
import type { Attraction, DayPlan, LatLon, LiveWait, ParkId, WaitAverages } from './types'

/** The single place swap sensitivity is tuned: minimum net minutes saved to speak up. */
export const SWAP_THRESHOLD_MINUTES = 15

/** Walk legs of a detour, in minutes. Absent (null) when the visitor's position is unknown. */
export interface SwapWalks { hereToRide: number; rideToNext: number; hereToNext: number }

export interface SwapCandidate {
  /** What the ride usually waits at the hour it is scheduled for. */
  expectedWait: number
  /** What it waits right now. */
  currentWait: number
  /** `null` when `here` is unknown: the detour term is then dropped (0). */
  walks: SwapWalks | null
}

export interface SwapContext {
  /** ISO instant, with Z or offset. Only plan items starting after it are "later". */
  now: string
  /** The park they are standing in. Candidates from any other park are never proposed. */
  parkId: ParkId
  /** Coordinates and parks for the day's attractions (plan flow items carry neither). */
  catalogue: Attraction[]
  favourites: Set<string>
  averages: WaitAverages
}

export interface SwapProposal {
  attractionId: string
  currentWait: number
  usualWait: number
  /** Walk from `here` to the ride; 0 when position is unknown (never a made-up distance). */
  walkMinutes: number
  /** Net minutes saved after the detour, rounded. */
  saves: number
}

export function scoreSwap(c: SwapCandidate): { gain: number; detour: number; net: number } {
  const gain = c.expectedWait - c.currentWait
  const detour = c.walks === null ? 0 : c.walks.hereToRide + c.walks.rideToNext - c.walks.hereToNext
  return { gain, detour, net: gain - detour }
}

const startOf = (i: DayPlan['items'][number]): string => (i.type === 'flow' ? i.flow.plannedStart : i.anchor.start)

const validPoint = (p: LatLon | null | undefined): p is LatLon =>
  !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon)

/**
 * The one ride worth leaving the plan for right now, or null (silence).
 * Candidates are the plan's later flow items; each must be a favourite, open
 * with a real wait, in the park `here` is in, and not covered
 * by a pass. Highest net wins; ties go to the earlier planned ride.
 *
 * `live` must be this park's waits only (LiveWait has no park id).
 * With no next planned stop, the detour is the one-way walk to the ride.
 */
export function proposeSwap(
  plan: DayPlan, here: LatLon | null, live: LiveWait[], ctx: SwapContext,
): SwapProposal | null {
  const tz = parkById(ctx.parkId).timezone
  const nowMs = toMs(ctx.now)
  const date = parkDate(ctx.now, tz)
  const byId = new Map(ctx.catalogue.map(a => [a.id, a]))
  const origin = validPoint(here) ? here : null
  const waitCtx: ExpectedWaitContext = { averages: ctx.averages, todaysWaits: live }

  const later = plan.items
    .map(i => (i.type === 'flow'
      ? { id: i.flow.attractionId, parkId: i.flow.parkId, start: i.flow.plannedStart, at: byId.get(i.flow.attractionId) }
      : { id: i.anchor.attractionId, parkId: i.anchor.parkId, start: i.anchor.start, at: typeof i.anchor.lat === 'number' && typeof i.anchor.lon === 'number' ? { lat: i.anchor.lat, lon: i.anchor.lon } : undefined }))
    .filter(x => toMs(x.start) > nowMs)
    .sort((a, b) => toMs(a.start) - toMs(b.start))

  let best: { proposal: SwapProposal; net: number } | null = null
  // Walk the plan in start order so a tie on net goes to the earlier ride whatever order items arrive in.
  const ordered = [...plan.items].sort((a, b) => toMs(startOf(a)) - toMs(startOf(b)))
  for (const item of ordered) {
    if (item.type !== 'flow') continue
    const f = item.flow
    if (toMs(f.plannedStart) <= nowMs) continue
    const ride = byId.get(f.attractionId)
    if (!ride || !validPoint(ride) || ride.parkId !== ctx.parkId || f.parkId !== ctx.parkId) continue
    if (!ctx.favourites.has(ride.id)) continue
    if (isCovered(ride.id, ride.parkId, date)) continue

    const entry = live.find(w => w.attractionId === ride.id)
    if (!entry || !entry.isOpen || entry.waitMinutes === null) continue
    const current = entry.waitMinutes
    // The feed is parsed JSON: a missing field is undefined, not null, so validate the type too.
    if (typeof current !== 'number' || !Number.isFinite(current) || current < 0) continue

    const hour = parkHour(f.plannedStart, tz)
    const usual = expectedWait(ride.id, hour, waitCtx)

    let walks: SwapWalks | null = null
    if (origin) {
      const next = later.find(x => x.id !== ride.id && x.parkId === ctx.parkId && validPoint(x.at))
      const hereToRide = walkMinutes(origin, ride)
      const nextAt = next?.at
      walks = nextAt && validPoint(nextAt)
        ? { hereToRide, rideToNext: walkMinutes(ride, nextAt), hereToNext: walkMinutes(origin, nextAt) }
        : { hereToRide, rideToNext: 0, hereToNext: 0 }
    }

    const { net } = scoreSwap({ expectedWait: usual, currentWait: current, walks })
    // Written so a NaN net can never pass.
    if (!(net >= SWAP_THRESHOLD_MINUTES)) continue
    if (best === null || net > best.net) {
      best = {
        net,
        proposal: {
          attractionId: ride.id, currentWait: current, usualWait: usual,
          walkMinutes: walks?.hereToRide ?? 0, saves: Math.round(net),
        },
      }
    }
  }
  return best?.proposal ?? null
}
