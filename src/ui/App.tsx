// The shell: which screen is showing, where the visitor is, and what day it is. No decisions live here.
// Today is a two-pane pager (the card is home, the timeline is one swipe left); the other screens are tabs.
import { useEffect, useRef, useState, type CSSProperties, type TouchEvent } from 'react'
import { parkById } from '../data/parks'
import { useStore } from '../state/store'
import { effectiveParks } from './buildOverview'
import { DayEditor } from './DayEditor'
import { NextCard } from './NextCard'
import { ParkBrowse } from './ParkBrowse'
import { Timeline } from './Timeline'
import { TripOverview } from './TripOverview'
import { buildDayView } from './buildView'
import { swipeDirection } from './swipe'
import { DEFAULT_DEPS, type DayDeps } from './useDayData'
import { useLocation } from './useLocation'

type Tab = 'today' | 'trip' | 'browse' | 'edit'
type Pane = 'card' | 'timeline'

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'today', label: 'Today' }, { id: 'trip', label: 'Trip' }, { id: 'browse', label: 'Browse' }, { id: 'edit', label: 'Edit day' },
]

const C = { bg: '#0d1117', card: '#161b22', line: '#30363d', text: '#e6edf3', dim: '#9da7b3', blue: '#58a6ff', gold: '#d29922' }
const BAR_HEIGHT = 64
const S: Record<string, CSSProperties> = {
  // #root (index.html) owns the viewport height; this fills it so a screen grows to the tab bar instead of demanding its own viewport.
  root: { background: C.bg, flex: 1, display: 'flex', flexDirection: 'column', boxSizing: 'border-box', paddingBottom: `calc(${BAR_HEIGHT}px + env(safe-area-inset-bottom))` },
  notice: { background: '#1c1917', color: C.gold, fontSize: 17, lineHeight: 1.35, padding: '10px 16px', borderBottom: `1px solid ${C.line}` },
  previewBar: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', background: '#1f2a44', color: C.text, borderBottom: `2px solid ${C.blue}` },
  noticeBtn: { minHeight: 44, minWidth: 44, padding: '0 16px', fontSize: 17, fontWeight: 650, borderRadius: 10, border: 0, cursor: 'pointer', background: C.blue, color: '#0d1117' },
  seg: { display: 'flex', gap: 8, padding: '12px 16px 0', background: C.bg },
  segBtn: { flex: 1, minHeight: 44, minWidth: 44, fontSize: 17, fontWeight: 650, borderRadius: 10, borderWidth: 1, borderStyle: 'solid', borderColor: C.line,
    background: C.card, color: C.text, cursor: 'pointer' },
  on: { background: C.blue, color: '#0d1117', borderColor: C.blue },
  bar: { position: 'fixed', left: 0, right: 0, bottom: 0, display: 'flex', background: C.card, borderTop: `1px solid ${C.line}`,
    paddingBottom: 'env(safe-area-inset-bottom)' },
  tab: { flex: 1, minHeight: BAR_HEIGHT, minWidth: 44, fontSize: 17, fontWeight: 650, border: 0, background: 'none', color: C.dim, cursor: 'pointer' },
  tabOn: { color: C.blue },
}

function useClock(now: () => string): string {
  const [iso, setIso] = useState(now)
  useEffect(() => {
    const t = setInterval(() => setIso(now()), 60_000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return iso
}

export function App({ deps }: { deps?: Partial<DayDeps> }) {
  const here = useLocation()
  // Position comes from the device; a test or a caller may still override it.
  const d: Partial<DayDeps> = { here, ...deps }
  // Transient on purpose: a view, not an edit. Never stored, so a reload is back on today.
  const [preview, setPreview] = useState<string | null>(null)
  const view = buildDayView(useClock(deps?.now ?? DEFAULT_DEPS.now), preview)
  const { date } = view

  const dayOverrides = useStore(s => s.dayOverrides)
  // Browse opens at the park of the day on screen (today, or the previewed day), not at whichever park happens to be listed first.
  const todaysPark = effectiveParks(date, dayOverrides).find(p => parkById(p).planner)

  const [tab, setTab] = useState<Tab>('today')
  const [pane, setPane] = useState<Pane>('card')
  const [editing, setEditing] = useState<string | null>(null)
  // A ref, not state: the finger-up handler must see the finger-down that just happened, with no render between.
  const start = useRef<{ x: number; y: number } | null>(null)

  const onStart = (e: TouchEvent) => {
    const t = e.touches[0]
    start.current = t ? { x: t.clientX, y: t.clientY } : null
  }
  const onEnd = (e: TouchEvent) => {
    const t = e.changedTouches[0]
    const from = start.current
    start.current = null
    if (!from || !t) return
    const dir = swipeDirection(t.clientX - from.x, t.clientY - from.y)
    if (dir === 'left') setPane('timeline')
    if (dir === 'right') setPane('card')
  }

  return (
    <div style={S.root}>
      {tab === 'today' && view.notice && (
        <div role="status" aria-label="Which day" style={view.previewing ? { ...S.notice, ...S.previewBar } : S.notice}>
          <span style={{ flex: '1 1 220px' }}>{view.notice.text}</span>
          {view.notice.action && <button style={S.noticeBtn} onClick={() => setPreview(null)}>{view.notice.action}</button>}
        </div>
      )}
      {tab === 'today' && (
        // pan-y: the browser keeps vertical scrolling, and a horizontal drag reaches the handlers
        <section aria-label="Today" style={{ touchAction: 'pan-y', flex: 1, display: 'flex', flexDirection: 'column' }} onTouchStart={onStart} onTouchEnd={onEnd}>
          <div style={S.seg}>
            <button style={{ ...S.segBtn, ...(pane === 'card' ? S.on : {}) }} aria-pressed={pane === 'card'} onClick={() => setPane('card')}>Next</button>
            <button style={{ ...S.segBtn, ...(pane === 'timeline' ? S.on : {}) }} aria-pressed={pane === 'timeline'} onClick={() => setPane('timeline')}>Timeline</button>
          </div>
          {pane === 'card' ? <NextCard date={date} deps={d} preview={view.previewing} /> : <Timeline date={date} deps={d} preview={view.previewing} />}
        </section>
      )}
      {tab === 'trip' && <TripOverview onEdit={day => { setEditing(day); setTab('edit') }} previewing={view.previewing ? date : null}
        onPreview={day => { setPreview(day); if (day) { setPane('card'); setTab('today') } }} />}
      {tab === 'browse' && <ParkBrowse parkId={todaysPark} deps={d} />}
      {tab === 'edit' && <DayEditor date={editing ?? date} />}

      <nav aria-label="Sections" style={S.bar}>
        {TABS.map(t => (
          <button key={t.id} style={{ ...S.tab, ...(tab === t.id ? S.tabOn : {}) }} aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => { if (t.id === 'edit') setEditing(null); setTab(t.id) }}>{t.label}</button>
        ))}
      </nav>
    </div>
  )
}
