// Where the trip gets decided: go through a park and star what matters. The star writes the OWNER's
// own list and only that one; what the other phone sent is shown beside it, marked, and planned with
// it. All decisions live in buildBrowse; this only draws them.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { LiveData } from '../api/themeparks'
import { PARKS, parkById } from '../data/parks'
import type { Attraction, ParkId } from '../domain/types'
import { useStore } from '../state/store'
import { buildBrowse } from './buildBrowse'
import { MarkTag } from './components/MarkTag'
import { toMs } from '../domain/time'
import { CLOCK_TICK_MS, DEFAULT_DEPS, type DayDeps } from './useDayData'

const C = { bg: '#0d1117', card: '#161b22', line: '#30363d', text: '#e6edf3', dim: '#9da7b3', gold: '#d29922', blue: '#58a6ff' }
const S: Record<string, CSSProperties> = {
  screen: { background: C.bg, color: C.text, flex: 1, padding: 16, fontSize: 17, lineHeight: 1.35,
    boxSizing: 'border-box' },
  head: { fontSize: 22, fontWeight: 650 },
  sub: { fontSize: 17, color: C.dim, marginTop: 2 },
  msg: { fontSize: 22, textAlign: 'center', margin: '48px 8px' },
  tabs: { display: 'flex', gap: 8, overflowX: 'auto', margin: '12px 0', padding: 0, listStyle: 'none' },
  tab: { minHeight: 44, minWidth: 44, padding: '0 14px', fontSize: 17, fontWeight: 650, borderRadius: 10, borderWidth: 1, borderStyle: 'solid', borderColor: C.line,
    background: C.card, color: C.text, cursor: 'pointer', whiteSpace: 'nowrap' },
  tabOn: { background: C.blue, color: '#0d1117', borderColor: C.blue },
  section: { marginTop: 20 },
  h2: { fontSize: 20, fontWeight: 700, margin: '0 0 4px' },
  list: { listStyle: 'none', margin: 0, padding: 0 },
  item: { borderBottom: `1px solid ${C.card}` },
  row: { display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 44, padding: '8px 4px', background: 'none', border: 0,
    color: C.text, fontSize: 19, textAlign: 'left', cursor: 'pointer' },
  star: { flex: '0 0 28px', fontSize: 24, textAlign: 'center' },
  times: { display: 'flex', flexWrap: 'wrap', columnGap: 12, color: C.dim, padding: '0 4px 8px 44px', fontVariantNumeric: 'tabular-nums' },
  status: { fontSize: 17, color: C.dim, marginTop: 16 },
}

export interface ParkBrowseProps { parkId?: ParkId; deps?: Partial<DayDeps> }

type Loaded = { parkId: ParkId; catalogue: Attraction[] | 'error' }
type LiveState = { parkId: ParkId; live?: LiveData; failed: boolean }

const PLANNER_PARKS = PARKS.filter(p => p.planner)

export function ParkBrowse({ parkId: initial, deps }: ParkBrowseProps) {
  const d: DayDeps = { ...DEFAULT_DEPS, ...deps }
  const depsRef = useRef(d)
  depsRef.current = d

  const [parkId, setParkId] = useState<ParkId>(initial ?? PLANNER_PARKS[0].id)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [liveState, setLiveState] = useState<LiveState | null>(null)
  const [nowIso, setNowIso] = useState(() => d.now())
  const favourites = useStore(s => s.favourites)
  const theirFavourites = useStore(s => s.theirFavourites)
  const toggleFavourite = useStore(s => s.toggleFavourite)

  useEffect(() => {
    let live = true
    depsRef.current.fetchChildren(parkId)
      .then(c => { if (live) setLoaded({ parkId, catalogue: c }) })
      .catch(() => { if (live) setLoaded({ parkId, catalogue: 'error' }) })
    depsRef.current.fetchLive(parkId)
      .then(l => { if (live) { setLiveState({ parkId, live: l, failed: false }); setNowIso(depsRef.current.now()) } })
      .catch(() => { if (live) setLiveState({ parkId, failed: true }) })
    return () => { live = false }
  }, [parkId])

  useEffect(() => {
    const t = setInterval(() => setNowIso(depsRef.current.now()), CLOCK_TICK_MS)
    return () => clearInterval(t)
  }, [])

  const park = parkById(parkId)
  const mine = loaded?.parkId === parkId ? loaded.catalogue : null
  const myLive = liveState?.parkId === parkId ? liveState : null

  let nowMs = Date.now()
  try { nowMs = toMs(nowIso) } catch { /* an injected clock that is malformed falls back to the device clock */ }

  const browse = Array.isArray(mine)
    ? buildBrowse({ catalogue: mine, favourites, theirFavourites, live: myLive?.live, liveFailed: myLive?.failed ?? false, nowMs, tz: park.timezone })
    : null

  return (
    <main style={S.screen}>
      <div style={S.head}>{park.name}</div>
      {browse && <div style={S.sub}>{browse.favouritesLine}</div>}
      <ul aria-label="Parks" style={S.tabs}>
        {PLANNER_PARKS.map(p => (
          <li key={p.id}>
            <button style={{ ...S.tab, ...(p.id === parkId ? S.tabOn : {}) }} aria-pressed={p.id === parkId} onClick={() => setParkId(p.id)}>{p.name}</button>
          </li>
        ))}
      </ul>
      {mine === null && <p style={S.msg}>Loading…</p>}
      {mine === 'error' && <p style={S.msg}>Couldn't load this park's list.</p>}
      {browse && browse.sections.length === 0 && <p style={S.msg}>Nothing listed for this park yet.</p>}
      {browse?.sections.map(sec => (
        <section key={sec.key} aria-label={sec.heading} style={S.section}>
          <h2 style={S.h2}>{sec.heading}</h2>
          <ul style={S.list}>
            {sec.items.map(it => (
              <li key={it.id} style={S.item}>
                <button style={S.row} aria-pressed={it.favourite} aria-label={it.label} onClick={() => toggleFavourite(it.id)}>
                  <span style={{ ...S.star, color: it.favourite ? C.gold : C.dim }} aria-hidden="true">{it.favourite ? '★' : '☆'}</span>
                  <span style={{ flex: '1 1 auto' }}>{it.name}</span>
                  <MarkTag mark={it.mark} />
                </button>
                {it.times.length > 0 && <div style={S.times}>{it.times.map(t => <span key={t}>{t}</span>)}</div>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {browse && <div role="status" style={S.status}>{browse.status}</div>}
    </main>
  )
}
