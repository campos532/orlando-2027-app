import { beforeEach, expect, test, vi } from 'vitest'
import { initialState, STORAGE_KEY, STORAGE_VERSION, useStore } from './store'
import type { Anchor, LiveWait } from '../domain/types'

const reset = () => { localStorage.clear(); useStore.setState(initialState(), false) }
beforeEach(() => { vi.restoreAllMocks(); reset() })

const anchor: Anchor = { id: 'a1', kind: 'custom', label: 'Dinner', start: '2027-06-14T19:00:00-04:00', parkId: 'usf' }
const live = (attractionId: string, waitMinutes: number | null, isOpen = true): LiveWait =>
  ({ attractionId, waitMinutes, isOpen, updatedAt: '2027-06-14T12:00:00Z' })

test('toggleFavourite adds then removes', () => {
  useStore.getState().toggleFavourite('gwazi')
  expect(useStore.getState().favourites).toEqual(['gwazi'])
  useStore.getState().toggleFavourite('gwazi')
  expect(useStore.getState().favourites).toEqual([])
})

test('markComplete is scoped to its date', () => {
  useStore.getState().markComplete('2027-06-14', 'gwazi')
  expect(useStore.getState().completed['2027-06-14']).toEqual(['gwazi'])
  expect(useStore.getState().completed['2027-06-15']).toBeUndefined()
})

test('markComplete is idempotent and replaces an earlier skip (and vice versa)', () => {
  const s = useStore.getState()
  s.markSkipped('d', 'x'); s.markComplete('d', 'x'); s.markComplete('d', 'x')
  expect(useStore.getState().completed.d).toEqual(['x'])
  expect(useStore.getState().skipped.d ?? []).toEqual([])
  useStore.getState().markSkipped('d', 'x')
  expect(useStore.getState().completed.d ?? []).toEqual([])
  expect(useStore.getState().skipped.d).toEqual(['x'])
})

test('spendOneShot is per date and idempotent', () => {
  useStore.getState().spendOneShot('d1', 'gwazi'); useStore.getState().spendOneShot('d1', 'gwazi')
  expect(useStore.getState().spentOneShots).toEqual({ d1: ['gwazi'] })
})

test('state survives a rehydrate from localStorage', async () => {
  const s = useStore.getState()
  s.toggleFavourite('gwazi'); s.markComplete('d', 'x'); s.addAnchor('d', anchor)
  s.setDayParks('d', ['ioa']); s.spendOneShot('d', 'gwazi'); s.dismissOneShot('d', 'gwazi', 40)
  s.recordObservation('d', [live('gwazi', 40)])
  const saved = localStorage.getItem(STORAGE_KEY)
  expect(saved).not.toBeNull()
  useStore.setState(initialState(), false) // simulates a fresh launch (this also overwrites storage)
  localStorage.setItem(STORAGE_KEY, saved!)
  expect(useStore.getState().favourites).toEqual([])
  await useStore.persist.rehydrate()
  const r = useStore.getState()
  expect(r.favourites).toEqual(['gwazi'])
  expect(r.completed).toEqual({ d: ['x'] })
  expect(r.customAnchors.d).toEqual([anchor])
  expect(r.dayOverrides.d).toEqual({ parkIds: ['ioa'] })
  expect(r.spentOneShots.d).toEqual(['gwazi'])
  expect(r.dismissedOneShots.d).toEqual({ gwazi: 40 })
  expect(r.observedWaits.d).toEqual({ gwazi: [40] })
})

test('an unknown persisted schema version is discarded rather than crashing', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 99, state: { favourites: ['evil'], completed: 'nope' } }))
  await useStore.persist.rehydrate()
  expect(useStore.getState().favourites).toEqual([])
  expect(useStore.getState().completed).toEqual({})
})

