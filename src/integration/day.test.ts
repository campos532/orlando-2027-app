// Two whole days, driven through the same path the UI uses: the persisted store for what the travellers
// did, `buildFace` / `buildTimeline` for what the app says back. Nothing here calls the planner, the
// swap rule or the one-shot rule directly: only what the UI itself uses.
//
// Every fact a scenario leans on is written next to it, so a failure says which behaviour moved.
import { beforeEach, describe, expect, test } from 'vitest'
import type { LiveData } from '../api/themeparks'
import { SWAP_THRESHOLD_MINUTES } from '../domain/swaps'
import { toMs } from '../domain/time'
import type { Attraction, LatLon, LiveWait, ParkHours, ParkId, WaitAverages } from '../domain/types'
import { initialState, useStore } from '../state/store'
import { buildFace, completedBefore, type Decision, type FaceInput } from '../ui/buildFace'
import { buildTimeline, type Timeline } from '../ui/buildTimeline'

const MIN = 60_000
const at = (iso: string, plusMin = 0) => new Date(toMs(iso) + plusMin * MIN).toISOString()
const store = () => useStore.getState()

/** A ride whose history says it waits `n` minutes at every hour of the day. */
const flat = (n: number): WaitAverages[string] => ({ hours: Array<number>(24).fill(n), samples: 20 })
const ride = (id: string, name: string, parkId: ParkId, origin: LatLon, dlat: number): Attraction =>
  ({ id, name, parkId, kind: 'ATTRACTION', lat: origin.lat + dlat * 0.001, lon: origin.lon })
const wait = (attractionId: string, waitMinutes: number, nowIso: string): LiveWait =>
  ({ attractionId, waitMinutes, isOpen: true, updatedAt: nowIso })
const feed = (waits: LiveWait[], nowIso: string): LiveData => ({ waits, showtimes: [], fetchedAt: nowIso, stale: false })

/**
 * The app's own input to the card and timeline, assembled from store state exactly as NextCard does.
 * `observed` comes from the store, so it is whatever recordObservation really accumulated.
 */
function inputFor(date: string, parkIds: ParkId[], catalogue: Attraction[], averages: WaitAverages, nowIso: string,
  here: LatLon | null, lives: Partial<Record<ParkId, LiveData>>, hours: Record<string, ParkHours | null>): FaceInput & { completions: ReturnType<typeof completionsOf> } {
  const s = store()
  return {
    date, nowIso, parkIds, catalogue, here, previousPark: null, lives, averages, hours,
    favourites: s.favourites, completed: s.completed[date] ?? [], skipped: s.skipped[date] ?? [],
    completedEarlier: completedBefore(s.completed, date),
    spent: s.spentOneShots[date] ?? [], observed: s.observedWaits[date] ?? {}, anchors: s.customAnchors[date] ?? [],
    isOneShotMuted: (id, w) => s.isOneShotMuted(date, id, w),
    isSwapMuted: (id, net) => s.isSwapMuted(date, id, net),
    completions: completionsOf(date),
  }
}
const completionsOf = (date: string) => store().completions[date] ?? {}

beforeEach(() => {
  try { localStorage.clear() } catch { /* ignore */ }
  useStore.setState(initialState())
})

