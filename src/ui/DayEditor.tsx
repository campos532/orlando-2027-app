// Where the fixed plan stops being fixed: change a day's parks, swap two days, add a dining booking,
// or clear the day back to the plan. All decisions live in buildDayEditor; this only draws them.
import { useState, type CSSProperties } from 'react'
import { PARKS, parkById } from '../data/parks'
import { TRIP_DAYS } from '../data/trip'
import { parkTimeLabel } from '../domain/time'
import type { Anchor, ParkId } from '../domain/types'
import { useStore } from '../state/store'
import { diningAnchor, swapChanges, togglePark } from './buildDayEditor'
import { dateLabel, effectiveParks } from './buildOverview'

const C = { bg: '#0d1117', card: '#161b22', line: '#30363d', text: '#e6edf3', dim: '#9da7b3', gold: '#d29922', red: '#f85149' }
const S: Record<string, CSSProperties> = {
  screen: { background: C.bg, color: C.text, flex: 1, padding: 16, fontSize: 17, lineHeight: 1.35,
    boxSizing: 'border-box' },
  head: { fontSize: 22, fontWeight: 650 },
  sub: { color: C.dim, marginTop: 2 },
  section: { marginTop: 24 },
  h2: { fontSize: 20, fontWeight: 700, margin: '0 0 8px' },
  check: { display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, fontSize: 19 },
  box: { width: 28, height: 28 },
  field: { display: 'flex', flexDirection: 'column', gap: 4, margin: '8px 0', color: C.dim },
  input: { minHeight: 44, fontSize: 17, padding: '0 10px', borderRadius: 10, border: `1px solid ${C.line}`, background: C.card, color: C.text, boxSizing: 'border-box' },
  btn: { minHeight: 44, minWidth: 44, padding: '0 14px', fontSize: 17, fontWeight: 650, borderRadius: 10, border: 0, cursor: 'pointer', background: '#21262d', color: C.text },
  btnOff: { opacity: 0.5, cursor: 'not-allowed' },
  list: { listStyle: 'none', margin: 0, padding: 0 },
  item: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '4px 0', borderBottom: `1px solid ${C.card}` },
  err: { color: C.red, marginTop: 8 },
}

/** A stored anchor's time is user-typed history: a label that cannot be formatted is not worth a white screen. */
function anchorText(a: Anchor): string {
  try { return `${parkTimeLabel(a.start, parkById(a.parkId).timezone)} ${a.label}` } catch { return a.label }
}

export function DayEditor({ date }: { date: string }) {
  return <Editor key={date} date={date} />
}

