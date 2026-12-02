// The home screen: one decision, large, with the arithmetic shown so a wrong call can be overruled.
// Precedence is one-shot, then swap, then the next planned item: a one-shot is scarce and
// irreversible, a swap is only an optimisation.
import { useRef, type CSSProperties } from 'react'
import { parkById } from '../data/parks'
import { passFor } from '../data/passes'
import { walkMinutes } from '../domain/geo'
import { parkHour, parkTimeLabel, toMs } from '../domain/time'
import type { Attraction, ParkId } from '../domain/types'
import { useStore } from '../state/store'
import { buildFace, completedBefore, usualFromHistory } from './buildFace'
import { emptyDayMessage, faceClock } from './buildView'
import { MarkTag } from './components/MarkTag'
import { StatRow, type Stat } from './components/StatRow'
import { freshness } from './freshness'
import { DEFAULT_DEPS, previousPark, rememberPark, useDayData, type DayDeps } from './useDayData'

// Existing import sites (and the tests) know these names from here.
export { CLOCK_TICK_MS, resetLastPark, resetRecordedFetches } from './useDayData'
export type NextCardDeps = DayDeps

const DASH = '—'

// --- styles (the pattern later screens follow: 17px floor, 44px targets, high contrast) --------

// Contrast is Goal 7: this is read at arm's length in 33 degrees of Florida sun. Every colour below
// clears 4.5:1 against the background, `mute` included — the old muted rows were drawn at 0.55 opacity,
// which took the secondary text down to about 3:1 and made "won't fit" the hardest line to read.
const C = { bg: '#0d1117', card: '#161b22', line: '#30363d', text: '#e6edf3', dim: '#9da7b3', mute: '#8b949e', blue: '#58a6ff', green: '#2ea043' }
const S: Record<string, CSSProperties> = {
  screen: { background: C.bg, color: C.text, flex: 1, padding: 16, fontSize: 17, lineHeight: 1.35,
    boxSizing: 'border-box' },
  head: { fontSize: 22, fontWeight: 650 },
  sub: { fontSize: 17, color: C.dim, marginTop: 2 },
  card: { background: C.card, border: `1px solid ${C.line}`, borderRadius: 16, padding: 18, textAlign: 'center', marginTop: 14 },
  label: { fontSize: 17, letterSpacing: 1.4, color: C.blue, fontWeight: 700 },
  title: { fontSize: 32, fontWeight: 700, margin: '8px 0 4px', lineHeight: 1.15 },
  land: { fontSize: 17, color: C.dim, textTransform: 'uppercase' },
  reason: { fontSize: 19, margin: '8px 0 0' },
  acts: { display: 'flex', gap: 10, marginTop: 16 },
  btn: { flex: 1, minHeight: 56, fontSize: 20, fontWeight: 650, borderRadius: 12, border: 0, cursor: 'pointer' },
  go: { background: C.green, color: '#fff' },
  no: { background: '#21262d', color: '#c9d1d9' },
  thenH: { fontSize: 17, letterSpacing: 1.1, color: C.dim, fontWeight: 700, margin: '20px 0 6px' },
  list: { listStyle: 'none', margin: 0, padding: 0 },
  row: { display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderBottom: `1px solid ${C.card}`, fontSize: 18 },
  right: { display: 'flex', alignItems: 'center', gap: 8, flex: '0 0 auto' },
  pin: { color: '#d29922' },
  status: { fontSize: 17, color: C.dim, marginTop: 14 },
  msg: { fontSize: 22, textAlign: 'center', margin: '48px 8px' },
}

/** `preview`: the date is a look-ahead, not the day being lived. The screen is read-only: every button here writes
 *  to that date's real record, which is what they will open in Florida. */