test('a current-version blob with a wrong shape is cleaned entry by entry', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, state: {
    favourites: 'gwazi', completed: { d: ['x'] }, skipped: { d: 'x' }, customAnchors: [], observedWaits: { d: { g: [1, 'a'] } }, dismissedOneShots: { d: { g: 'forty' } } } }))
  await useStore.persist.rehydrate()
  const s = useStore.getState()
  expect(s.favourites).toEqual([])
  expect(s.completed).toEqual({ d: ['x'] })
  expect(s.skipped).toEqual({})
  expect(s.customAnchors).toEqual({})
  // One bad reading costs that reading, not the ride's whole history.
  expect(s.observedWaits).toEqual({ d: { g: [1] } })
  expect(s.dismissedOneShots).toEqual({ d: {} })
})

test('corrupt JSON in storage leaves the initial state', async () => {
  localStorage.setItem(STORAGE_KEY, '{not json')
  await expect(useStore.persist.rehydrate()).resolves.not.toThrow()
  expect(useStore.getState().favourites).toEqual([])
})

test('actions and rehydrate do not throw when storage throws', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceeded') })
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
  expect(() => useStore.getState().toggleFavourite('gwazi')).not.toThrow()
  expect(useStore.getState().favourites).toEqual(['gwazi'])
  await expect(useStore.persist.rehydrate()).resolves.not.toThrow()
})

test('addAnchor then removeAnchor leaves the day unchanged', () => {
  const before = useStore.getState().customAnchors
  useStore.getState().addAnchor('d', anchor)
  expect(useStore.getState().customAnchors.d).toEqual([anchor])
  useStore.getState().removeAnchor('d', 'a1')
  expect(useStore.getState().customAnchors).toEqual(before)
})

test('addAnchor with an existing id replaces rather than duplicates', () => {
  useStore.getState().addAnchor('d', anchor)
  useStore.getState().addAnchor('d', { ...anchor, label: 'Late dinner' })
  expect(useStore.getState().customAnchors.d).toHaveLength(1)
  expect(useStore.getState().customAnchors.d[0].label).toBe('Late dinner')
})

test('resetDay clears overrides and custom anchors for that date only, keeping progress', () => {
  const s = useStore.getState()
  s.setDayParks('d', ['ioa']); s.addAnchor('d', anchor); s.markComplete('d', 'x')
  s.setDayParks('e', ['usf'])
  useStore.getState().resetDay('d')
  const r = useStore.getState()
  expect(r.dayOverrides).toEqual({ e: { parkIds: ['usf'] } })
  expect(r.customAnchors).toEqual({})
  expect(r.completed.d).toEqual(['x'])
})

test('recordObservation appends open, finite waits and ignores closed/null/negative/NaN', () => {
  const s = useStore.getState()
  s.recordObservation('d', [live('g', 20), live('h', null), live('i', 30, false), live('j', -5), live('k', NaN)])
  s.recordObservation('d', [live('g', 35)])
  expect(useStore.getState().observedWaits).toEqual({ d: { g: [20, 35] } })
})

test('recordObservation includes the current reading and drops other days', () => {
  useStore.getState().recordObservation('d1', [live('g', 20)])
  useStore.getState().recordObservation('d2', [live('g', 50)])
  expect(useStore.getState().observedWaits).toEqual({ d2: { g: [50] } })
})

test('a dismissal mutes until the wait is materially worse (dismiss at 40: muted at 45 and 54, not at 55)', () => {
  useStore.getState().dismissOneShot('d1', 'g', 40)
  const m = (w: number, d = 'd1', id = 'g') => useStore.getState().isOneShotMuted(d, id, w)
  expect(m(40)).toBe(true)
  expect(m(45)).toBe(true)
  expect(m(54)).toBe(true)
  expect(m(55)).toBe(false)
  expect(m(90)).toBe(false)
  expect(m(45, 'd2')).toBe(false)
  expect(m(45, 'd1', 'other')).toBe(false)
})

