import { expect, test } from 'vitest'
import { canForget, forgetSentence, buildShareCode, importedLine, importWarning, previewImport, shareMethod, SHARE_BUTTON, summarise } from './buildShare'
import { encodeShare, SHARE_VERSION, type SharePayload } from '../state/shareCode'
import type { Anchor } from '../domain/types'
import { applyImport, noImportedChanges } from '../state/imported'

const anchor = (id: string): Anchor =>
  ({ id, kind: 'dining', label: 'Toothsome', start: '2027-06-18T23:00:00.000Z', parkId: 'usf' })

const payload = (o: Partial<SharePayload> = {}): SharePayload =>
  ({ favourites: [], dayOverrides: {}, customAnchors: {}, ...o })

const FULL = payload({
  favourites: Array.from({ length: 14 }, (_, i) => `fav-${i}`),
  dayOverrides: { '2027-06-18': { parkIds: ['epcot'] }, '2027-06-19': { parkIds: ['animalkingdom'] } },
  customAnchors: { '2027-06-18': [anchor('d1')] },
})

// --- how the code leaves the phone ---------------------------------------------------------------

test('the share sheet is preferred, then the clipboard, then a box to select', () => {
  expect(shareMethod({ share: () => Promise.resolve(), clipboard: { writeText: () => Promise.resolve() } as unknown as Clipboard })).toBe('share')
  expect(shareMethod({ clipboard: { writeText: () => Promise.resolve() } as unknown as Clipboard })).toBe('copy')
  expect(shareMethod({})).toBe('select')
  expect(shareMethod(undefined)).toBe('select')
  // A browser that exposes `clipboard` without `writeText` (insecure context) is not a copy target.
  expect(shareMethod({ clipboard: {} as unknown as Clipboard })).toBe('select')
})

test('each method has its own button wording', () => {
  expect(SHARE_BUTTON.share).toBe('Send the code')
  expect(SHARE_BUTTON.copy).toBe('Copy the code')
  expect(SHARE_BUTTON.select).toBe('Select the code below')
})

// --- the summary ---------------------------------------------------------------------------------

test('the summary names all three counts, in the spec\'s words', () => {
  expect(summarise({ favourites: 14, dayChanges: 2, bookings: 1 })).toBe('14 favourites, 2 day changes, 1 booking')
})

test('every count is singular at one and plural everywhere else, zero included', () => {
  expect(summarise({ favourites: 1, dayChanges: 1, bookings: 1 })).toBe('1 favourite, 1 day change, 1 booking')
  expect(summarise({ favourites: 0, dayChanges: 0, bookings: 0 })).toBe('0 favourites, 0 day changes, 0 bookings')
  expect(summarise({ favourites: 2, dayChanges: 12, bookings: 2 })).toBe('2 favourites, 12 day changes, 2 bookings')
})

test('building a code says exactly what went into it', () => {
  const s = buildShareCode(FULL)
  expect(s.counts).toEqual({ favourites: 14, dayChanges: 2, bookings: 1 })
  expect(s.summary).toBe('14 favourites, 2 day changes, 1 booking')
  expect(s.code).toBe(encodeShare(FULL))
})

test('a repeated favourite is counted once, and bookings are counted across every day', () => {
  const s = buildShareCode(payload({
    favourites: ['a', 'a', 'b'],
    customAnchors: { d1: [anchor('x'), anchor('y')], d2: [anchor('z')] },
  }))
  expect(s.counts).toEqual({ favourites: 2, dayChanges: 0, bookings: 3 })
})

// --- the import preview ---------------------------------------------------------------------------

test('a good code previews what will happen and applies nothing', () => {
  const r = previewImport(encodeShare(FULL))
  expect(r.ok).toBe(true)
  if (!r.ok) return
  expect(r.summary).toBe('14 favourites, 2 day changes, 1 booking')
  expect(r.payload.favourites).toHaveLength(14)
  expect(r.replaces).toBe(0)
})

test('a code that wrapped in a message still previews', () => {
  const code = encodeShare(FULL)
  const r = previewImport(`${code.slice(0, 30)}\n${code.slice(30)}`)
  expect(r.ok).toBe(true)
})

test('an empty box asks for the code rather than calling it broken', () => {
  expect(previewImport('')).toEqual({ ok: false, error: 'Paste the code into the box first.' })
  expect(previewImport('   ')).toEqual({ ok: false, error: 'Paste the code into the box first.' })
})

test('a broken code says so, exactly, and in one sentence about length', () => {
  expect(previewImport('nonsense')).toEqual({
    ok: false, error: "That code can't be read. Copy the whole thing — it is long — and paste it again.",
  })
  // Truncated in the paste: the commonest real failure.
  expect(previewImport(encodeShare(FULL).slice(0, 40)).ok).toBe(false)
})