export function NextCard({ date, deps, preview = false }: { date: string; deps?: Partial<NextCardDeps>; preview?: boolean }) {
  const d: DayDeps = { ...DEFAULT_DEPS, ...deps }
  const depsRef = useRef(d)
  depsRef.current = d

  const favourites = useStore(s => s.favourites)
  const theirFavourites = useStore(s => s.theirFavourites)
  const completed = useStore(s => s.completed)
  const skipped = useStore(s => s.skipped)
  const spentOneShots = useStore(s => s.spentOneShots)
  // subscribed so a "Not now" re-renders; isOneShotMuted / isSwapMuted read them through get()
  useStore(s => s.dismissedOneShots)
  useStore(s => s.dismissedSwaps)
  const observedWaits = useStore(s => s.observedWaits)
  const customAnchors = useStore(s => s.customAnchors)
  const { markComplete, markSkipped, spendOneShot, dismissOneShot, isOneShotMuted, dismissSwap, isSwapMuted } = useStore.getState()

  const { day, dayParks, parkIds, catalogue, lives, liveFailed, nowIso, hours, retryCatalogue } = useDayData(date, d, depsRef, preview)

  // ----- empty days -----
  if (dayParks.length === 0) {
    return <Screen><p style={S.msg}>{emptyDayMessage('no-park', preview)}</p><p style={S.sub}>{day?.label ?? date}</p></Screen>
  }
  if (parkIds.length === 0) {
    return <Screen><p style={S.msg}>{emptyDayMessage('no-queues', preview)}</p><p style={S.sub}>{day?.label ?? date}</p></Screen>
  }
  if (catalogue === null) return <Screen><p style={S.msg}>Loading rides…</p></Screen>
  if (catalogue === 'error') {
    return (
      <Screen>
        <p role="alert" style={S.msg}>Couldn't load the ride list.</p>
        <div style={{ textAlign: 'center' }}>
          <button style={{ ...S.btn, ...S.no, flex: '0 0 auto', minWidth: 180, padding: '0 20px' }}
            onClick={retryCatalogue}>Try again</button>
        </div>
        <p style={{ ...S.sub, textAlign: 'center', marginTop: 12 }}>Trying again by itself every couple of minutes.</p>
      </Screen>
    )
  }

  // ----- what to show -----
  const nowMs = toMs(nowIso)
  const clock = faceClock(date, nowIso, preview, parkIds)
  const dec = buildFace({
    date, ...clock, parkIds, catalogue, here: d.here, previousPark: previousPark(), lives, hours, averages: d.averages,
    favourites, theirFavourites, completed: completed[date] ?? [], completedEarlier: completedBefore(completed, date), skipped: skipped[date] ?? [],
    spent: spentOneShots[date] ?? [], observed: observedWaits[date] ?? {}, anchors: customAnchors[date] ?? [],
    isOneShotMuted: (id, w) => isOneShotMuted(date, id, w),
    isSwapMuted: (id, net) => isSwapMuted(date, id, net),
  })
  // Settle the park decision for the next render and for the other screen. A plain module variable,
  // written with the value just derived: idempotent, and it triggers no re-render.
  rememberPark(dec.where)
  const { face, rows, here, tz, focusPark, byId, waitsFor } = dec
  const liveOf = (a: Attraction | undefined, id: string, parkId: ParkId) =>
    waitsFor(a?.parkId ?? parkId).find(w => w.attractionId === id)
  const parkName = parkById(face?.kind === 'ride' ? face.flow.parkId : focusPark).name
  const status = freshness(lives[focusPark], liveFailed, nowMs)

  const shot = face?.kind === 'oneshot' ? face : null
  const head = (
    <>
      <div style={S.head}>{parkName}</div>
      <div style={S.sub}>{dec.doneCount} done · {dec.toGo} to go</div>
    </>
  )
  const foot = (
    <>
      {rows.length > 0 && (
        <>
          <div style={S.thenH}>THEN</div>
          <ul style={S.list}>
            {rows.map(r => (
              <li key={r.key} style={S.row}>
                <span style={r.pinned ? S.pin : r.muted ? { color: C.dim } : undefined}>{r.pinned && <><span role="img" aria-label="fixed time">◆</span> </>}{r.name}</span>
                <span style={S.right}><MarkTag mark={r.mark} /><span style={{ color: r.muted ? C.mute : C.dim }}>{r.right}</span></span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div role="status" style={S.status}>{status}</div>
    </>
  )

  if (!face) {
    // Four states, four sentences. "Here" is a claim about where they are standing, so it is only made
    // when the position is known; otherwise the honest word is "today".
    const whereWord = dec.where.kind === 'in' ? 'here' : 'today'
    const message = dec.empty === 'nothing-favourited' ? "Nothing favourited yet. Pick a few rides and today's plan builds itself."
      : dec.empty === 'all-done' ? 'Everything on your list is done. That is the day.'
      : dec.empty === 'all-elsewhere' ? "Everything left is in another park. It's listed below."
      : `Nothing else fits before closing ${whereWord}. What's left is below.`
    return <Screen>{head}<p style={S.msg}>{message}</p>{foot}</Screen>
  }

  if (face.kind === 'anchor') {
    // A show or meet is a favourite like any other: it has to be tickable, or it is pinned again at
    // every performance all day and "N to go" never comes down. That is the nagging anti-goal.
    const seen = face.anchor.attractionId
    const tickable = !!seen && (face.anchor.kind === 'show' || face.anchor.kind === 'meet')
    return (
      <Screen>{head}
        <div style={S.card}>
          <div style={S.label}>NEXT UP</div>
          <h2 style={S.title}>{face.anchor.label}</h2>
          <div style={S.land}>{parkTimeLabel(face.anchor.start, tz)}</div>
          {tickable && !preview && (
            <div style={S.acts}>
              <button style={{ ...S.btn, ...S.go }} onClick={() => markComplete(date, seen!, { at: d.now(), waited: null })}>Seen it</button>
              <button style={{ ...S.btn, ...S.no }} onClick={() => markSkipped(date, seen!)}>Skip</button>
            </div>
          )}
        </div>
        {foot}
      </Screen>
    )
  }

  const a = byId.get(face.attractionId)
  const name = a?.name ?? face.attractionId
  const entry = liveOf(a, face.attractionId, face.kind === 'ride' ? face.flow.parkId : focusPark)
  const rideTz = parkById(a?.parkId ?? focusPark).timezone
  const hasLiveWait = !!entry && entry.isOpen && typeof entry.waitMinutes === 'number'
  const closed = !!entry && !entry.isOpen
  const estimate = face.kind === 'ride' ? Math.round(face.flow.expectedWaitMinutes) : 0
  const plannedHour = face.kind === 'ride' ? parkHour(face.flow.plannedStart, rideTz) : parkHour(clock.nowIso, rideTz)
  const usual = face.kind === 'ride' && face.swap ? face.swap.usual : usualFromHistory(face.attractionId, plannedHour, d.averages)
  const waitNow = hasLiveWait ? (entry!.waitMinutes as number) : null
  const walk = face.kind === 'ride' && here ? Math.round(face.swap ? face.swap.walk : face.flow.walkMinutes) : null
  // The one walking model lives in the domain; re-deriving it here is how the two drift apart.
  const oneShotWalk = shot && here && a ? walkMinutes(here, a) : null

  // "USUAL" honestly shows a dash when there is no history. The estimate must do the same rather than
  // render the planner's bare 30-minute default as if it were a reading: it is tier 3, a shrug.
  const parkWaits = waitsFor(a?.parkId ?? focusPark)
  const hasTodayMedian = parkWaits.some(w => w.isOpen && typeof w.waitMinutes === 'number' && Number.isFinite(w.waitMinutes))
  const estimateIsAGuess = usual === null && !hasTodayMedian

  const stats: Stat[] = [
    closed ? { name: 'Wait', value: 'Closed', label: 'RIDE' }
      : waitNow !== null ? { name: 'Wait', value: String(waitNow), label: 'MIN WAIT', tone: usual !== null && waitNow <= usual / 2 ? 'good' : 'plain' }
      : { name: 'Wait', value: shot || estimateIsAGuess || estimate <= 0 ? DASH : String(estimate), label: 'EST. WAIT', tone: 'muted' },
    { name: 'Walk', value: String(shot ? oneShotWalk ?? DASH : walk ?? DASH), label: 'MIN WALK' },
    { name: 'Usual wait', value: usual === null ? DASH : String(usual), label: 'USUAL', tone: 'muted' },
  ]

  const swapFace = face.kind === 'ride' && face.swap ? { attractionId: face.attractionId, swap: face.swap } : null
  let label = 'DO THIS NEXT'
  let reason: string
  if (shot) {
    label = 'SPEND YOUR SKIP?'
    reason = `${shot.currentWait} min, the worst it's been today. Your one skip would cut that to about ${passFor(date).assumedWaitMinutes}.`
  } else if (face.kind === 'ride' && face.swap) {
    const when = parkTimeLabel(face.swap.plannedAt, rideTz)
    // With no position the walk is not in the sum: the queueing saving is real, the net is not known.
    const saving = here
      ? `saves about ${face.swap.saves} min`
      : `saves about ${face.swap.saves} min of queueing, walk time unknown`
    reason = face.swap.usual !== null
      ? `Pulled forward from ${when}: usually ${face.swap.usual} min, ${saving}.`
      : `Pulled forward from ${when}: short compared with the rest of the park, ${saving}.`
  } else if (closed) {
    reason = 'Showing closed right now. Check before you walk over.'
  } else if (face.kind === 'ride') {
    reason = `Planned for ${parkTimeLabel(face.flow.plannedStart, rideTz)}`
  } else reason = ''

  return (
    <Screen>{head}
      <div style={S.card}>
        <div style={S.label}>{label}</div>
        <h2 style={S.title}>{name}</h2>
        {a?.land && <div style={S.land}>{a.land}</div>}
        <StatRow stats={stats} />
        {reason && <p style={S.reason}>{reason}</p>}
        {!preview && <div style={S.acts}>
          {shot ? (
            <>
              <button style={{ ...S.btn, ...S.go }} onClick={() => spendOneShot(date, shot.attractionId)}>Spend it</button>
              <button style={{ ...S.btn, ...S.no }} onClick={() => dismissOneShot(date, shot.attractionId, shot.currentWait)}>Not now</button>
            </>
          ) : swapFace ? (
            <>
              <button style={{ ...S.btn, ...S.go }} onClick={() => markComplete(date, swapFace.attractionId, { at: d.now(), waited: waitNow })}>Do it now</button>
              <button style={{ ...S.btn, ...S.no }} onClick={() => dismissSwap(date, swapFace.attractionId, swapFace.swap.saves)}>Not now</button>
            </>
          ) : (
            <>
              <button style={{ ...S.btn, ...S.go }} onClick={() => markComplete(date, face!.attractionId, { at: d.now(), waited: waitNow })}>In the queue</button>
              <button style={{ ...S.btn, ...S.no }} onClick={() => markSkipped(date, face!.attractionId)}>Skip</button>
            </>
          )}
        </div>}
      </div>
      {foot}
    </Screen>
  )
}

function Screen({ children }: { children: React.ReactNode }) {
  return <main style={S.screen}>{children}</main>
}