test('re-dismissing at a higher wait re-arms the threshold from the new wait', () => {
  useStore.getState().dismissOneShot('d', 'g', 40)
  useStore.getState().dismissOneShot('d', 'g', 90)
  expect(useStore.getState().isOneShotMuted('d', 'g', 100)).toBe(true)
  expect(useStore.getState().isOneShotMuted('d', 'g', 105)).toBe(false)
})

test('dismissOneShot ignores a non-finite wait rather than muting (Infinity would mute forever)', () => {
  useStore.getState().dismissOneShot('d', 'g', NaN)
  expect(useStore.getState().isOneShotMuted('d', 'g', 0)).toBe(false)
  useStore.getState().dismissOneShot('d', 'g', Infinity)
  expect(useStore.getState().isOneShotMuted('d', 'g', 1e9)).toBe(false)
})

test('a saved trip is loaded at module load with no manual rehydrate', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, state: { favourites: ['gwazi'], completed: { d: ['x'] } } }))
  vi.resetModules()
  const fresh = await import('./store')
  expect(fresh.useStore.getState().favourites).toEqual(['gwazi'])
  expect(fresh.useStore.getState().completed).toEqual({ d: ['x'] })
  // and the first write must not wipe what was saved
  fresh.useStore.getState().toggleFavourite('other')
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).state.favourites).toEqual(['gwazi', 'other'])
})

test('persists under the literal key orlando-2027 at version 1 (a rename would orphan the trip data)', () => {
  useStore.getState().toggleFavourite('gwazi')
  const blob = JSON.parse(localStorage.getItem('orlando-2027')!)
  expect(blob.version).toBe(1)
  expect(blob.state.favourites).toEqual(['gwazi'])
})

test('a swap dismissal mutes until the opportunity is materially better (decline at net 20: muted at 30 and 34, not at 35)', () => {
  useStore.getState().dismissSwap('d1', 'g', 20)
  const m = (n: number, d = 'd1', id = 'g') => useStore.getState().isSwapMuted(d, id, n)
  expect(m(20)).toBe(true)
  expect(m(30)).toBe(true)
  expect(m(34)).toBe(true)
  expect(m(35)).toBe(false)
  expect(m(30, 'd2')).toBe(false)
  expect(m(30, 'd1', 'other')).toBe(false)
})

test('a swap dismissal is independent of a one-shot dismissal for the same ride', () => {
  useStore.getState().dismissSwap('d', 'g', 20)
  expect(useStore.getState().isOneShotMuted('d', 'g', 0)).toBe(false)
  useStore.getState().dismissOneShot('d', 'h', 40)
  expect(useStore.getState().isSwapMuted('d', 'h', 0)).toBe(false)
})

test('dismissSwap ignores a non-finite net rather than muting forever', () => {
  useStore.getState().dismissSwap('d', 'g', NaN)
  useStore.getState().dismissSwap('d', 'g', Infinity)
  expect(useStore.getState().isSwapMuted('d', 'g', 1e9)).toBe(false)
})

test('swap dismissals persist, and a malformed saved shape is discarded', async () => {
  useStore.getState().dismissSwap('d', 'g', 20)
  const saved = localStorage.getItem(STORAGE_KEY)!
  expect(JSON.parse(saved).state.dismissedSwaps).toEqual({ d: { g: 20 } })
  useStore.setState(initialState(), false)
  localStorage.setItem(STORAGE_KEY, saved) // the reset above also persisted an empty trip
  await useStore.persist.rehydrate()
  expect(useStore.getState().dismissedSwaps).toEqual({ d: { g: 20 } })
  useStore.setState({ dismissedSwaps: {} })
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, state: { dismissedSwaps: { d: { g: 'x', h: 20 } } } }))
  await useStore.persist.rehydrate()
  expect(useStore.getState().dismissedSwaps).toEqual({ d: { h: 20 } })
})