test('a wrong-version code fails loudly and names both versions', () => {
  const future = btoa(JSON.stringify({ v: 9, favourites: [], dayOverrides: {}, customAnchors: {} }))
  expect(previewImport(future)).toEqual({
    ok: false,
    error: `That code was made by a different version of the app (version 9; this phone writes version ${SHARE_VERSION}). Update both phones, then share again.`,
  })
})

test('an empty but valid code previews as three zeros, not as an error', () => {
  const r = previewImport(encodeShare(payload()))
  expect(r.ok).toBe(true)
  if (!r.ok) return
  expect(r.summary).toBe('0 favourites, 0 day changes, 0 bookings')
})

test('the preview says how many it will replace', () => {
  const r = previewImport(encodeShare(FULL), ['old-1', 'old-2', 'old-3'])
  expect(r.ok).toBe(true)
  if (!r.ok) return
  expect(r.replaces).toBe(3)
})

test('the replace warning appears only when there is something to replace', () => {
  expect(importWarning(0)).toBeNull()
  expect(importWarning(1)).toBe('This replaces the 1 favourite imported last time. Your own stars are not touched.')
  expect(importWarning(12)).toBe('This replaces the 12 favourites imported last time. Your own stars are not touched.')
})

test('the standing line appears only once a list has been imported', () => {
  expect(importedLine([])).toBeNull()
  expect(importedLine(['a'])).toBe('1 favourite imported from the other phone. They are planned alongside yours and marked THEIRS or BOTH.')
  expect(importedLine(['a', 'b'])).toBe('2 favourites imported from the other phone. They are planned alongside yours and marked THEIRS or BOTH.')
})

// --- what "Forget their list" promises ---------------------------------------------------------------

const slice = () => ({ dayOverrides: {}, customAnchors: {}, importedChanges: noImportedChanges() })
const imp = (s: ReturnType<typeof slice>, p: Partial<SharePayload>) => applyImport(s, payload(p))
const picks = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`)
const dinner = (id: string, label: string): Anchor => ({ ...anchor(id), label })

test('the sentence says what goes, with exact counts', () => {
  const s = imp(slice(), { dayOverrides: { '2027-06-18': { decided: true } }, customAnchors: { '2027-06-19': [dinner('a', 'Mythos'), dinner('b', 'Toothsome')] } })
  expect(forgetSentence(picks(14), s)).toBe('Forgets 14 of their picks, 1 day change and 2 bookings. Your own stars are not touched.')
})

test('a single pick and nothing else', () => {
  expect(forgetSentence(['p0'], slice())).toBe('Forgets their 1 pick. Your own stars are not touched.')
})

test('what has been edited since is named as kept, and is not counted as removed', () => {
  const s0 = imp(slice(), { dayOverrides: { '2027-06-18': { parkIds: ['epcot'] }, '2027-06-20': { parkIds: ['usf'] } } })
  const s = { ...s0, dayOverrides: { ...s0.dayOverrides, '2027-06-18': { parkIds: ['busch' as const] } } }
  expect(forgetSentence(picks(14), s)).toBe(
    'Forgets 14 of their picks and 1 day change. Keeps the 18 Jun change, which you have edited since. Your own stars are not touched.')
})

test('an edited booking is named by what it is and when', () => {
  const s0 = imp(slice(), { customAnchors: { '2027-06-19': [dinner('a', 'Mythos')] } })
  const s = { ...s0, customAnchors: { '2027-06-19': [dinner('a', 'Mythos, moved')] } }
  expect(forgetSentence([], s)).toBe('Forgets nothing that is still here. Keeps the Mythos, moved booking on 19 Jun, which you have edited since. Your own stars are not touched.')
})

test('several kept changes read as a list', () => {
  const s0 = imp(slice(), { dayOverrides: { '2027-06-18': { parkIds: ['epcot'] }, '2027-06-20': { parkIds: ['usf'] } } })
  const s = { ...s0, dayOverrides: { '2027-06-18': { parkIds: ['busch' as const] }, '2027-06-20': { parkIds: ['ioa' as const] } } }
  expect(forgetSentence([], s)).toContain('Keeps the 18 Jun change and the 20 Jun change, which you have edited since.')
})

test('forgetting is offered when there are picks or recorded changes, and not otherwise', () => {
  expect(canForget([], noImportedChanges())).toBe(false)
  expect(canForget(['x'], noImportedChanges())).toBe(true)
  expect(canForget([], imp(slice(), { dayOverrides: { '2027-06-18': { decided: true } } }).importedChanges)).toBe(true)
})
