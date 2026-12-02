// Where the card answers "what now?", the timeline answers "are we OK?": the whole day, what is
// finished and what it cost, how far behind the day is, and what no longer fits. All decisions live in
// buildTimeline; this only draws them.
import { useRef, useState, type CSSProperties } from 'react'
import { parkById } from '../data/parks'
import { toMs } from '../domain/time'
import { useStore } from '../state/store'
import { diningAnchor, moveTargets } from './buildDayEditor'
import { completedBefore, type Unplanned } from './buildFace'
import { buildTimeline, type Entry } from './buildTimeline'
import { emptyDayMessage, faceClock } from './buildView'
import { MarkTag } from './components/MarkTag'
import { freshness } from './freshness'
import { DEFAULT_DEPS, previousPark, rememberPark, useDayData, type DayDeps } from './useDayData'

// Contrast is Goal 7: read at arm's length in 33 degrees of Florida sun. Every colour below clears
// 4.5:1 against the background. The dropped row used to be drawn at 0.55 opacity, about 3:1.
/** Said, not shown: a struck-through row is a visual claim ("over") a listener would otherwise never hear. */
const SR_ONLY: CSSProperties = { position: 'absolute', width: 1, height: 1, margin: -1, padding: 0, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 }
const C = { bg: '#0d1117', card: '#161b22', line: '#30363d', text: '#e6edf3', dim: '#9da7b3', mute: '#8b949e', done: '#7d8590', red: '#f85149', gold: '#d29922' }
const S: Record<string, CSSProperties> = {
  screen: { background: C.bg, color: C.text, flex: 1, padding: 16, fontSize: 17, lineHeight: 1.35,
    boxSizing: 'border-box' },
  head: { fontSize: 22, fontWeight: 650 },
  sub: { fontSize: 17, color: C.dim, marginTop: 2 },
  msg: { fontSize: 22, textAlign: 'center', margin: '48px 8px' },
  list: { listStyle: 'none', margin: '14px 0 0', padding: 0 },
  item: { display: 'flex', gap: 12, padding: '10px 0', borderBottom: `1px solid ${C.card}` },
  time: { flex: '0 0 56px', textAlign: 'right', color: C.dim, fontVariantNumeric: 'tabular-nums' },
  name: { fontSize: 19 },
  meta: { color: C.dim, marginTop: 1 },
  struck: { textDecoration: 'line-through', color: C.done },
  now: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, margin: '12px 0', color: C.red, fontWeight: 700, letterSpacing: 0.5 },
  vs: { fontWeight: 400, letterSpacing: 0, color: C.dim },
  rule: { flex: 1, height: 1, background: `${C.red}88` },
  dot: { width: 10, height: 10, borderRadius: '50%', background: C.red, flex: '0 0 10px' },
  warn: { marginTop: 16, background: '#1c1917', border: `1px dashed ${C.line}`, borderRadius: 12, padding: 14 },
  warnH: { fontWeight: 700, fontSize: 19 },
  warnRow: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 0' },
  btn: { minHeight: 44, minWidth: 44, padding: '0 14px', fontSize: 17, fontWeight: 650, borderRadius: 10, border: 0, cursor: 'pointer', background: '#21262d', color: '#e6edf3' },
  status: { fontSize: 17, color: C.dim, marginTop: 16 },
}

/** A booking made from the prompt gets the day editor's own default length; it is editable there. */
const DEFAULT_BOOKING_MINUTES = 90

/** Why a starred favourite is not on the clock, in the room the timeline has for a whole sentence. */
const UNPLANNED_WHY: Record<Unplanned['reason'], string> = {
  'no-times': 'no times posted yet',
  'over': "today's performances are over",
  'other-park': 'goes on the clock once the plan reaches that park',
  'book-it': 'add the booking as a time on this day',
}

function Screen({ children }: { children: React.ReactNode }) {
  return <main style={S.screen}>{children}</main>
}

function nowLabel(drift: number | null): string {
  if (drift === null) return 'NOW'
  if (drift > 0) return `NOW · ${drift} MIN BEHIND`
  if (drift < 0) return `NOW · ${-drift} MIN AHEAD`
  return 'NOW · ON TIME'
}