test('markComplete keeps the first record: a second tap must not rewrite when it happened', () => {
  const s = useStore.getState()
  s.markComplete('d', 'x', { at: '2027-06-14T13:00:00Z', waited: 20 })
  s.markComplete('d', 'x', { at: '2027-06-14T15:00:00Z', waited: 5 })
  expect(useStore.getState().completions.d.x).toEqual({ at: '2027-06-14T13:00:00Z', waited: 20 })
})

test('markComplete without info records nothing; an undefined or NaN wait is stored as null and survives a reload', async () => {
  const s = useStore.getState()
  s.markComplete('d', 'a')
  expect(useStore.getState().completions.d?.a).toBeUndefined()
  s.markComplete('d', 'b', { at: '2027-06-14T13:00:00Z', waited: undefined as unknown as null })
  s.markComplete('d', 'c', { at: '2027-06-14T13:01:00Z', waited: NaN })
  s.markComplete('d', 'e', { at: '2027-06-14T13:02:00Z', waited: 12 })
  await useStore.persist.rehydrate()
  expect(useStore.getState().completions.d).toEqual({
    b: { at: '2027-06-14T13:00:00Z', waited: null }, c: { at: '2027-06-14T13:01:00Z', waited: null }, e: { at: '2027-06-14T13:02:00Z', waited: 12 },
  })
})

test('markSkipped clears the completion record of that ride only', () => {
  const s = useStore.getState()
  s.markComplete('d', 'x', { at: '2027-06-14T13:00:00Z', waited: 20 })
  s.markComplete('d', 'y', { at: '2027-06-14T13:10:00Z', waited: 5 })
  s.markSkipped('d', 'x')
  expect(useStore.getState().completions.d).toEqual({ y: { at: '2027-06-14T13:10:00Z', waited: 5 } })
  expect(useStore.getState().completed.d).toEqual(['y'])
})

test('completions are persisted, and a malformed saved shape is discarded', async () => {
  useStore.getState().markComplete('d', 'x', { at: '2027-06-14T13:00:00Z', waited: 20 })
  await useStore.persist.rehydrate()
  expect(useStore.getState().completions.d.x.waited).toBe(20)
  reset()
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, state: { completed: { d: ['x'] },
    completions: { d: { x: { at: 5, waited: 'long' }, y: { at: '2027-06-14T13:10:00Z', waited: 5 } } } } }))
  await useStore.persist.rehydrate()
  expect(useStore.getState().completions).toEqual({ d: { y: { at: '2027-06-14T13:10:00Z', waited: 5 } } })
  expect(useStore.getState().completed).toEqual({ d: ['x'] })
})

test('moveWantToDay drops the ride on the source day and makes sure the target wants it', () => {
  const s = useStore.getState()
  s.markSkipped('to', 'r1')
  s.moveWantToDay('r1', 'from', 'to')
  const r = useStore.getState()
  expect(r.skipped).toEqual({ from: ['r1'] })
  expect(r.favourites).toEqual(['r1'])
})

test('moveWantToDay keeps a ride favourited exactly once and ignores a move onto the same day', () => {
  const s = useStore.getState()
  s.toggleFavourite('r1')
  s.moveWantToDay('r1', 'from', 'to')
  expect(useStore.getState().favourites).toEqual(['r1'])
  useStore.getState().moveWantToDay('r1', 'to', 'to')
  expect(useStore.getState().skipped).toEqual({ from: ['r1'] })
})

test('applyDayParks sets parks and settles the days in one write', () => {
  useStore.getState().applyDayParks({ a: ['epcot'], b: ['animalkingdom'] })
  expect(useStore.getState().dayOverrides).toEqual({ a: { parkIds: ['epcot'], decided: true }, b: { parkIds: ['animalkingdom'], decided: true } })
})

test('a persisted dayOverrides entry with unknown parks is discarded rather than crashing the app later', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, state: { favourites: ['k'],
    dayOverrides: { d: { parkIds: ['nowhere'] }, e: { parkIds: ['epcot'] } } } }))
  await useStore.persist.rehydrate()
  // Only the bad day goes; the day beside it is untouched.
  expect(useStore.getState().dayOverrides).toEqual({ e: { parkIds: ['epcot'] } })
  expect(useStore.getState().favourites).toEqual(['k'])
})