// ---------------------------------------------------------------------------------------------
// 7 June 2027, Epic Universe: rope drop on Early Park Admission
// ---------------------------------------------------------------------------------------------
describe('7 June, Epic Universe', () => {
  const DATE = '2027-06-07'
  const PARKS: ParkId[] = ['epic']
  const HERE0: LatLon = { lat: 28.355, lon: -81.444 }
  // Seven wants, longest usual queue first, which is the order the planner rides them in.
  const R = {
    racers: ride('racers', 'Stardust Racers', 'epic', HERE0, 0),
    ministry: ride('ministry', 'Battle at the Ministry', 'epic', HERE0, 1),
    minecart: ride('minecart', 'Mine-Cart Madness', 'epic', HERE0, 2),
    gliders: ride('gliders', "Hiccup's Wing Gliders", 'epic', HERE0, 6),
    werewolf: ride('werewolf', 'Curse of the Werewolf', 'epic', HERE0, 8),
    carousel: ride('carousel', 'Constellation Carousel', 'epic', HERE0, 2.4), // beside the third ride
    dark: ride('dark', 'Monsters Unchained', 'epic', HERE0, 10),
  }
  const USUAL: Record<string, number> = { racers: 60, ministry: 50, minecart: 40, gliders: 38, werewolf: 35, carousel: 36, dark: 25 }
  const CATALOGUE = Object.values(R)
  const AVERAGES: WaitAverages = Object.fromEntries(Object.entries(USUAL).map(([id, n]) => [id, flat(n)]))
  const CLOSE_SHORT = 40
  const wantAll = () => Object.keys(R).forEach(id => store().toggleFavourite(id))

  // Early Park Admission 07:00, general entry 09:00 (EDT = UTC-4). fetchSchedule gives null for every date
  // of this trip, so the hours are supplied here: the live API would not have them.
  const hoursWith = (closing: string, early = true): Record<string, ParkHours | null> => ({
    epic: { date: DATE, opening: '2027-06-07T13:00:00Z', closing, ...(early ? { earlyEntryOpening: '2027-06-07T11:00:00Z' } : {}) },
  })
  const EARLY = at('2027-06-07T11:00:00Z')
  /** Every ride at its usual wait: nothing is a bargain, nothing is a disaster. */
  const usualLive = (nowIso: string, over: Record<string, number> = {}) =>
    ({ epic: feed(Object.keys(R).map(id => wait(id, over[id] ?? USUAL[id], nowIso)), nowIso) })
  const timelineAt = (nowIso: string, here: LatLon | null, hours: Record<string, ParkHours | null>, over: Record<string, number> = {}): Timeline =>
    buildTimeline(inputFor(DATE, PARKS, CATALOGUE, AVERAGES, nowIso, here, usualLive(nowIso, over), hours))
  /** One completed fetch: one recordObservation, as useDayData does. */
  const poll = (nowIso: string, over: Record<string, number> = {}) => store().recordObservation(DATE, usualLive(nowIso, over).epic.waits)

  const flowStarts = (t: Timeline) => t.entries.flatMap(e => (e.kind === 'flow' ? [{ key: e.key, time: e.time }] : []))
  const planFlow = (t: Timeline) => t.dec.plan.items.flatMap(i => (i.type === 'flow' ? [i.flow] : []))

  test('rope drop, three rides with the third 25 minutes long, a bargain swap, and the day that is left', () => {
    wantAll()

    // The day closes 30 minutes before an undisturbed all-seven day would end: an over-full day, which is the
    // normal state of a rope-drop day. (A generous closing time first, only to read when that day would end.)
    const open = timelineAt(EARLY, null, hoursWith('2027-06-08T01:00:00Z'))
    const morning = planFlow(open)
    const lastEnd = Math.max(...morning.map(f => toMs(f.plannedStart) + (f.walkMinutes + f.expectedWaitMinutes + f.durationMinutes) * MIN))
    const hours = hoursWith(new Date(lastEnd - CLOSE_SHORT * MIN).toISOString())

    // --- Rope drop: the plan starts on Early Park Admission, not at the 09:00 gate.
    poll(EARLY)
    const t0 = timelineAt(EARLY, null, hours)
    expect(t0.dec.face).toMatchObject({ kind: 'ride', attractionId: 'racers', swap: null })
    expect(planFlow(t0)[0].plannedStart).toBe(EARLY)
    expect(planFlow(t0).map(f => f.attractionId)).toEqual(['racers', 'ministry', 'minecart', 'gliders', 'carousel', 'werewolf', 'dark'].slice(0, planFlow(t0).length))
    // This is an over-full day, as a rope-drop day with seven wants is: one ride never fitted.
    expect(t0.spilled.map(f => f.id)).toEqual(['dark'])
    expect(t0.drift).toBe(0)
    // Without Early Park Admission the very same day opens two hours later, so the assertion above has teeth.
    expect(planFlow(timelineAt(EARLY, null, hoursWith(hours.epic!.closing, false)))[0].plannedStart).toBe(at('2027-06-07T13:00:00Z'))

    // --- This morning's schedule, read once from the untouched day. Slot n is when the (n+1)th ride was due to start.
    const slot = morning.map(f => f.plannedStart)

    // --- A tick means "I have just JOINED this queue", not "I have finished it". The card's button says
    // "In the queue", the store records the posted wait at that moment, and the swap card's "Do it now"
    // ticks before riding. Every tick below is therefore at the slot's own start, not at its end.
    const done = (id: string, nowIso: string, waited: number) => store().markComplete(DATE, id, { at: nowIso, waited })
    done('racers', slot[0], USUAL.racers)
    poll(slot[0])
    expect(timelineAt(slot[0], R.racers, hours).drift).toBe(0)
    // Still in that queue, still exactly on plan: the figure must HOLD at zero. Reading it against the
    // next slot the moment they tapped would say "65 min ahead" here and swing back to "on time" when
    // the queue ended, sawtoothing by a whole ride for no real-world reason.
    expect(timelineAt(at(slot[0], 30), R.racers, hours).drift).toBe(0)
    expect(timelineAt(at(slot[1], -1), R.racers, hours).drift).toBe(0)

    done('ministry', slot[1], USUAL.ministry)
    poll(slot[1])
    // And no jump across the hand-over either: joining ride 2 on time is still "on time".
    expect(timelineAt(slot[1], R.ministry, hours).drift).toBe(0)

    // --- Ride 3 is joined on time but runs 25 minutes long. The overrun is not hidden: once the item
    // has taken longer than the morning plan gave it, the party is no longer mid-item and the clock runs.
    done('minecart', slot[2], USUAL.minecart)
    poll(slot[2])
    expect(timelineAt(slot[2], R.minecart, hours).drift).toBe(0)
    const late = at(slot[3], 25)
    poll(late)
    const t3 = timelineAt(late, R.minecart, hours)
    expect(t3.dec.doneCount).toBe(3)
    expect(t3.drift).toBe(25)
    expect(t3.spilled.map(f => f.id).sort()).toEqual(['dark', 'werewolf'])
    // The lost 25 minutes cost a second ride its place. Nothing is a bargain yet, so nothing interrupts the plan: the next ride is simply the next ride.
    expect(t3.dec.face).toMatchObject({ kind: 'ride', swap: null })
    expect(planFlow(t3).some(f => f.attractionId === 'carousel')).toBe(true)

    // --- A shorter queue is not a bargain: 10 minutes off is under the 15-minute bar, so the card stays quiet.
    const slightly = at(late, 0.5)
    expect(timelineAt(slightly, R.minecart, hours, { carousel: USUAL.carousel - 10 }).dec.face).toMatchObject({ kind: 'ride', swap: null })

    // --- A 2-minute queue appears on the carousel, 36 minutes usual, standing beside it.
    const later = at(late, 1)
    poll(later, { carousel: 2 })
    const t4 = timelineAt(later, R.minecart, hours, { carousel: 2 })
    const face = t4.dec.face
    expect(face?.kind).toBe('ride')
    if (face?.kind !== 'ride') throw new Error('unreachable')
    expect(face.attractionId).toBe('carousel')
    expect(face.swap).not.toBeNull()
    expect(face.swap!.saves).toBeGreaterThanOrEqual(SWAP_THRESHOLD_MINUTES)
    expect(face.swap!.usual).toBe(USUAL.carousel)
    // It is pulled forward from a later slot, not the one that was next.
    expect(toMs(face.swap!.plannedAt)).toBeGreaterThan(toMs(planFlow(t3)[0].plannedStart))
    expect(t4.drift).toBe(25 + 1)

    // --- "Do it now": the card's accept is markComplete, and it fires BEFORE riding. They queue 2
    // minutes, ride, walk on: 9 minutes.
    done('carousel', later, 2)
    const after = at(later, 9)
    poll(after)
    const t5 = timelineAt(after, R.carousel, hours)

    // Four done, and the carousel left the plan, so nothing is ridden twice.
    expect(t5.dec.doneCount).toBe(4)
    expect(t5.entries.filter(e => e.kind === 'done').map(e => e.key)).toEqual(['d:racers', 'd:ministry', 'd:minecart', 'd:carousel'])
    const left = flowStarts(t5).map(f => f.key)
    expect(left).not.toContain('carousel')
    // The rest of the day re-flowed from now: every remaining start is at or after now, in order.
    const starts = planFlow(t5).map(f => toMs(f.plannedStart))
    expect(starts[0]).toBeGreaterThanOrEqual(toMs(after))
    expect([...starts].sort((a, b) => a - b)).toEqual(starts)
    // Nine minutes into the carousel, the morning plan still has them inside their fourth item, so the
    // figure holds exactly where it was: no jump for standing still.
    expect(t5.drift).toBe(t4.drift)
    // Exactly one wanted ride no longer fits, and it is a ride that was never ticked off.
    expect(t5.spilled.map(f => f.id)).toEqual(['dark'])
    expect(left).toEqual(['gliders', 'werewolf'])
    expect(['d:racers', 'd:ministry', 'd:minecart', 'd:carousel']).not.toContain(`d:${t5.spilled[0].id}`)
    expect(left).not.toContain(t5.spilled[0].id)
    expect(left.length + t5.spilled.length).toBe(3) // gliders, werewolf, dark: all still accounted for

    // --- Joining the next queue is where the swap's saving lands. Drift is counted, not slotted: the
    // fifth thing started was due at slot[4], and the order the rides were done in is irrelevant.
    done(left[0], after, 5)
    const t6 = timelineAt(after, R.carousel, hours)
    expect(t6.drift).toBe(Math.round((toMs(after) - toMs(slot[4])) / MIN))
    // The carousel took 9 minutes where this morning's plan gave its slot a half hour or more.
    expect(t6.drift).toBeLessThan(t4.drift!)
  })
})

