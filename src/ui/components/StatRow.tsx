import type { CSSProperties } from 'react'

export type Tone = 'good' | 'muted' | 'plain'
export interface Stat { name: string; value: string; label: string; tone?: Tone }

const COLOURS: Record<Tone, string> = { good: '#56d364', muted: '#8b949e', plain: '#e6edf3' }

const row: CSSProperties = { display: 'flex', justifyContent: 'center', gap: 24, margin: '16px 0 8px' }
const value: CSSProperties = { fontSize: 44, fontWeight: 700, lineHeight: 1.1 }
const label: CSSProperties = { fontSize: 17, color: '#9da7b3', letterSpacing: 0.5 }

/** The three numbers on the card. Each is a named group so a screen reader hears "Wait, 15, MIN WAIT". */
export function StatRow({ stats }: { stats: Stat[] }) {
  return (
    <div style={row}>
      {stats.map(s => (
        <div key={s.name} role="group" aria-label={s.name}>
          <div style={{ ...value, color: COLOURS[s.tone ?? 'plain'] }}>{s.value}</div>
          <div style={label}>{s.label}</div>
        </div>
      ))}
    </div>
  )
}