test('one malformed anchor costs that anchor, not every dining booking on the trip', async () => {
  const lunch = { id: 'dining:1', kind: 'dining', label: 'Mythos', start: '2027-06-10T17:00:00Z', parkId: 'ioa' }
  const dinner = { id: 'dining:2', kind: 'dining', label: 'Toothsome', start: '2027-06-11T23:00:00Z', parkId: 'usf' }
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, state: {
    customAnchors: { '2027-06-10': [lunch, { id: 7 }], '2027-06-11': [dinner] } } }))
  await useStore.persist.rehydrate()
  expect(useStore.getState().customAnchors).toEqual({ '2027-06-10': [lunch], '2027-06-11': [dinner] })
})

test('one non-string in favourites costs that entry, not the list they spent weeks building', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, state: {
    favourites: ['gwazi', 42, 'hulk', null, 'mako'] } }))
  await useStore.persist.rehydrate()
  expect(useStore.getState().favourites).toEqual(['gwazi', 'hulk', 'mako'])
})

test('a bad day in a date-keyed field never costs the days beside it', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, state: {
    completed: { a: ['x'], b: 'nope', c: ['y', 3, 'z'] },
    skipped: { a: ['s'], b: { not: 'a list' } },
    spentOneShots: { a: ['one'], b: 5 },
    observedWaits: { a: { g: [1, 2] }, b: { g: 'nope' } } } }))
  await useStore.persist.rehydrate()
  const s = useStore.getState()
  expect(s.completed).toEqual({ a: ['x'], c: ['y', 'z'] })
  expect(s.skipped).toEqual({ a: ['s'] })
  expect(s.spentOneShots).toEqual({ a: ['one'] })
  expect(s.observedWaits).toEqual({ a: { g: [1, 2] }, b: {} })
})

test('a well-formed dayOverrides survives a reload', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, state: { dayOverrides: { d: { parkIds: ['epcot'], decided: true } } } }))
  await useStore.persist.rehydrate()
  expect(useStore.getState().dayOverrides).toEqual({ d: { parkIds: ['epcot'], decided: true } })
})

// --- the imported set -------------------------------------------------------------------------

const theirs = (o: Partial<Parameters<ReturnType<typeof useStore.getState>['importShared']>[0]> = {}) =>
  ({ favourites: [], dayOverrides: {}, customAnchors: {}, ...o })

test('importShared fills theirFavourites and leaves the owner\'s own list alone', () => {
  useStore.getState().toggleFavourite('mine')
  useStore.getState().importShared(theirs({ favourites: ['hers', 'mine'] }))
  expect(useStore.getState().favourites).toEqual(['mine'])
  expect(useStore.getState().theirFavourites).toEqual(['hers', 'mine'])
})

test('a second import replaces the first rather than accumulating', () => {
  useStore.getState().importShared(theirs({ favourites: ['a', 'b', 'c'] }))
  useStore.getState().importShared(theirs({ favourites: ['b'] }))
  expect(useStore.getState().theirFavourites).toEqual(['b'])
})

test('a repeated id in one code is counted once', () => {
  useStore.getState().importShared(theirs({ favourites: ['a', 'a', 'b'] }))
  expect(useStore.getState().theirFavourites).toEqual(['a', 'b'])
})

test('starring and un-starring never touch the imported set', () => {
  useStore.getState().importShared(theirs({ favourites: ['hers'] }))
  useStore.getState().toggleFavourite('hers')
  expect(useStore.getState().favourites).toEqual(['hers'])
  expect(useStore.getState().theirFavourites).toEqual(['hers'])
  useStore.getState().toggleFavourite('hers')
  expect(useStore.getState().favourites).toEqual([])
  expect(useStore.getState().theirFavourites).toEqual(['hers'])
})

