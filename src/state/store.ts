// The two travellers' durable record: on-device only, no server, no account.
// Every storage touch is guarded (Safari private mode throws) so the app renders without it,
// and anything read back is validated, so a blob from an older build cannot be trusted blindly.
import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import { PARKS } from '../data/parks'
import { SWAP_THRESHOLD_MINUTES } from '../domain/swaps'
import type { Anchor, LiveWait, ParkId, TripDay } from '../domain/types'
import { applyImport, noImportedChanges, planForget, type ImportedChanges } from './imported'
import type { SharePayload } from './shareCode'

export const STORAGE_KEY = 'orlando-2027'
/**
 * Bump this ONLY when old data cannot satisfy the new shape, and write a `migrate` for it in the same
 * breath: the migrate below discards every version it does not recognise, so a bump without one throws
 * away a trip that is already on two phones.
 *
 * `theirFavourites` (the imported set) was added WITHOUT a bump on purpose. It is additive with a safe
 * default: a saved v1 blob simply has no such key, the sanitiser leaves the field out, and the initial
 * `[]` stands — which is exactly right, since a phone that has never imported anything has no imported
 * set. An older build reading a newer blob drops the key it does not know and is likewise unharmed.
 */
export const STORAGE_VERSION = 1

type ByDate<T> = Record<string, T>

/** `waited` is the posted standby wait when they joined the queue, not a stopwatch reading. */
export interface Completion { at: string; waited: number | null }

interface Data {
  /** THIS phone's owner's own stars. Only `toggleFavourite` ever writes it. */
  favourites: string[]
  /**
   * The other traveller's stars, as they were in the share code that was imported. Deliberately NOT
   * merged into `favourites`: the whole point of the feature is that the screens can say whose pick a
   * thing is. The PLANNING set is the union of the two — see buildFace — and starring never touches
   * this list, so an imported pick the owner does not want is skipped on the day like any other, or
   * the whole import is cleared.
   */
  theirFavourites: string[]
  completed: ByDate<string[]>
  /** What was known when a ride was ticked off: when, and the posted wait at that moment (null if no live reading). */
  completions: ByDate<Record<string, Completion>>
  skipped: ByDate<string[]>
  spentOneShots: ByDate<string[]>
  /** "Not now" answers to a one-shot prompt: date -> attractionId -> the wait they said it at. */
  dismissedOneShots: ByDate<Record<string, number>>
  /** "Not now" answers to a swap suggestion: date -> attractionId -> the net minutes saved when declined. */
  dismissedSwaps: ByDate<Record<string, number>>
  /** date -> attractionId -> every open wait seen on a live poll that day. */
  observedWaits: ByDate<Record<string, number[]>>
  customAnchors: ByDate<Anchor[]>
  dayOverrides: ByDate<Partial<TripDay>>
  /**
   * Which of `dayOverrides` / `customAnchors` arrived with the last import, and what they replaced, so
   * forgetting can take out exactly those and spare anything edited since. See imported.ts.
   */
  importedChanges: ImportedChanges
}