// ---------------------------------------------------------------------------------------------
// 14 June 2027, Busch Gardens: the single Iron Gwazi skip
// ---------------------------------------------------------------------------------------------
describe('14 June, Busch Gardens', () => {
  const DATE = '2027-06-14'
  const PARKS: ParkId[] = ['busch']
  const HERE: LatLon = { lat: 28.0372, lon: -82.4194 }
  const GWAZI = ride('gwazi', 'Iron Gwazi', 'busch', HERE, 0)
  const SHEIKRA = ride('sheikra', 'SheiKra', 'busch', HERE, 1)
  const CATALOGUE = [GWAZI, SHEIKRA]
  const AVERAGES: WaitAverages = { gwazi: flat(45), sheikra: flat(30) }
  const ASSUMED = 10 // Quick Queue Unlimited: what a skip turns the queue into
  const base = '2027-06-14T14:00:00Z' // 10:00 in Tampa
  const tick = (i: number) => at(base, i * 10)

  /** One completed fetch at poll `i`: record it, then ask the card what to say, as NextCard does. */
  const poll = (i: number, gwazi: number): Decision => {
    const nowIso = tick(i)
    const waits = [wait('gwazi', gwazi, nowIso), wait('sheikra', 20, nowIso)]
    store().recordObservation(DATE, waits)
    return buildFace(inputFor(DATE, PARKS, CATALOGUE, AVERAGES, nowIso, HERE, { busch: feed(waits, nowIso) }, {}))
  }
  const prompted = (d: Decision) => d.face?.kind === 'oneshot'

  test('the skip is proposed only at the day\'s peak, never earlier, never on a lower reading', () => {
    store().toggleFavourite('gwazi')
    store().toggleFavourite('sheikra')

    // Observed-today includes the current reading, so the third poll is the earliest that can ask.
    expect(prompted(poll(0, 50))).toBe(false) // 1 reading: "worst so far" means nothing
    expect(prompted(poll(1, 40))).toBe(false) // 2 readings
    expect(prompted(poll(2, 35))).toBe(false) // 3 readings, but 35 is below the 50 seen at poll 1
    expect(prompted(poll(3, 49))).toBe(false) // 49 - 10 = 39 is a saving, but it is not the peak
    const peak = poll(4, 50)
    expect(peak.face).toEqual({ kind: 'oneshot', attractionId: 'gwazi', currentWait: 50 }) // equal to the peak counts
    expect(prompted(poll(5, 46))).toBe(false) // queue falling off the peak: the moment has passed
    expect(prompted(poll(6, 60))).toBe(true) // a new peak is a new moment
  })

  test('the third poll of the day is the earliest prompt', () => {
    store().toggleFavourite('gwazi')
    expect(prompted(poll(0, 30))).toBe(false)
    expect(prompted(poll(1, 35))).toBe(false)
    expect(prompted(poll(2, 40))).toBe(true)
  })

  test('a flat or trivial queue never burns the skip, however many polls it sits at its peak', () => {
    store().toggleFavourite('gwazi')
    // The skip turns the queue into 10 minutes, and it must save SWAP_THRESHOLD_MINUTES (15): a 24-minute queue saves 14.
    expect(SWAP_THRESHOLD_MINUTES + ASSUMED).toBe(25)
    for (let i = 0; i < 6; i++) expect(prompted(poll(i, 24))).toBe(false)
    // One minute more and the saving is 15: asked.
    expect(prompted(poll(6, 25))).toBe(true)
  })

  test('"Not now" holds until the queue is 15 minutes worse; spending it ends the prompts for the day', () => {
    store().toggleFavourite('gwazi')
    poll(0, 30); poll(1, 35)
    expect(poll(2, 40).face).toMatchObject({ kind: 'oneshot', currentWait: 40 })
    store().dismissOneShot(DATE, 'gwazi', 40)
    expect(prompted(poll(3, 45))).toBe(false) // a new peak, but only 5 worse than when they declined
    expect(prompted(poll(4, 54))).toBe(false) // 14 worse
    expect(prompted(poll(5, 55))).toBe(true) // 15 worse: worth asking again
    store().spendOneShot(DATE, 'gwazi')
    // The skip is spent and they are about to board: the day is planned against the assumed wait, not the
    // 90-minute standby. (Completed rides are never planned, so a spent ride in the plan is not yet ridden.)
    const nowIso = tick(6)
    const waits = [wait('gwazi', 90, nowIso), wait('sheikra', 20, nowIso)]
    store().recordObservation(DATE, waits)
    const spentDay = buildFace(inputFor(DATE, PARKS, CATALOGUE, AVERAGES, nowIso, HERE, { busch: feed(waits, nowIso) }, {}))
    const gwazi = spentDay.plan.items.flatMap(i => (i.type === 'flow' ? [i.flow] : [])).find(f => f.attractionId === 'gwazi')
    expect(gwazi?.expectedWaitMinutes).toBe(ASSUMED)
    expect(prompted(spentDay)).toBe(false)
    expect(prompted(poll(7, 120))).toBe(false)
  })

  test('a pass-covered ride is never offered as a swap, and the skip outranks everything on the card', () => {
    store().toggleFavourite('gwazi')
    store().toggleFavourite('sheikra')
    const withSheikra = (i: number, gwazi: number, sheikra: number) => {
      const nowIso = tick(i)
      const waits = [wait('gwazi', gwazi, nowIso), wait('sheikra', sheikra, nowIso)]
      store().recordObservation(DATE, waits)
      return buildFace(inputFor(DATE, PARKS, CATALOGUE, AVERAGES, nowIso, HERE, { busch: feed(waits, nowIso) }, {}))
    }
    // SheiKra at 2 minutes against a usual 30 would be a big swap anywhere else; the pass already covers it.
    withSheikra(0, 12, 2); withSheikra(1, 12, 2)
    const quiet = withSheikra(2, 12, 2)
    expect(quiet.face?.kind === 'ride' && quiet.face.swap).toBeNull()
    // Same bargain, but the Gwazi queue is now the day's peak: the skip takes the card.
    expect(withSheikra(3, 50, 2).face).toMatchObject({ kind: 'oneshot', attractionId: 'gwazi' })
  })
})
