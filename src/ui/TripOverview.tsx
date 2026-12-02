// The whole fifteen-day trip on one screen. All decisions live in buildOverview; this only draws them.
import type { CSSProperties } from 'react'
import { useStore } from '../state/store'
import averagesJson from '../data/wait-averages.json'
import type { WaitAverageFile } from '../domain/types'
import { buildExtras, buildOverview, historyLine } from './buildOverview'
import { ShareTrip } from './ShareTrip'

const C = { bg: '#0d1117', card: '#161b22', line: '#30363d', text: '#e6edf3', dim: '#9da7b3', gold: '#d29922', blue: '#58a6ff' }
const S: Record<string, CSSProperties> = {
  screen: { background: C.bg, color: C.text, flex: 1, padding: 16, fontSize: 17, lineHeight: 1.35,
    boxSizing: 'border-box' },
  head: { fontSize: 22, fontWeight: 650 },
  list: { listStyle: 'none', margin: '14px 0 0', padding: 0 },
  day: { padding: '12px 0', borderBottom: `1px solid ${C.card}` },
  top: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  date: { fontWeight: 700, fontSize: 19, flex: '1 1 auto' },
  parks: { fontSize: 19, marginTop: 2 },
  meta: { color: C.dim, marginTop: 2 },
  tag: { color: C.gold, fontWeight: 650 },
  extra: { color: C.gold, marginTop: 2 },
  btn: { minHeight: 44, minWidth: 44, padding: '0 14px', fontSize: 17, fontWeight: 650, borderRadius: 10, border: 0, cursor: 'pointer', background: '#21262d', color: C.text },
  section: { marginTop: 24 },
  h2: { fontSize: 20, fontWeight: 700, margin: '0 0 4px' },
  row: { display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderBottom: `1px solid ${C.card}` },
}

export function TripOverview({ onEdit, onPreview, previewing }: {
  onEdit?: (date: string) => void
  /** Show the Today screens as this date (a view, never an edit); null stops. */
  onPreview?: (date: string | null) => void
  /** The date being previewed right now, if any. */
  previewing?: string | null
}) {
  const dayOverrides = useStore(s => s.dayOverrides)
  const rows = buildOverview(dayOverrides)
  const { extras } = buildExtras()
  return (
    <main style={S.screen}>
      <div style={S.head}>The trip</div>
      <ul aria-label="The trip" style={S.list}>
        {rows.map(r => (
          <li key={r.date} aria-label={`${r.date} ${r.dateLabel}`} style={S.day}>
            <div style={S.top}>
              <span style={S.date}>{r.dateLabel}</span>
              {!r.decided && <span style={S.tag}>Not decided yet</span>}
              {onPreview && (previewing === r.date
                ? <button style={{ ...S.btn, background: C.blue, color: '#0d1117' }} aria-pressed="true" onClick={() => onPreview(null)} aria-label={`Stop previewing ${r.dateLabel}`}>Previewing</button>
                : <button style={S.btn} aria-pressed="false" onClick={() => onPreview(r.date)} aria-label={`Preview ${r.dateLabel}`}>Preview</button>)}
              {onEdit && <button style={S.btn} onClick={() => onEdit(r.date)} aria-label={`Edit ${r.dateLabel}`}>Edit</button>}
            </div>
            {r.parks.length > 0
              ? <div style={S.parks}>{r.parks.join(', ')}</div>
              : <div style={{ ...S.parks, color: C.dim }}>No park</div>}
            <div style={S.meta}>{r.label}</div>
            <div style={S.meta}>{r.hotel}</div>
            {r.hotelNote && <div style={S.meta}>{r.hotelNote}</div>}
            {r.pass && <div style={r.passUnused ? { ...S.meta, color: C.gold } : S.meta}>{r.pass}</div>}
            {r.extras.map(x => <div key={x} style={S.extra}>{x}</div>)}
          </li>
        ))}
      </ul>
      <section role="region" aria-label="Extras bought" style={S.section}>
        <h2 style={S.h2}>Extras</h2>
        {extras.map(e => (
          <div key={e.label} style={S.row}>
            <div>
              <div>{e.label}</div>
              {e.detail && <div style={S.meta}>{e.detail}</div>}
              {e.coverage && <div style={S.meta}>{e.coverage}</div>}
            </div>
          </div>
        ))}
      </section>
      <ShareTrip />
      <section role="region" aria-label="Wait-time history" style={S.section}>
        <h2 style={S.h2}>Wait-time history</h2>
        <div style={S.meta}>{historyLine(averagesJson as WaitAverageFile)}</div>
      </section>
    </main>
  )
}
