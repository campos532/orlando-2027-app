// The one-time hand-off between two phones. There is no server and no account (both explicit
// non-goals), so the only way the second phone learns what the first one decided is a string the
// travellers pass between themselves.
//
// What travels is TRIP DECISIONS, never one person's progress through a day. `completed`, `skipped`,
// `spentOneShots`, `dismissedOneShots`, `dismissedSwaps`, `observedWaits` and `completions` are
// facts about one body standing in one queue; pasted onto the other phone they would tick off rides
// that person has not ridden and mute prompts they have never seen. `shareableFrom` is the single
// place that decides this, so the list cannot drift from the list the tests check.
//
// The payload carries an explicit version. A future format change must fail loudly on an old phone
// ("this code is from a different version") rather than half-apply and corrupt a trip.
import { PARKS } from '../data/parks'
import type { Anchor, AnchorKind, ParkId, TripDay } from '../domain/types'

export const SHARE_VERSION = 1

type ByDate<T> = Record<string, T>

/** Exactly the three trip-decision fields, plus the version. Nothing else is ever encoded. */
export interface SharePayload {
  favourites: string[]
  dayOverrides: ByDate<Partial<TripDay>>
  customAnchors: ByDate<Anchor[]>
}

/** 'empty' is not an error the user made; the other two are worth different sentences. */
export type ShareFailure =
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'malformed' }
  | { ok: false; reason: 'version'; found: number }

export type ShareResult = { ok: true; payload: SharePayload } | ShareFailure

/**
 * What of a store state is shareable. Takes the whole state so the exclusions are made HERE, by
 * picking, rather than by every caller remembering what to leave out.
 */
export const shareableFrom = (s: SharePayload): SharePayload => ({
  favourites: [...s.favourites],
  dayOverrides: s.dayOverrides,
  customAnchors: s.customAnchors,
})

// --- base64url, with no dependency ------------------------------------------------------------
// Attraction ids are UUIDs, so the string is long. That is fine: it is copied and pasted, never typed.

const toBase64Url = (text: string): string => {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const fromBase64Url = (code: string): string => {
  const padded = code.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0))
  // fatal: a code mangled in transit must be rejected, not decoded into replacement characters.
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

// --- validation -------------------------------------------------------------------------------
// This is our own format, so it is validated strictly and rejected whole: a code that is not exactly
// what this build writes changes nothing at all. (Persisted state is the opposite case and is cleaned
// entry by entry in store.ts — there, throwing away a field means losing data nobody can paste back.)

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const KNOWN_PARKS = new Set<string>(PARKS.map(p => p.id))
const KNOWN_KINDS = new Set<AnchorKind>(['show', 'meet', 'dining', 'transfer', 'parkOpen', 'parkClose', 'earlyEntry', 'custom'])
const isParkId = (v: unknown): v is ParkId => typeof v === 'string' && KNOWN_PARKS.has(v)
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

const readStrings = (v: unknown): string[] | null =>
  Array.isArray(v) && v.every(x => typeof x === 'string') ? (v as string[]) : null

/** parkIds feeds parkById, which throws on an unknown id: a bad one must never get past here. */
function readDayOverride(v: unknown): Partial<TripDay> | null {
  if (!isRecord(v)) return null
  const out: Partial<TripDay> = {}
  if (v.parkIds !== undefined) {
    if (!Array.isArray(v.parkIds) || !v.parkIds.every(isParkId)) return null
    out.parkIds = v.parkIds as ParkId[]
  }
  if (v.decided !== undefined) {
    if (typeof v.decided !== 'boolean') return null
    out.decided = v.decided
  }
  return out
}

/** Rebuilt field by field, so nothing unrecognised rides along into persisted state. */
function readAnchor(v: unknown): Anchor | null {
  if (!isRecord(v)) return null
  const { id, kind, label, start, end, parkId, attractionId, lat, lon } = v
  if (typeof id !== 'string' || typeof label !== 'string' || typeof start !== 'string') return null
  if (typeof kind !== 'string' || !KNOWN_KINDS.has(kind as AnchorKind)) return null
  if (!isParkId(parkId)) return null
  if (end !== undefined && typeof end !== 'string') return null
  if (attractionId !== undefined && typeof attractionId !== 'string') return null
  if ((lat !== undefined && !isFiniteNum(lat)) || (lon !== undefined && !isFiniteNum(lon))) return null
  return {
    id, kind: kind as AnchorKind, label, start, parkId,
    ...(end === undefined ? {} : { end }),
    ...(attractionId === undefined ? {} : { attractionId }),
    ...(isFiniteNum(lat) ? { lat } : {}), ...(isFiniteNum(lon) ? { lon } : {}),
  }
}

function readByDate<T>(v: unknown, read: (x: unknown) => T | null): ByDate<T> | null {
  if (!isRecord(v)) return null
  const out: ByDate<T> = {}
  for (const [date, value] of Object.entries(v)) {
    const kept = read(value)
    if (kept === null) return null
    out[date] = kept
  }
  return out
}

const readAnchors = (v: unknown): Anchor[] | null => {
  if (!Array.isArray(v)) return null
  const out: Anchor[] = []
  for (const x of v) {
    const a = readAnchor(x)
    if (a === null) return null
    out.push(a)
  }
  return out
}

// --- the two ends -------------------------------------------------------------------------------

export function encodeShare(payload: SharePayload): string {
  const s = shareableFrom(payload)
  return toBase64Url(JSON.stringify({
    v: SHARE_VERSION, favourites: s.favourites, dayOverrides: s.dayOverrides, customAnchors: s.customAnchors,
  }))
}

/** Never throws. Whitespace anywhere in the pasted text is ignored: a long code wraps when it is sent. */
export function decodeShare(text: string): ShareResult {
  const code = typeof text === 'string' ? text.replace(/\s+/g, '') : ''
  if (code === '') return { ok: false, reason: 'empty' }

  let parsed: unknown
  try {
    parsed = JSON.parse(fromBase64Url(code))
  } catch {
    return { ok: false, reason: 'malformed' }
  }
  if (!isRecord(parsed)) return { ok: false, reason: 'malformed' }
  // The version is read before anything else: a v2 code's fields are not this build's to interpret.
  if (!isFiniteNum(parsed.v)) return { ok: false, reason: 'malformed' }
  if (parsed.v !== SHARE_VERSION) return { ok: false, reason: 'version', found: parsed.v }

  const favourites = readStrings(parsed.favourites)
  const dayOverrides = readByDate(parsed.dayOverrides, readDayOverride)
  const customAnchors = readByDate(parsed.customAnchors, readAnchors)
  if (favourites === null || dayOverrides === null || customAnchors === null) return { ok: false, reason: 'malformed' }

  return { ok: true, payload: { favourites, dayOverrides, customAnchors } }
}