test('forgetImport empties the imported set and leaves the owner\'s own stars alone', () => {
  useStore.getState().toggleFavourite('mine')
  useStore.getState().importShared(theirs({ favourites: ['hers'] }))
  useStore.getState().forgetImport()
  expect(useStore.getState().theirFavourites).toEqual([])
  expect(useStore.getState().favourites).toEqual(['mine'])
})

test('an imported day override is laid over the owner\'s own, date by date', () => {
  useStore.getState().setDayParks('2027-06-18', ['usf'])
  useStore.getState().setDayParks('2027-06-20', ['ioa'])
  useStore.getState().importShared(theirs({ dayOverrides: {
    '2027-06-18': { parkIds: ['epcot'], decided: true }, '2027-06-19': { parkIds: ['animalkingdom'] } } }))
  expect(useStore.getState().dayOverrides).toEqual({
    '2027-06-18': { parkIds: ['epcot'], decided: true },
    '2027-06-19': { parkIds: ['animalkingdom'] },
    '2027-06-20': { parkIds: ['ioa'] },
  })
})

test('an imported override that says only `decided` keeps the parks already chosen here', () => {
  useStore.getState().setDayParks('2027-06-18', ['usf'])
  useStore.getState().importShared(theirs({ dayOverrides: { '2027-06-18': { decided: true } } }))
  expect(useStore.getState().dayOverrides['2027-06-18']).toEqual({ parkIds: ['usf'], decided: true })
})

test('imported bookings join the owner\'s own, and the same code twice adds nothing', () => {
  const ours: Anchor = { id: 'dining:ours', kind: 'dining', label: 'Mythos', start: '2027-06-18T17:00:00Z', parkId: 'ioa' }
  const hers: Anchor = { id: 'dining:hers', kind: 'dining', label: 'Toothsome', start: '2027-06-18T23:00:00Z', parkId: 'usf' }
  useStore.getState().addAnchor('2027-06-18', ours)
  useStore.getState().importShared(theirs({ customAnchors: { '2027-06-18': [hers] } }))
  useStore.getState().importShared(theirs({ customAnchors: { '2027-06-18': [hers] } }))
  expect(useStore.getState().customAnchors['2027-06-18']).toEqual([ours, hers])
})

test('an imported booking with an id we already hold replaces that one, not the whole day', () => {
  const ours: Anchor = { id: 'dining:x', kind: 'dining', label: 'Mythos', start: '2027-06-18T17:00:00Z', parkId: 'ioa' }
  const keep: Anchor = { id: 'dining:y', kind: 'dining', label: 'Leaky Cauldron', start: '2027-06-18T19:00:00Z', parkId: 'usf' }
  useStore.getState().addAnchor('2027-06-18', ours)
  useStore.getState().addAnchor('2027-06-18', keep)
  useStore.getState().importShared(theirs({ customAnchors: { '2027-06-18': [{ ...ours, label: 'Mythos, moved' }] } }))
  expect(useStore.getState().customAnchors['2027-06-18']).toEqual([keep, { ...ours, label: 'Mythos, moved' }])
})

test('theirFavourites survives a rehydrate, and one bad entry costs only that entry', async () => {
  useStore.getState().importShared(theirs({ favourites: ['hers'] }))
  const saved = localStorage.getItem(STORAGE_KEY)
  useStore.setState(initialState(), false)
  localStorage.setItem(STORAGE_KEY, saved!)
  await useStore.persist.rehydrate()
  expect(useStore.getState().theirFavourites).toEqual(['hers'])

  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, state: {
    theirFavourites: ['hers', 9, 'also-hers'] } }))
  await useStore.persist.rehydrate()
  expect(useStore.getState().theirFavourites).toEqual(['hers', 'also-hers'])
})