function Editor({ date }: { date: string }) {
  const dayOverrides = useStore(s => s.dayOverrides)
  const anchors = useStore(s => s.customAnchors[date]) ?? []
  const { applyDayParks, addAnchor, removeAnchor, resetDay } = useStore.getState()

  const saved = effectiveParks(date, dayOverrides)
  const [draft, setDraft] = useState<ParkId[]>(saved)
  const plannerParks = saved.filter(p => parkById(p).planner)

  const [name, setName] = useState('')
  const [time, setTime] = useState('')
  const [minutes, setMinutes] = useState('90')
  const [parkId, setParkId] = useState<ParkId | ''>('')
  const [error, setError] = useState<string | null>(null)
  const [swapWith, setSwapWith] = useState('')
  const [confirmingReset, setConfirmingReset] = useState(false)

  const day = TRIP_DAYS.find(d => d.date === date)
  const others = TRIP_DAYS.filter(d => d.date !== date)

  const addBooking = () => {
    const park = plannerParks.includes(parkId as ParkId) ? (parkId as ParkId) : plannerParks[0]
    const r = diningAnchor({ date, parkId: park, label: name, time, minutes: Number(minutes) })
    if ('error' in r) { setError(r.error); return }
    setError(null)
    addAnchor(date, r.anchor)
    setName(''); setTime('')
  }

  const swap = () => {
    if (!swapWith) return
    const parksOf = (d: string) => effectiveParks(d, useStore.getState().dayOverrides)
    applyDayParks(swapChanges(date, swapWith, parksOf))
    // The checkboxes mirror the saved parks: without this a later Save would silently undo the swap.
    setDraft(parksOf(date))
    setSwapWith('')
  }

  return (
    <main style={S.screen}>
      <div style={S.head}>{dateLabel(date)}</div>
      <div style={S.sub}>{day?.label ?? date}</div>

      <section aria-label="Parks" style={S.section}>
        <h2 style={S.h2}>Parks</h2>
        <div style={S.sub}>Tick them in the order you will visit them.</div>
        {PARKS.map(p => (
          <label key={p.id} style={S.check}>
            <input type="checkbox" style={S.box} checked={draft.includes(p.id)} onChange={() => setDraft(d => togglePark(d, p.id))} />
            {p.name}
          </label>
        ))}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          <button style={S.btn} onClick={() => applyDayParks({ [date]: draft })}>Save parks</button>
          {!confirmingReset
            ? <button style={S.btn} onClick={() => setConfirmingReset(true)}>Clear edits and bookings for this day</button>
            : (
              <div role="group" aria-label="Confirm clearing this day" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <span>Back to the plan, and delete {anchors.length} booking{anchors.length === 1 ? '' : 's'}?</span>
                <button style={S.btn} onClick={() => { resetDay(date); setDraft(effectiveParks(date, {})); setConfirmingReset(false) }}>Yes, clear</button>
                <button style={S.btn} onClick={() => setConfirmingReset(false)}>Keep</button>
              </div>
            )}
        </div>
      </section>

      <section aria-label="Swap" style={S.section}>
        <h2 style={S.h2}>Swap with another day</h2>
        <label style={S.field}>Swap with
          <select style={S.input} value={swapWith} onChange={e => setSwapWith(e.target.value)}>
            <option value="">Choose a day</option>
            {others.map(d => (
              <option key={d.date} value={d.date}>
                {dateLabel(d.date)}{effectiveParks(d.date, dayOverrides).length ? `: ${effectiveParks(d.date, dayOverrides).map(p => parkById(p).name).join(', ')}` : ': no park'}
              </option>
            ))}
          </select>
        </label>
        <button style={{ ...S.btn, ...(swapWith ? {} : S.btnOff) }} disabled={!swapWith} onClick={swap}>Swap</button>
      </section>

      <section aria-label="Bookings" style={S.section}>
        <h2 style={S.h2}>Dining and fixed bookings</h2>
        {anchors.length > 0 && (
          <ul style={S.list}>
            {anchors.map(a => (
              <li key={a.id} style={S.item}>
                <span>{anchorText(a)}</span>
                <button style={S.btn} onClick={() => removeAnchor(date, a.id)} aria-label={`Remove ${a.label}`}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        {plannerParks.length === 0 ? (
          <p style={S.sub}>Bookings are pinned into a park day. Pick a park above first.</p>
        ) : (
          <div>
            <label style={S.field}>Booking name
              <input style={S.input} value={name} onChange={e => setName(e.target.value)} />
            </label>
            <label style={S.field}>Time
              <input style={S.input} type="time" value={time} onChange={e => setTime(e.target.value)} />
            </label>
            <label style={S.field}>Length in minutes
              <input style={S.input} inputMode="numeric" value={minutes} onChange={e => setMinutes(e.target.value)} />
            </label>
            {plannerParks.length > 1 && (
              <label style={S.field}>Park
                <select style={S.input} value={parkId || plannerParks[0]} onChange={e => setParkId(e.target.value as ParkId)}>
                  {plannerParks.map(p => <option key={p} value={p}>{parkById(p).name}</option>)}
                </select>
              </label>
            )}
            <div style={S.sub}>Time is park-local (Orlando).</div>
            <button style={{ ...S.btn, marginTop: 8 }} onClick={addBooking}>Add booking</button>
            {error && <div role="alert" style={S.err}>{error}</div>}
          </div>
        )}
      </section>
    </main>
  )
}
