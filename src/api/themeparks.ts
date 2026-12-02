import type { Attraction, LiveWait, ParkHours, ParkId, Showtime } from '../domain/types'
import { parkById } from '../data/parks'
import { toMs } from '../domain/time'
import { cacheGet, cacheSet } from './cache'

const BASE = 'https://api.themeparks.wiki/v1'

/** Minimum gap between requests to one endpoint for one park. */
export const MIN_INTERVAL_MS = 120_000
const MAX_BACKOFF_MS = 30 * 60_000
const MAX_RATELIMIT_PAUSE_MS = 5 * 60_000
/** How long a value stays usable as the offline fallback, long after it stops being fresh. */
const STALE_TTL_MS = 14 * 24 * 3_600_000
const CATALOGUE_FRESH_MS = 24 * 3_600_000
const SCHEDULE_FRESH_MS = 3_600_000

/** Bump when the persisted shape changes; old keys are then simply never read. */
const KEY_VERSION = 'v2'
/** A hung request (common on bad park signal) must fall back to cache like a failed one. */
export const REQUEST_TIMEOUT_MS = 10_000

/** What is persisted: the raw response body, re-parsed on every read so stale-shaped blobs cannot leak. */
interface Persisted { at: number; raw: unknown }
interface Held<T> { at: number; data: T }
export interface Fetched<T> { data: T; fetchedAt: string; stale: boolean }

const memory = new Map<string, Held<unknown>>()
const inflight = new Map<string, Promise<unknown>>()
/** After a failed attempt: no new request before `until`; rethrow `error` if there is nothing cached. */
const blocked = new Map<string, { until: number; error: unknown }>()
const strikes = new Map<string, number>()
let pausedUntil = 0

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined)
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** An ISO instant with an explicit offset, or undefined. Never throws. */
function instant(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  try { toMs(v); return v } catch { return undefined }
}

function headerSeconds(res: Response, name: string): number | undefined {
  const raw = res.headers?.get?.(name)
  if (raw == null || raw.trim() === '') return undefined
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

async function fetchJson(url: string): Promise<{ res: Response; body: unknown }> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new Error(`themeparks.wiki request timed out after ${REQUEST_TIMEOUT_MS} ms`))
    }, REQUEST_TIMEOUT_MS)
  })
  const work = (async () => {
    const res = await fetch(url, { signal: controller.signal })
    if (res.status === 429 || !res.ok) return { res, body: undefined }
    return { res, body: await res.json() as unknown }
  })()
  work.catch(() => {}) // the loser of the race must not become an unhandled rejection
  try {
    return await Promise.race([work, timeout])
  } finally {
    clearTimeout(timer)
  }
}

async function request<T>(
  keyName: string, path: string, freshMs: number, parse: (json: unknown, at: number) => T,
): Promise<Fetched<T>> {
  const key = `tpw:${KEY_VERSION}:${keyName}`
  const now = Date.now()
  const out = (h: Held<T>, stale: boolean): Fetched<T> =>
    ({ data: h.data, fetchedAt: new Date(h.at).toISOString(), stale })

  let held = memory.get(key) as Held<T> | undefined
  if (!held) {
    const persisted = cacheGet<Persisted>(key)
    if (isRecord(persisted) && num(persisted.at) !== undefined && 'raw' in persisted) {
      try {
        held = { at: persisted.at, data: parse(persisted.raw, persisted.at) }
        memory.set(key, held)
      } catch {
        held = undefined // wrong shape (older build, corruption): discard
      }
    }
  }
  if (held && now - held.at >= 0 && now - held.at < freshMs) return out(held, false)

  const fallback = (error: unknown): Fetched<T> => {
    if (held) return out(held, true)
    throw error
  }

  const block = blocked.get(key)
  if (block && now < block.until) return fallback(block.error)
  if (now < pausedUntil) return fallback(new Error('themeparks.wiki rate limit reached'))

  const pending = inflight.get(key) as Promise<Fetched<T>> | undefined
  if (pending) return pending

  const run = (async (): Promise<Fetched<T>> => {
    await Promise.resolve() // so a synchronous throw below cannot run `finally` before inflight.set
    try {
      const { res, body } = await fetchJson(`${BASE}${path}`)
      const remaining = headerSeconds(res, 'RateLimit-Remaining')
      const reset = headerSeconds(res, 'RateLimit-Reset')
      if (remaining === 0 && reset !== undefined) {
        pausedUntil = Date.now() + Math.min(Math.max(reset, 1) * 1000, MAX_RATELIMIT_PAUSE_MS)
      }
      if (res.status === 429) {
        const n = (strikes.get(key) ?? 0) + 1
        strikes.set(key, n)
        const exp = Math.min(MIN_INTERVAL_MS * 2 ** (n - 1), MAX_BACKOFF_MS)
        const retryAfter = (headerSeconds(res, 'Retry-After') ?? 0) * 1000
        const error = new Error('themeparks.wiki returned 429')
        blocked.set(key, { until: Date.now() + Math.max(exp, retryAfter), error })
        throw error
      }
      if (!res.ok) throw new Error(`themeparks.wiki returned ${res.status}`)
      const at = Date.now()
      const fresh: Held<T> = { at, data: parse(body, at) }
      memory.set(key, fresh)
      cacheSet<Persisted>(key, { at, raw: body }, STALE_TTL_MS)
      blocked.delete(key)
      strikes.delete(key)
      return out(fresh, false)
    } catch (error) {
      // Cache-bust protection: remember the failure so a retry loop cannot hammer the API.
      const existing = blocked.get(key)
      if (!existing || existing.until <= Date.now()) {
        blocked.set(key, { until: Date.now() + MIN_INTERVAL_MS, error })
      }
      return fallback(error)
    } finally {
      inflight.delete(key)
    }
  })()
  inflight.set(key, run)
  return run
}

