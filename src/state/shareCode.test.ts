import { expect, test } from 'vitest'
import { decodeShare, encodeShare, shareableFrom, SHARE_VERSION, type SharePayload } from './shareCode'
import { initialState } from './store'
import type { Anchor } from '../domain/types'

const anchor: Anchor = {
  id: 'dining:2027-06-18T23:00:00.000Z:toothsome', kind: 'dining', label: 'Toothsome Chocolate Emporium',
  start: '2027-06-18T23:00:00.000Z', end: '2027-06-19T00:30:00.000Z', parkId: 'usf', lat: 28.47, lon: -81.47,
}

const payload: SharePayload = {
  favourites: ['6b6a1f1e-0d4c-4a7c-9d2a-1b2c3d4e5f60', 'f1e2d3c4-b5a6-4789-9012-3456789abcde'],
  dayOverrides: { '2027-06-18': { parkIds: ['epcot'], decided: true }, '2027-06-19': { parkIds: ['animalkingdom'], decided: true } },
  customAnchors: { '2027-06-18': [anchor] },
}

const decoded = (code: string) => JSON.parse(
  new TextDecoder().decode(Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/') + '=='.slice(0, (4 - (code.length % 4)) % 4)), c => c.charCodeAt(0))))

test('a code round-trips exactly', () => {
  const r = decodeShare(encodeShare(payload))
  expect(r.ok).toBe(true)
  if (!r.ok) return
  expect(r.payload).toEqual(payload)
})

test('the code carries the version and exactly the three trip-decision fields', () => {
  const json = decoded(encodeShare(payload))
  expect(Object.keys(json).sort()).toEqual(['customAnchors', 'dayOverrides', 'favourites', 'v'])
  expect(json.v).toBe(SHARE_VERSION)
})

test('nobody else\'s progress travels: shareableFrom picks, it does not omit', () => {
  // A full store state, every progress field non-empty. If any of them reached the code, the other
  // phone would tick off rides that person has never ridden.
  const state = {
    ...initialState(),
    favourites: ['keep-me'], theirFavourites: ['already-imported'],
    completed: { '2027-06-18': ['ridden'] },
    completions: { '2027-06-18': { ridden: { at: '2027-06-18T14:00:00.000Z', waited: 55 } } },
    skipped: { '2027-06-18': ['dropped'] },
    spentOneShots: { '2027-06-18': ['burned'] },
    dismissedOneShots: { '2027-06-18': { burned: 70 } },
    dismissedSwaps: { '2027-06-18': { swapped: 12 } },
    observedWaits: { '2027-06-18': { ridden: [40, 55] } },
    customAnchors: { '2027-06-18': [anchor] },
    dayOverrides: { '2027-06-18': { parkIds: ['epcot' as const], decided: true } },
  }
  expect(Object.keys(shareableFrom(state)).sort()).toEqual(['customAnchors', 'dayOverrides', 'favourites'])
  const json = decoded(encodeShare(state))
  expect(Object.keys(json).sort()).toEqual(['customAnchors', 'dayOverrides', 'favourites', 'v'])
  expect(json.favourites).toEqual(['keep-me'])
  // The imported set is not re-shared either: a code says what ITS owner picked.
  expect(JSON.stringify(json)).not.toContain('already-imported')
  for (const trace of ['ridden', 'dropped', 'burned', 'swapped']) {
    expect(JSON.stringify(json), trace).not.toContain(`"${trace}"`)
  }
})

test('an empty or whitespace-only paste is told apart from a broken one', () => {
  expect(decodeShare('')).toEqual({ ok: false, reason: 'empty' })
  expect(decodeShare('   \n ')).toEqual({ ok: false, reason: 'empty' })
})

test('a code that wrapped onto several lines still decodes', () => {
  const code = encodeShare(payload)
  const wrapped = `${code.slice(0, 20)}\n${code.slice(20, 40)}  ${code.slice(40)}`
  expect(decodeShare(wrapped)).toEqual({ ok: true, payload })
})

test('rubbish, truncated and non-JSON codes are malformed, never a throw', () => {
  expect(decodeShare('not a code at all')).toEqual({ ok: false, reason: 'malformed' })
  expect(decodeShare(encodeShare(payload).slice(0, 30))).toEqual({ ok: false, reason: 'malformed' })
  expect(decodeShare(btoa('[1,2,3]'))).toEqual({ ok: false, reason: 'malformed' })
  expect(decodeShare(btoa('"a string"'))).toEqual({ ok: false, reason: 'malformed' })
  expect(decodeShare(btoa('{"favourites":[],"dayOverrides":{},"customAnchors":{}}'))).toEqual({ ok: false, reason: 'malformed' })
})

const code = (o: Record<string, unknown>) => btoa(JSON.stringify({ v: SHARE_VERSION, favourites: [], dayOverrides: {}, customAnchors: {}, ...o }))

test('a different version fails loudly and names the version it found', () => {
  expect(decodeShare(code({ v: 2 }))).toEqual({ ok: false, reason: 'version', found: 2 })
  expect(decodeShare(code({ v: 0 }))).toEqual({ ok: false, reason: 'version', found: 0 })
  expect(decodeShare(code({ v: 'one' }))).toEqual({ ok: false, reason: 'malformed' })
})

test('the version is read before the fields, so a v2 body is never half-understood', () => {
  // Shaped like nothing this build knows, but it must come back as a version error, not "malformed":
  // the sentence the user needs is "update the app", not "that code is broken".
  expect(decodeShare(btoa(JSON.stringify({ v: 2, picks: ['a'] })))).toEqual({ ok: false, reason: 'version', found: 2 })
})

test('a field of the wrong shape rejects the whole code, so nothing is half-applied', () => {
  expect(decodeShare(code({ favourites: ['ok', 7] }))).toEqual({ ok: false, reason: 'malformed' })
  expect(decodeShare(code({ favourites: 'ok' }))).toEqual({ ok: false, reason: 'malformed' })
  expect(decodeShare(code({ dayOverrides: { d: { parkIds: ['epcot'] } }, favourites: ['ok'] }))).toEqual({
    ok: true, payload: { favourites: ['ok'], dayOverrides: { d: { parkIds: ['epcot'] } }, customAnchors: {} },
  })
})

test('an unknown park id never reaches the store (parkById would throw on it)', () => {
  expect(decodeShare(code({ dayOverrides: { d: { parkIds: ['narnia'] } } }))).toEqual({ ok: false, reason: 'malformed' })
  expect(decodeShare(code({ customAnchors: { d: [{ ...anchor, parkId: 'narnia' }] } }))).toEqual({ ok: false, reason: 'malformed' })
  expect(decodeShare(code({ dayOverrides: { d: { decided: 'yes' } } }))).toEqual({ ok: false, reason: 'malformed' })
})

test('an anchor is rebuilt field by field: required fields enforced, extras dropped', () => {
  for (const bad of [{ id: 1 }, { label: null }, { start: undefined }, { kind: 'brunch' }, { end: 5 }, { lat: 'north' }]) {
    expect(decodeShare(code({ customAnchors: { d: [{ ...anchor, ...bad }] } })), JSON.stringify(bad))
      .toEqual({ ok: false, reason: 'malformed' })
  }
  const r = decodeShare(code({ customAnchors: { d: [{ ...anchor, sneaky: 'rm -rf' }] } }))
  expect(r.ok).toBe(true)
  if (!r.ok) return
  expect(r.payload.customAnchors.d[0]).toEqual(anchor)
})

test('an anchor with no end and no coordinates survives without gaining undefined keys', () => {
  const bare: Anchor = { id: 'a1', kind: 'custom', label: 'Dinner', start: '2027-06-14T23:00:00.000Z', parkId: 'usf' }
  const r = decodeShare(encodeShare({ favourites: [], dayOverrides: {}, customAnchors: { d: [bare] } }))
  expect(r.ok).toBe(true)
  if (!r.ok) return
  expect(Object.keys(r.payload.customAnchors.d[0]).sort()).toEqual(['id', 'kind', 'label', 'parkId', 'start'])
})

test('a name with an accent survives the trip (btoa alone would throw on it)', () => {
  const p: SharePayload = {
    favourites: [], dayOverrides: {},
    customAnchors: { d: [{ ...anchor, label: 'Café Tu Tu Tango — 19:30 · Jürgen' }] },
  }
  const r = decodeShare(encodeShare(p))
  expect(r.ok).toBe(true)
  if (!r.ok) return
  expect(r.payload.customAnchors.d[0].label).toBe('Café Tu Tu Tango — 19:30 · Jürgen')
})

test('an empty trip encodes and decodes to an empty trip', () => {
  expect(decodeShare(encodeShare({ favourites: [], dayOverrides: {}, customAnchors: {} })))
    .toEqual({ ok: true, payload: { favourites: [], dayOverrides: {}, customAnchors: {} } })
})