interface Actions {
  /** The owner's own list, and only ever that one. An imported favourite is never toggled off here. */
  toggleFavourite(id: string): void
  /**
   * Applies a decoded share code. `theirFavourites` is REPLACED, never added to, so importing a
   * second (or corrected) code from the same phone cannot accumulate rides she has since unstarred.
   *
   * Day re-assignments and dining bookings are different in kind: they are facts about the trip, not
   * one person's opinion, so they are applied into the owner's own data — per date for an override
   * (so a day she changed and one he changed both survive), and per anchor id for a booking, which
   * makes re-importing the same code a no-op for them. What was applied is recorded in
   * `importedChanges` (replacing the previous import's record) so `forgetImport` can undo it.
   */
  importShared(payload: SharePayload): void
  /**
   * Forget the import: `theirFavourites` is emptied, and the day changes and bookings that came with
   * it are taken back — each only if it is still exactly as imported. Whatever the owner edited since
   * stays. The owner's own favourites are untouched. `planForget` says in advance what this does.
   */
  forgetImport(): void
  /** `info` is kept only for the first tick of a ride: a second tap must not overwrite when it really happened. */
  markComplete(date: string, id: string, info?: Completion): void
  markSkipped(date: string, id: string): void
  spendOneShot(date: string, id: string): void
  /**
   * Dedup for proposeOneShot, which is pure and re-fires on every poll while a wait sits at its
   * peak. Records the wait at which the travellers said "not now". Re-dismissing overwrites it.
   * There is exactly one skip per ride, so muting forever would waste it: see isOneShotMuted.
   */
  dismissOneShot(date: string, id: string, atWait: number): void
  /**
   * True while a dismissal still holds: currentWait < dismissedAtWait + SWAP_THRESHOLD_MINUTES.
   * Once the queue is materially worse than when they declined, it is worth asking again.
   * Callers add muted ids to proposeOneShot's `spent` set; they must supply the current wait,
   * so nothing can be muted indefinitely by accident.
   */
  isOneShotMuted(date: string, id: string, currentWait: number): boolean
  /**
   * Sibling of dismissOneShot for swap suggestions. "Not now" declines THIS suggestion only: the
   * ride stays in the plan. Records the net minutes the swap would have saved (SwapProposal.saves).
   */
  dismissSwap(date: string, id: string, atNet: number): void
  /** True while currentNet < atNet + SWAP_THRESHOLD_MINUTES: ask again once it is materially better. */
  isSwapMuted(date: string, id: string, currentNet: number): boolean
  /**
   * Append one live poll. Call it BEFORE proposeOneShot on every poll, so the observedToday you
   * hand proposeOneShot (`observedWaits[date]`) INCLUDES the current reading. The domain
   * function's three-observation floor therefore counts the current poll: the earliest possible
   * prompt is the third poll of the day. Only open, finite, non-negative waits are recorded
   * (closed or null is never a zero-minute wait). Other days are dropped to bound storage.
   * NOT idempotent: an identical poll recorded twice is two observations. The caller contract is
   * one call per completed fetch (key the effect on the fetch result, e.g. fetchedAt), never per
   * render; React StrictMode's double-invoked effects must not reach this action twice.
   */
  recordObservation(date: string, waits: LiveWait[]): void
  addAnchor(date: string, anchor: Anchor): void
  removeAnchor(date: string, id: string): void
  setDayParks(date: string, parkIds: ParkId[]): void
  /**
   * The day editor's write: sets the parks of one or more days AND settles them (decided: true), in one
   * update so swapping two days can never persist half a swap.
   */
  applyDayParks(changes: ByDate<ParkId[]>): void
  /**
   * Moves a want from one day to another day at the same park. A day plans every want in its parks —
   * the union of this phone's favourites and the imported ones — so a move is: dropped on `from` (it stays visible there as dropped),
   * un-dropped on `to`, and added to THIS phone's own favourites if it was not already in them (moving
   * one of hers is a decision of his, so it becomes his pick too). The caller (moveTargets) guarantees `to` is at
   * the ride's park; this action does not know parks. `from === to` is ignored.
   */
  moveWantToDay(id: string, from: string, to: string): void
  /** Forgets the day's park re-assignment and added anchors. Ticked/skipped progress is kept. */
  resetDay(date: string): void
}

export type AppState = Data & Actions

export const initialState = (): Data => ({
  favourites: [], theirFavourites: [], completed: {}, completions: {}, skipped: {}, spentOneShots: {},
  dismissedOneShots: {}, dismissedSwaps: {}, observedWaits: {}, customAnchors: {}, dayOverrides: {},
  importedChanges: noImportedChanges(),
})

/** `undefined` or NaN would be dropped by JSON and fail the load-time check, losing every record: store null. */
const normalise = (c: Completion): Completion => ({ at: c.at, waited: typeof c.waited === 'number' && Number.isFinite(c.waited) ? c.waited : null })