export async function fetchChildren(parkId: ParkId): Promise<Attraction[]> {
  const id = parkById(parkId).tpwId
  return (await request(`children:${id}`, `/entity/${id}/children`, CATALOGUE_FRESH_MS, json => {
    const children = isRecord(json) ? json.children : undefined
    if (!Array.isArray(children)) throw new Error('Malformed children response')
    const out: Attraction[] = []
    for (const c of children) {
      if (!isRecord(c)) continue
      const cid = str(c.id), name = str(c.name)
      const kind = c.entityType
      const loc = isRecord(c.location) ? c.location : undefined
      const lat = num(loc?.latitude), lon = num(loc?.longitude)
      if (!cid || !name || (kind !== 'ATTRACTION' && kind !== 'SHOW' && kind !== 'RESTAURANT')) continue
      if (lat === undefined || lon === undefined || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue
      const land = str(c.land)
      out.push(land ? { id: cid, parkId, name, kind, lat, lon, land } : { id: cid, parkId, name, kind, lat, lon })
    }
    return out
  })).data
}

export interface LiveData { waits: LiveWait[]; showtimes: Showtime[]; fetchedAt: string; stale: boolean }

/**
 * `stale` is true when the value came from cache because the network failed, hung, was
 * rate-limited or backed off; `fetchedAt` is when the data was actually obtained.
 * A value inside the 2-minute window is current by policy and reports stale=false.
 */
export async function fetchLive(parkId: ParkId): Promise<LiveData> {
  const id = parkById(parkId).tpwId
  const r = await request(`live:${id}`, `/entity/${id}/live`, MIN_INTERVAL_MS, (json, at) => {
    const liveData = isRecord(json) ? json.liveData : undefined
    if (!Array.isArray(liveData)) throw new Error('Malformed live response')
    const fetchedAt = new Date(at).toISOString()
    const waits: LiveWait[] = []
    const showtimes: Showtime[] = []
    for (const e of liveData) {
      if (!isRecord(e)) continue
      const eid = str(e.id)
      if (!eid) continue
      if (e.entityType === 'ATTRACTION') {
        const queue = isRecord(e.queue) ? e.queue : undefined
        const standby = isRecord(queue?.STANDBY) ? queue.STANDBY : undefined
        const w = num(standby?.waitTime)
        waits.push({
          attractionId: eid,
          waitMinutes: w !== undefined && w >= 0 ? w : null,
          isOpen: e.status === 'OPERATING',
          updatedAt: instant(e.lastUpdated) ?? fetchedAt,
        })
      }
      if (Array.isArray(e.showtimes)) {
        const label = str(e.name) ?? eid
        for (const s of e.showtimes) {
          if (!isRecord(s)) continue
          const start = instant(s.startTime)
          if (!start) continue
          const end = instant(s.endTime)
          showtimes.push(end ? { attractionId: eid, start, end, label } : { attractionId: eid, start, label })
        }
      }
    }
    return { waits, showtimes }
  })
  return { ...r.data, fetchedAt: r.fetchedAt, stale: r.stale }
}

interface ScheduleEntry { date: string; type: 'OPERATING' | 'EXTRA_HOURS'; opening: string; closing: string }

const DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * The API publishes ~30 days ahead, so a null here (nothing published for `date`)
 * is the normal case for a far-off trip. EXTRA_HOURS counts as early entry only when
 * it opens before the regular day; evening extra hours are not early entry.
 */
export async function fetchSchedule(parkId: ParkId, date: string): Promise<ParkHours | null> {
  const id = parkById(parkId).tpwId
  const { data: entries } = await request(`schedule:${id}`, `/entity/${id}/schedule`, SCHEDULE_FRESH_MS, json => {
    const schedule = isRecord(json) ? json.schedule : undefined
    if (!Array.isArray(schedule)) throw new Error('Malformed schedule response')
    const out: ScheduleEntry[] = []
    for (const s of schedule) {
      if (!isRecord(s)) continue
      const d = str(s.date), opening = instant(s.openingTime), closing = instant(s.closingTime)
      if (!d || !DATE.test(d) || !opening || !closing) continue
      if (s.type !== 'OPERATING' && s.type !== 'EXTRA_HOURS') continue
      if (toMs(closing) <= toMs(opening)) continue
      out.push({ date: d, type: s.type, opening, closing })
    }
    return out
  })
  if (!DATE.test(date)) return null
  const day = entries.filter(e => e.date === date)
  const operating = day.filter(e => e.type === 'OPERATING').sort((a, b) => toMs(a.opening) - toMs(b.opening))[0]
  if (!operating) return null
  const early = day
    .filter(e => e.type === 'EXTRA_HOURS' && toMs(e.opening) < toMs(operating.opening))
    .sort((a, b) => toMs(a.opening) - toMs(b.opening))[0]
  return early
    ? { date, opening: operating.opening, closing: operating.closing, earlyEntryOpening: early.opening }
    : { date, opening: operating.opening, closing: operating.closing }
}