test('a saved blob from before the feature loads with an empty imported set', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, state: {
    favourites: ['gwazi'], completed: { d: ['x'] } } }))
  await useStore.persist.rehydrate()
  expect(useStore.getState().favourites).toEqual(['gwazi'])
  expect(useStore.getState().theirFavourites).toEqual([])
})

// --- forgetting takes back what the import did, and only that ----------------------------------------

const D18 = '2027-06-18', D19 = '2027-06-19', D20 = '2027-06-20'
const dining = (id: string, label = id): Anchor => ({ id, kind: 'dining', label, start: '2027-06-18T17:00:00Z', parkId: 'ioa' })
const st = () => useStore.getState()

test('forgetting removes an imported day change and an imported booking that are still as imported', () => {
  st().importShared(theirs({ favourites: ['h'], dayOverrides: { [D18]: { parkIds: ['epcot'], decided: true } }, customAnchors: { [D19]: [dining('hers')] } }))
  expect(st().dayOverrides[D18]).toBeDefined()
  st().forgetImport()
  expect(st().theirFavourites).toEqual([])
  expect(st().dayOverrides).toEqual({})
  expect(st().customAnchors).toEqual({})
  expect(st().importedChanges).toEqual({ dayOverrides: {}, customAnchors: {} })
})

test('forgetting never touches a day change the owner made themselves', () => {
  st().setDayParks(D20, ['ioa'])
  st().importShared(theirs({ dayOverrides: { [D18]: { parkIds: ['epcot'] } } }))
  st().forgetImport()
  expect(st().dayOverrides).toEqual({ [D20]: { parkIds: ['ioa'] } })
})

test('an imported day change the owner has edited since is kept', () => {
  st().importShared(theirs({ dayOverrides: { [D18]: { parkIds: ['epcot'], decided: true }, [D19]: { parkIds: ['usf'] } } }))
  st().setDayParks(D18, ['busch'])
  st().forgetImport()
  expect(st().dayOverrides).toEqual({ [D18]: { parkIds: ['busch'], decided: true } })
})

test('an edit that happens to restore the imported value counts as still as imported', () => {
  st().importShared(theirs({ dayOverrides: { [D18]: { parkIds: ['epcot'] } } }))
  st().setDayParks(D18, ['busch']); st().setDayParks(D18, ['epcot'])
  st().forgetImport()
  expect(st().dayOverrides).toEqual({})
})

test('forgetting puts back the owner\'s own override that the import had overlaid', () => {
  st().setDayParks(D18, ['usf'])
  st().importShared(theirs({ dayOverrides: { [D18]: { parkIds: ['epcot'], decided: true } } }))
  st().forgetImport()
  expect(st().dayOverrides).toEqual({ [D18]: { parkIds: ['usf'] } })
})

test('an imported booking the owner has edited since is kept; one they removed stays removed', () => {
  const edited = dining('edited'), gone = dining('gone'), untouched = dining('untouched')
  st().importShared(theirs({ customAnchors: { [D18]: [edited, gone, untouched] } }))
  st().addAnchor(D18, { ...edited, label: 'moved to 7pm' })
  st().removeAnchor(D18, 'gone')
  st().forgetImport()
  expect(st().customAnchors).toEqual({ [D18]: [{ ...edited, label: 'moved to 7pm' }] })
})

test('forgetting restores the owner\'s own booking that an imported one had replaced', () => {
  const mine = dining('x', 'Mythos')
  st().addAnchor(D18, mine)
  st().importShared(theirs({ customAnchors: { [D18]: [{ ...mine, label: 'Mythos, moved' }] } }))
  st().forgetImport()
  expect(st().customAnchors[D18]).toEqual([mine])
})

test('an import that changed nothing records nothing, so forgetting has nothing of it to remove', () => {
  st().setDayParks(D18, ['epcot'])
  st().addAnchor(D19, dining('same'))
  st().importShared(theirs({ dayOverrides: { [D18]: { parkIds: ['epcot'] } }, customAnchors: { [D19]: [dining('same')] } }))
  expect(st().importedChanges).toEqual({ dayOverrides: {}, customAnchors: {} })
  st().forgetImport()
  expect(st().dayOverrides[D18]).toEqual({ parkIds: ['epcot'] })
  expect(st().customAnchors[D19]).toEqual([dining('same')])
})

