import type { LiveWait, WaitAverages } from './types'

/**
 * `todaysWaits` MUST be scoped to a single park. `LiveWait` carries no park id,
 * so this module cannot filter by park: the fallback median is "the median of
 * whatever you pass in". Callers pass one park's live data, never a mix.
 */
export interface ExpectedWaitContext {
  averages: WaitAverages
  todaysWaits: LiveWait[]
  defaultMinutes?: number
}

const DEFAULT_MINUTES = 30

/** A wait we may trust as a real queue: the ride is open and the number is real. */
function usableWait(w: LiveWait): number | null {
  if (!w.isOpen) return null
  const m = w.waitMinutes
  return m !== null && Number.isFinite(m) && m >= 0 ? m : null
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/**
 * What this attraction usually waits at this park-local hour.
 * Tier 1: its historical bucket (zero/garbage counts as "no data": the
 * collector is sparse, and a zero must never read as "no queue").
 * Tier 2: median of today's open, non-null waits (closed rides excluded).
 * Tier 3: defaultMinutes (30).
 */
export function expectedWait(attractionId: string, hour: number, ctx: ExpectedWaitContext): number {
  const bucket = Number.isInteger(hour) ? ctx.averages[attractionId]?.hours[hour] : undefined
  if (typeof bucket === 'number' && Number.isFinite(bucket) && bucket > 0) return bucket

  const open = ctx.todaysWaits.map(usableWait).filter((m): m is number => m !== null)
  const d = ctx.defaultMinutes
  // A missing, zero, negative or non-numeric default is the 30-minute default:
  // the final tier must never produce a zero.
  const fallback = typeof d === 'number' && Number.isFinite(d) && d > 0 ? d : DEFAULT_MINUTES
  return median(open) ?? fallback
}