const addTo = (m: ByDate<string[]>, date: string, id: string): ByDate<string[]> =>
  (m[date] ?? []).includes(id) ? m : { ...m, [date]: [...(m[date] ?? []), id] }

const removeFrom = (m: ByDate<string[]>, date: string, id: string): ByDate<string[]> => {
  if (!(m[date] ?? []).includes(id)) return m
  const { [date]: list, ...rest } = m
  const left = list.filter(x => x !== id)
  return left.length ? { ...rest, [date]: left } : rest
}

function omit<T>(m: ByDate<T>, date: string): ByDate<T> {
  if (!(date in m)) return m
  const { [date]: _gone, ...rest } = m
  return rest
}

// localStorage that never throws: getItem/setItem/removeItem failures degrade to "nothing stored".
const safeStorage: StateStorage = {
  getItem: name => { try { return localStorage.getItem(name) } catch { return null } },
  setItem: (name, value) => { try { localStorage.setItem(name, value) } catch { /* in-memory state still works */ } },
  removeItem: name => { try { localStorage.removeItem(name) } catch { /* ignore */ } },
}

// Everything the persist middleware calls while hydrating must be declared ABOVE useStore:
// with synchronous storage zustand hydrates inside create(), and a const still in its temporal
// dead zone throws a ReferenceError that zustand swallows (the store would start silently empty,
// and the first write would overwrite the saved trip).
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isFiniteNum = (x: unknown) => typeof x === 'number' && Number.isFinite(x)
const isCompletion = (v: unknown) => isRecord(v) && typeof v.at === 'string' && (v.waited === null || isFiniteNum(v.waited))
const KNOWN_PARKS = new Set<string>(PARKS.map(p => p.id))
// parkIds feeds parkById, which throws on an unknown id: a bad one must never get past the sanitiser.
const isDayOverride = (v: unknown) => isRecord(v)
  && (v.parkIds === undefined || (Array.isArray(v.parkIds) && v.parkIds.every(p => typeof p === 'string' && KNOWN_PARKS.has(p))))
  && (v.decided === undefined || typeof v.decided === 'boolean')
const isAnchor = (v: unknown) => isRecord(v) && typeof v.id === 'string' && typeof v.start === 'string'

/**
 * Every field is cleaned ENTRY BY ENTRY, never accepted or rejected whole.
 *
 * Rejecting whole fields is how one malformed anchor in one day's customAnchors took every dining
 * booking for the entire trip with it — and the next write persisted the loss. The same went for
 * `favourites`: one non-string and the shared list they spent weeks building was gone for good.
 *
 * A cleaner returns the value to keep, or `undefined` for "there is nothing usable here", in which
 * case the field or entry is simply left out and the initial value stands.
 */