test('importing again replaces the record rather than adding to it, and forgetting still takes it all out', () => {
  st().importShared(theirs({ dayOverrides: { [D18]: { parkIds: ['epcot'] } }, customAnchors: { [D19]: [dining('a')] } }))
  st().importShared(theirs({ dayOverrides: { [D18]: { parkIds: ['epcot'] } }, customAnchors: { [D19]: [dining('a')] } }))
  expect(Object.keys(st().importedChanges.dayOverrides)).toEqual([D18])
  expect(Object.keys(st().importedChanges.customAnchors[D19])).toEqual(['a'])
  st().forgetImport()
  expect(st().dayOverrides).toEqual({})
  expect(st().customAnchors).toEqual({})
})

test('a second, different import replaces the record: the first one\'s other dates are now the owner\'s', () => {
  st().importShared(theirs({ dayOverrides: { [D18]: { parkIds: ['epcot'] } } }))
  st().importShared(theirs({ dayOverrides: { [D19]: { parkIds: ['usf'] } } }))
  expect(Object.keys(st().importedChanges.dayOverrides)).toEqual([D19])
  st().forgetImport()
  expect(st().dayOverrides).toEqual({ [D18]: { parkIds: ['epcot'] } })
})

test('the import record survives a reload', async () => {
  st().importShared(theirs({ dayOverrides: { [D18]: { parkIds: ['epcot'] } }, customAnchors: { [D19]: [dining('a')] } }))
  const saved = localStorage.getItem(STORAGE_KEY)
  useStore.setState(initialState(), false)
  localStorage.setItem(STORAGE_KEY, saved!)
  await useStore.persist.rehydrate()
  st().forgetImport()
  expect(st().dayOverrides).toEqual({})
  expect(st().customAnchors).toEqual({})
})

test('one malformed entry in the import record costs only that entry', async () => {
  const good = { applied: { parkIds: ['epcot'] }, before: null }
  const goodA = { applied: dining('a'), before: null }
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, state: {
    dayOverrides: { [D18]: { parkIds: ['epcot'] }, [D19]: { parkIds: ['usf'] }, [D20]: { parkIds: ['ioa'] } },
    customAnchors: { [D18]: [dining('a'), dining('b')] },
    importedChanges: {
      dayOverrides: { [D18]: good, [D19]: { applied: { parkIds: ['nowhere'] }, before: null }, [D20]: 'junk' },
      customAnchors: { [D18]: { a: goodA, b: { applied: { id: 5 }, before: null }, c: { applied: dining('c'), before: 7 } } },
    } } }))
  await useStore.persist.rehydrate()
  expect(st().importedChanges).toEqual({ dayOverrides: { [D18]: good }, customAnchors: { [D18]: { a: goodA } } })
  // The entries that could not be trusted were dropped from the record, not from the trip.
  expect(Object.keys(st().dayOverrides).sort()).toEqual([D18, D19, D20])
})

test('a whole malformed import record falls back to empty, and the rest of the trip still loads', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, state: { favourites: ['gwazi'], importedChanges: 'junk' } }))
  await useStore.persist.rehydrate()
  expect(st().favourites).toEqual(['gwazi'])
  expect(st().importedChanges).toEqual({ dayOverrides: {}, customAnchors: {} })
})

test('a saved blob from before this field loads with an empty record, and the version has not moved', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, state: { favourites: ['gwazi'], theirFavourites: ['h'] } }))
  await useStore.persist.rehydrate()
  expect(st().theirFavourites).toEqual(['h'])
  expect(st().importedChanges).toEqual({ dayOverrides: {}, customAnchors: {} })
  expect(STORAGE_VERSION).toBe(1)
})
