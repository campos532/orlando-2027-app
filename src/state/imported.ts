// What a share-code import changed in the owner's OWN data, remembered so "Forget their list" can
// undo it without ever clobbering something the owner did afterwards.
//
// Pure: no React, no store, no clock. The store calls these; the confirmation text calls the same
// `planForget` the action does, so what is promised is exactly what happens.
import type { Anchor, TripDay } from '../domain/types'
import type { SharePayload } from './shareCode'

type ByDate<T> = Record<string, T>
type Override = Partial<TripDay>

/**
 * Per date: the override as the import left it (`applied`) and what the date held before (`before`,
 * null when there was nothing). Per date and anchor id likewise. Forgetting restores `before` — but only
 * where the live value is still exactly `applied`; anything else was edited since and now belongs to
 * the owner.
 */
export interface ImportedChanges {
  dayOverrides: ByDate<{ applied: Override; before: Override | null }>
  customAnchors: ByDate<Record<string, { applied: Anchor; before: Anchor | null }>>
}

export const noImportedChanges = (): ImportedChanges => ({ dayOverrides: {}, customAnchors: {} })

export const hasImportedChanges = (c: ImportedChanges): boolean =>
  Object.keys(c.dayOverrides).length > 0 || Object.keys(c.customAnchors).length > 0

/** Structural equality over JSON-shaped values; a key holding `undefined` counts as absent (JSON drops it). */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    const bb = b as unknown[]
    return a.length === bb.length && a.every((x, i) => same(x, bb[i]))
  }
  const ka = Object.keys(a).filter(k => (a as Record<string, unknown>)[k] !== undefined)
  const kb = Object.keys(b).filter(k => (b as Record<string, unknown>)[k] !== undefined)
  return ka.length === kb.length && ka.every(k => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

/**
 * Imported bookings laid over the owner's own, one date at a time and one id at a time: an anchor
 * they already have with the same id is replaced by the imported one, everything else is kept.
 */
const mergeAnchors = (mine: ByDate<Anchor[]>, theirs: ByDate<Anchor[]>): ByDate<Anchor[]> => {
  const out: ByDate<Anchor[]> = { ...mine }
  for (const [date, incoming] of Object.entries(theirs)) {
    const ids = new Set(incoming.map(a => a.id))
    out[date] = [...(mine[date] ?? []).filter(a => !ids.has(a.id)), ...incoming]
  }
  return out
}

export interface ImportSlice { dayOverrides: ByDate<Override>; customAnchors: ByDate<Anchor[]>; importedChanges: ImportedChanges }

/**
 * Applies the day changes and bookings of a share code, and returns the new record of what came from
 * it. The record REPLACES the previous import's — except that where the previous import's value is
 * still sitting there untouched, its `before` is carried forward: otherwise re-importing the same code
 * would record "before = the earlier import" and forgetting could never take it out.
 */
export function applyImport(s: ImportSlice, payload: SharePayload): ImportSlice {
  const dayOverrides: ByDate<Override> = { ...s.dayOverrides }
  const recOver: ImportedChanges['dayOverrides'] = {}
  for (const [date, over] of Object.entries(payload.dayOverrides)) {
    const current = s.dayOverrides[date]
    const applied: Override = { ...current, ...over }
    const prev = s.importedChanges.dayOverrides[date]
    const before = prev && current !== undefined && same(current, prev.applied) ? prev.before : (current ?? null)
    dayOverrides[date] = applied
    // Nothing changed and nothing earlier to carry: this date did not come from the import.
    if (before !== null && same(before, applied)) continue
    recOver[date] = { applied, before }
  }

  const recAnch: ImportedChanges['customAnchors'] = {}
  for (const [date, incoming] of Object.entries(payload.customAnchors)) {
    for (const a of incoming) {
      const current = (s.customAnchors[date] ?? []).find(x => x.id === a.id)
      const prev = s.importedChanges.customAnchors[date]?.[a.id]
      const before = prev && current && same(current, prev.applied) ? prev.before : (current ?? null)
      if (before !== null && same(before, a)) continue
      recAnch[date] = { ...recAnch[date], [a.id]: { applied: a, before } }
    }
  }
  return {
    dayOverrides,
    customAnchors: mergeAnchors(s.customAnchors, payload.customAnchors),
    importedChanges: { dayOverrides: recOver, customAnchors: recAnch },
  }
}

export type KeptChange = { kind: 'change'; date: string } | { kind: 'booking'; date: string; label: string }

export interface ForgetPlan {
  dayOverrides: ByDate<Override>
  customAnchors: ByDate<Anchor[]>
  removed: { dayChanges: number; bookings: number }
  /** Imported changes the owner has edited since: left exactly as they are. Sorted by date. */
  kept: KeptChange[]
}

/** What forgetting the import does to the owner's own data. Does nothing itself. */
export function planForget(s: Omit<ImportSlice, never>): ForgetPlan {
  const dayOverrides: ByDate<Override> = { ...s.dayOverrides }
  const customAnchors: ByDate<Anchor[]> = { ...s.customAnchors }
  const removed = { dayChanges: 0, bookings: 0 }
  const kept: KeptChange[] = []

  for (const [date, rec] of Object.entries(s.importedChanges.dayOverrides)) {
    const current = s.dayOverrides[date]
    if (current === undefined) continue // already gone: nothing to undo, nothing to report
    if (!same(current, rec.applied)) { kept.push({ kind: 'change', date }); continue }
    if (rec.before === null) delete dayOverrides[date]
    else dayOverrides[date] = rec.before
    removed.dayChanges++
  }

  for (const [date, byId] of Object.entries(s.importedChanges.customAnchors)) {
    let list = [...(s.customAnchors[date] ?? [])]
    for (const [id, rec] of Object.entries(byId)) {
      const at = list.findIndex(a => a.id === id)
      if (at < 0) continue
      if (!same(list[at], rec.applied)) { kept.push({ kind: 'booking', date, label: list[at].label }); continue }
      list = list.filter((_, i) => i !== at)
      if (rec.before !== null) list.push(rec.before)
      removed.bookings++
    }
    if (list.length) customAnchors[date] = list
    else delete customAnchors[date]
  }

  kept.sort((a, b) => a.date.localeCompare(b.date))
  return { dayOverrides, customAnchors, removed, kept }
}