const keepStrings = (v: unknown): string[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined
const keepNums = (v: unknown): number[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is number => isFiniteNum(x)) : undefined
const keepNum = (v: unknown): number | undefined => (isFiniteNum(v) ? (v as number) : undefined)
const keepCompletion = (v: unknown): Completion | undefined => (isCompletion(v) ? (v as Completion) : undefined)
const keepAnchors = (v: unknown): Anchor[] | undefined =>
  Array.isArray(v) ? (v.filter(isAnchor) as unknown as Anchor[]) : undefined
const keepDayOverride = (v: unknown): Partial<TripDay> | undefined =>
  (isDayOverride(v) ? (v as Partial<TripDay>) : undefined)

/** A date-keyed map cleaned one date at a time: a bad Tuesday never costs you Wednesday. */
const byDate = <T>(keep: (v: unknown) => T | undefined) => (v: unknown): ByDate<T> | undefined => {
  if (!isRecord(v)) return undefined
  const out: ByDate<T> = {}
  for (const [date, value] of Object.entries(v)) {
    const kept = keep(value)
    if (kept !== undefined) out[date] = kept
  }
  return out
}

/** The same, one id at a time, for the maps keyed by attraction inside a date. */
const byId = <T>(keep: (v: unknown) => T | undefined) => (v: unknown): Record<string, T> | undefined => {
  if (!isRecord(v)) return undefined
  const out: Record<string, T> = {}
  for (const [id, value] of Object.entries(v)) {
    const kept = keep(value)
    if (kept !== undefined) out[id] = kept
  }
  return out
}

/**
 * The import record, cleaned entry by entry like everything else: a date or an anchor whose entry is
 * malformed loses only itself (its change simply stops being undoable and stays as the owner's).
 */
const keepRecord = <T>(keepApplied: (v: unknown) => T | undefined) => (v: unknown): { applied: T; before: T | null } | undefined => {
  if (!isRecord(v)) return undefined
  const applied = keepApplied(v.applied)
  if (applied === undefined) return undefined
  if (v.before === null) return { applied, before: null }
  const before = keepApplied(v.before)
  return before === undefined ? undefined : { applied, before }
}
const keepImportedChanges = (v: unknown): ImportedChanges | undefined => {
  if (!isRecord(v)) return undefined
  return {
    dayOverrides: byDate(keepRecord(keepDayOverride))(v.dayOverrides) ?? {},
    customAnchors: byDate(byId(keepRecord(a => (isAnchor(a) ? (a as unknown as Anchor) : undefined))))(v.customAnchors) ?? {},
  }
}

const cleaners: { [K in keyof Data]: (v: unknown) => Data[K] | undefined } = {
  favourites: keepStrings,
  theirFavourites: keepStrings,
  completed: byDate(keepStrings),
  completions: byDate(byId(keepCompletion)),
  skipped: byDate(keepStrings),
  spentOneShots: byDate(keepStrings),
  dismissedOneShots: byDate(byId(keepNum)),
  dismissedSwaps: byDate(byId(keepNum)),
  observedWaits: byDate(byId(keepNums)),
  customAnchors: byDate(keepAnchors),
  dayOverrides: byDate(keepDayOverride),
  importedChanges: keepImportedChanges,
}

function sanitise(persisted: unknown): Partial<Data> {
  const out: Record<string, unknown> = {}
  if (!isRecord(persisted)) return out
  for (const k of Object.keys(cleaners) as (keyof Data)[]) {
    const kept = cleaners[k](persisted[k])
    if (kept !== undefined) out[k] = kept
  }
  return out as Partial<Data>
}

export const useStore = create<AppState>()(persist((set, get) => ({
  ...initialState(),
  toggleFavourite: id => set(s => ({
    favourites: s.favourites.includes(id) ? s.favourites.filter(f => f !== id) : [...s.favourites, id],
  })),
  importShared: payload => set(s => ({
    // De-duplicated, because the planning set is a union and a repeat would be counted twice in
    // "14 favourites". The owner's own list is not touched here, in either direction.
    theirFavourites: [...new Set(payload.favourites)],
    ...applyImport(s, payload),
  })),
  forgetImport: () => set(s => {
    const { dayOverrides, customAnchors } = planForget(s)
    return { theirFavourites: [], dayOverrides, customAnchors, importedChanges: noImportedChanges() }
  }),
  markComplete: (date, id, info) => set(s => {
    const known = s.completions[date]?.[id] !== undefined
    return {
      completed: addTo(s.completed, date, id), skipped: removeFrom(s.skipped, date, id),
      ...(info && !known ? { completions: { ...s.completions, [date]: { ...s.completions[date], [id]: normalise(info) } } } : {}),
    }
  }),
  markSkipped: (date, id) => set(s => {
    const { [id]: _gone, ...rest } = s.completions[date] ?? {}
    return {
      skipped: addTo(s.skipped, date, id), completed: removeFrom(s.completed, date, id),
      completions: { ...s.completions, [date]: rest },
    }
  }),
  spendOneShot: (date, id) => set(s => ({ spentOneShots: addTo(s.spentOneShots, date, id) })),
  dismissOneShot: (date, id, atWait) => set(s => {
    if (!Number.isFinite(atWait)) return {}
    return { dismissedOneShots: { ...s.dismissedOneShots, [date]: { ...s.dismissedOneShots[date], [id]: atWait } } }
  }),
  isOneShotMuted: (date, id, currentWait) => {
    const at = get().dismissedOneShots[date]?.[id]
    return at !== undefined && currentWait < at + SWAP_THRESHOLD_MINUTES
  },
  dismissSwap: (date, id, atNet) => set(s => {
    if (!Number.isFinite(atNet)) return {}
    return { dismissedSwaps: { ...s.dismissedSwaps, [date]: { ...s.dismissedSwaps[date], [id]: atNet } } }
  }),
  isSwapMuted: (date, id, currentNet) => {
    const at = get().dismissedSwaps[date]?.[id]
    return at !== undefined && currentNet < at + SWAP_THRESHOLD_MINUTES
  },
  recordObservation: (date, waits) => set(s => {
    const today = { ...(s.observedWaits[date] ?? {}) }
    for (const w of waits) {
      if (!w.isOpen || typeof w.waitMinutes !== 'number' || !Number.isFinite(w.waitMinutes) || w.waitMinutes < 0) continue
      today[w.attractionId] = [...(today[w.attractionId] ?? []), w.waitMinutes]
    }
    return { observedWaits: { [date]: today } }
  }),
  addAnchor: (date, anchor) => set(s => ({
    customAnchors: { ...s.customAnchors, [date]: [...(s.customAnchors[date] ?? []).filter(a => a.id !== anchor.id), anchor] },
  })),
  removeAnchor: (date, id) => set(s => {
    const left = (s.customAnchors[date] ?? []).filter(a => a.id !== id)
    if (left.length === (s.customAnchors[date] ?? []).length) return {}
    return { customAnchors: left.length ? { ...s.customAnchors, [date]: left } : omit(s.customAnchors, date) }
  }),
  setDayParks: (date, parkIds) => set(s => ({
    dayOverrides: { ...s.dayOverrides, [date]: { ...s.dayOverrides[date], parkIds } } })),
  applyDayParks: changes => set(s => ({
    dayOverrides: {
      ...s.dayOverrides,
      ...Object.fromEntries(Object.entries(changes).map(([date, parkIds]) => [date, { ...s.dayOverrides[date], parkIds, decided: true }])),
    } })),
  moveWantToDay: (id, from, to) => set(s => {
    if (from === to) return {}
    return {
      favourites: s.favourites.includes(id) ? s.favourites : [...s.favourites, id],
      skipped: removeFrom(addTo(s.skipped, from, id), to, id),
    }
  }),
  resetDay: date => set(s => ({
    dayOverrides: omit(s.dayOverrides, date), customAnchors: omit(s.customAnchors, date) })),
}), {
  name: STORAGE_KEY,
  version: STORAGE_VERSION,
  storage: createJSONStorage(() => safeStorage),
  partialize: s => ({
    favourites: s.favourites, theirFavourites: s.theirFavourites, completed: s.completed, completions: s.completions,
    skipped: s.skipped, spentOneShots: s.spentOneShots,
    dismissedOneShots: s.dismissedOneShots, dismissedSwaps: s.dismissedSwaps, observedWaits: s.observedWaits,
    customAnchors: s.customAnchors, dayOverrides: s.dayOverrides, importedChanges: s.importedChanges,
  }),
  // Unknown versions are discarded, not guessed at (a stale blob was the Task 12 bug).
  migrate: (persisted, version) => (version === STORAGE_VERSION ? persisted as Data : initialState()),
  // Same version is still not trusted: keep each field only if it has the right shape.
  merge: (persisted, current) => ({ ...current, ...sanitise(persisted) }),
}))