export interface TimelineProps {
  date: string
  deps?: Partial<DayDeps>
  /** The date is a look-ahead: read-only, since every button writes to that date's real record. */
  preview?: boolean
}

/** Keyed by date: the "Just moved" notes and the open move picker belong to one day and must not follow the screen to another. */
export function Timeline(props: TimelineProps) {
  return <DayTimeline key={props.date} {...props} />
}

function DayTimeline({ date, deps, preview = false }: TimelineProps) {
  const d: DayDeps = { ...DEFAULT_DEPS, ...deps }
  const depsRef = useRef(d)
  depsRef.current = d

  const favourites = useStore(s => s.favourites)
  const theirFavourites = useStore(s => s.theirFavourites)
  const completed = useStore(s => s.completed)
  const completions = useStore(s => s.completions)
  const skipped = useStore(s => s.skipped)
  const spentOneShots = useStore(s => s.spentOneShots)
  const observedWaits = useStore(s => s.observedWaits)
  const customAnchors = useStore(s => s.customAnchors)
  const dayOverrides = useStore(s => s.dayOverrides)
  const [moving, setMoving] = useState<string | null>(null)
  // Booking a favourited restaurant from the row that asked for it: the prompt has to be answerable
  // where it is made, or the only way to stop it is to un-favourite the place.
  const [booking, setBooking] = useState<string | null>(null)
  const [bookTime, setBookTime] = useState('')
  const [bookError, setBookError] = useState<string | null>(null)
  // Transient feedback only (not persisted): the ride has left the warning, say where it went.
  const [moved, setMoved] = useState<Array<{ id: string; name: string; label: string }>>([])
  useStore(s => s.dismissedOneShots)
  useStore(s => s.dismissedSwaps)
  const { markSkipped, moveWantToDay, addAnchor, isOneShotMuted, isSwapMuted } = useStore.getState()

  const { day, dayParks, parkIds, catalogue, lives, liveFailed, nowIso, hours, retryCatalogue } = useDayData(date, d, depsRef, preview)

  if (dayParks.length === 0) return <Screen><p style={S.msg}>{emptyDayMessage('no-park', preview)}</p><p style={S.sub}>{day?.label ?? date}</p></Screen>
  if (parkIds.length === 0) return <Screen><p style={S.msg}>{emptyDayMessage('no-queues', preview)}</p><p style={S.sub}>{day?.label ?? date}</p></Screen>
  if (catalogue === null) return <Screen><p style={S.msg}>Loading rides…</p></Screen>
  if (catalogue === 'error') {
    return (
      <Screen>
        <p role="alert" style={S.msg}>Couldn't load the ride list.</p>
        <div style={{ textAlign: 'center' }}>
          <button style={{ ...S.btn, minWidth: 180, padding: '0 20px', minHeight: 56, fontSize: 20 }}
            onClick={retryCatalogue}>Try again</button>
        </div>
        <p style={{ ...S.sub, textAlign: 'center', marginTop: 12 }}>Trying again by itself every couple of minutes.</p>
      </Screen>
    )
  }

  const t = buildTimeline({
    date, ...faceClock(date, nowIso, preview, parkIds), parkIds, catalogue, here: d.here, previousPark: previousPark(), lives, hours, averages: d.averages,
    favourites, theirFavourites, completed: completed[date] ?? [], completedEarlier: completedBefore(completed, date), skipped: skipped[date] ?? [], completions: completions[date] ?? {},
    spent: spentOneShots[date] ?? [], observed: observedWaits[date] ?? {}, anchors: customAnchors[date] ?? [],
    isOneShotMuted: (id, w) => isOneShotMuted(date, id, w),
    isSwapMuted: (id, net) => isSwapMuted(date, id, net),
  })
  const { dec } = t
  rememberPark(dec.where)
  const status = freshness(lives[dec.focusPark], liveFailed, toMs(nowIso))
  const nothingToPlan = dec.empty === 'nothing-favourited'

  /** Pin a favourited restaurant's booking on this day. The anchor names the restaurant, so the row
   *  that asked for it knows it has been answered and stops asking. */
  const book = (id: string, name: string) => {
    const parkId = dec.byId.get(id)?.parkId
    if (!parkId) return
    const r = diningAnchor({ date, parkId, label: name, time: bookTime, minutes: DEFAULT_BOOKING_MINUTES, attractionId: id })
    if ('error' in r) { setBookError(r.error); return }
    setBookError(null)
    setBooking(null)
    addAnchor(date, r.anchor)
  }

  return (
    <Screen>
      <div style={S.head}>{day?.label ?? date}</div>
      <div style={S.sub}>{parkById(dec.focusPark).name} · {dec.doneCount} done · {dec.toGo} to go</div>
      <ul aria-label="The day" style={S.list}>
        {/* a preview is not happening now: no NOW line */}
        {t.entries.filter(e => !(preview && e.kind === 'now')).map(e => <Row key={e.key} e={e} />)}
      </ul>
      {nothingToPlan && (
        <p style={S.msg}>{favourites.length + theirFavourites.length > 0
          ? "None of your favourites are in today's parks."
          : "Nothing favourited yet. Pick a few rides and today's plan builds itself."}</p>
      )}
      {t.spilled.length > 0 && (
        <section role="region" aria-label="No longer fits" style={S.warn}>
          <div style={S.warnH}><span aria-hidden="true">⚠ </span>No longer fits today</div>
          <ul style={S.list}>
            {t.spilled.map(s => {
              const parkId = dec.byId.get(s.id)?.parkId
              const targets = moving === s.id ? (parkId ? moveTargets({ from: date, parkId, overrides: dayOverrides, completed, attractionId: s.id }) : []) : null
              return (
                <li key={s.id} style={S.warnRow}>
                  <span style={{ ...S.name, flex: '1 1 100%' }}>{s.name}<MarkTag mark={s.mark} /></span>
                  {!preview && <button style={S.btn} onClick={() => markSkipped(date, s.id)} aria-label={`Drop ${s.name}`}>Drop</button>}
                  {!preview && <button style={S.btn} onClick={() => setMoving(m => (m === s.id ? null : s.id))}
                    aria-label={`Plan ${s.name} on another day instead`}>Plan on another day instead</button>}
                  {targets && targets.length === 0 && <span style={{ flex: '1 1 100%', color: C.dim }}>No other day is at this park. Add the park to a day first.</span>}
                  {targets && targets.length > 0 && (
                    <div role="group" aria-label={`Plan ${s.name} instead on`} style={{ flex: '1 1 100%', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {targets.map(tg => (
                        <button key={tg.date} style={S.btn} onClick={() => { moveWantToDay(s.id, date, tg.date); setMoving(null); setMoved(m => [...m, { id: s.id, name: s.name, label: tg.label }]) }}>{tg.label}</button>
                      ))}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {moved.length > 0 && (
        <section aria-label="Just moved" style={{ ...S.warn, borderStyle: 'solid' }}>
          <ul style={S.list}>
            {moved.map(m => <li key={m.id} style={S.warnRow}><span style={S.name}>{m.name}</span><span style={{ color: C.dim }}>Moved to {m.label}</span></li>)}
          </ul>
        </section>
      )}
      {t.unplanned.length > 0 && (
        <section aria-label="No time to plan these" style={{ ...S.warn, borderStyle: 'solid' }}>
          <div style={S.warnH}>Starred, but not on the clock</div>
          <ul style={S.list}>
            {t.unplanned.map(u => (
              <li key={u.id} style={S.warnRow}>
                <span style={{ ...S.name, flex: '1 1 100%' }}>{u.name}<MarkTag mark={u.mark} /></span>
                <span style={{ color: C.dim, flex: '1 1 100%' }}>{UNPLANNED_WHY[u.reason]}</span>
                {u.reason === 'book-it' && !preview && (booking === u.id ? (
                  <div role="group" aria-label={`Book ${u.name}`} style={{ flex: '1 1 100%', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <label style={{ color: C.dim }}>Time
                      <input style={{ ...S.btn, marginLeft: 8, fontWeight: 400 }} type="time" value={bookTime}
                        onChange={e => setBookTime(e.target.value)} aria-label={`Booking time for ${u.name}`} />
                    </label>
                    <button style={S.btn} onClick={() => book(u.id, u.name)}>Save booking</button>
                    <button style={S.btn} onClick={() => { setBooking(null); setBookError(null) }}>Cancel</button>
                    {bookError && <span role="alert" style={{ flex: '1 1 100%', color: C.red }}>{bookError}</span>}
                  </div>
                ) : (
                  <button style={S.btn} onClick={() => { setBooking(u.id); setBookTime(''); setBookError(null) }}
                    aria-label={`Add a booking time for ${u.name}`}>Add a booking time</button>
                ))}
                {/* The spill section has had a Drop since the start; without one here a show whose last
                    performance is past still counts in "to go" and cannot be ticked or dropped, so
                    "Everything on your list is done" is unreachable for the rest of the day. */}
                {booking !== u.id && !preview && (
                  <button style={S.btn} onClick={() => markSkipped(date, u.id)} aria-label={`Drop ${u.name}`}>Drop</button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {t.elsewhere.length > 0 && (
        <section aria-label="Still to do elsewhere" style={{ ...S.warn, borderStyle: 'solid' }}>
          <div style={S.warnH}>Still to do in another park</div>
          <ul style={S.list}>
            {t.elsewhere.map(s => (
              <li key={s.id} style={S.warnRow}>
                <span style={S.name}>{s.name}<MarkTag mark={s.mark} /></span>
                <span style={{ color: C.dim }}>{s.parkName}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div role="status" style={S.status}>{status}</div>
    </Screen>
  )
}

function Row({ e }: { e: Entry }) {
  if (e.kind === 'now') {
    return (
      <li style={S.now} aria-label={nowLabel(e.drift)}>
        <span style={S.dot} /><span style={S.rule} /><span>{nowLabel(e.drift)}</span>
        {e.drift !== null && <span style={{ ...S.vs, flex: '0 0 auto' }}>vs this morning's plan</span>}
      </li>
    )
  }
  if (e.kind === 'dropped') {
    return (
      <li style={S.item}>
        <span style={S.time} />
        <div><div style={{ ...S.name, color: C.dim }}>{e.name}<MarkTag mark={e.mark} /></div>
          <div style={{ ...S.meta, color: C.mute }}>dropped</div></div>
      </li>
    )
  }
  if (e.kind === 'carried') {
    return (
      <li style={S.item}>
        <span style={S.time} />
        <div><div style={{ ...S.name, ...S.struck }}>{e.name}<MarkTag mark={e.mark} /></div>
          <div style={S.meta}>{`done ${e.when}`}</div></div>
      </li>
    )
  }
  if (e.kind === 'done') {
    return (
      <li style={S.item}>
        <span style={S.time}>{e.time ?? ''}</span>
        <div><div style={{ ...S.name, ...S.struck }}>{e.name}<MarkTag mark={e.mark} /></div>
          <div style={S.meta}>{e.waited === null ? 'done' : `posted wait ${e.waited} min`}</div></div>
      </li>
    )
  }
  if (e.kind === 'anchor') {
    return (
      <li style={S.item}>
        <span style={{ ...S.time, color: C.gold }}>{e.time}</span>
        <div>
          <div style={e.past ? { ...S.name, ...S.struck } : S.name}><span style={{ color: C.gold }} aria-hidden="true">◆</span> {e.name}{e.past && <span style={SR_ONLY}>, already past</span>}</div>
          <div style={S.meta}>{e.until ? `${e.time}–${e.until} · fixed` : 'fixed'}</div>
        </div>
      </li>
    )
  }
  const bits = [e.wait > 0 ? `about ${e.wait} min wait` : null, e.walk > 0 ? `${e.walk} min walk` : null].filter(Boolean)
  return (
    <li style={S.item}>
      <span style={S.time}>{e.time}</span>
      <div><div style={S.name}>{e.name}<MarkTag mark={e.mark} /></div>{bits.length > 0 && <div style={S.meta}>{bits.join(' · ')}</div>}</div>
    </li>
  )
}
