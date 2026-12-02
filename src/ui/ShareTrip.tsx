// Share and Import, on the trip overview because they are trip-level, not day-level. Every decision
// lives in buildShare.ts; this only draws them and calls the store.
import { useRef, useState, type CSSProperties } from 'react'
import { useStore } from '../state/store'
import {
  buildShareCode, canForget, forgetSentence, importedLine, importWarning, previewImport, shareMethod, SHARE_BUTTON, SHARE_TITLE,
  type ImportPreview, type Shared,
} from './buildShare'

const C = { bg: '#0d1117', card: '#161b22', line: '#30363d', text: '#e6edf3', dim: '#9da7b3', gold: '#d29922', red: '#f85149', green: '#2ea043' }
const S: Record<string, CSSProperties> = {
  section: { marginTop: 24 },
  h2: { fontSize: 20, fontWeight: 700, margin: '0 0 4px' },
  note: { color: C.dim, marginTop: 4 },
  panel: { marginTop: 12, background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14 },
  h3: { fontSize: 19, fontWeight: 700, margin: '0 0 4px' },
  acts: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  btn: { minHeight: 44, minWidth: 44, padding: '0 14px', fontSize: 17, fontWeight: 650, borderRadius: 10, border: 0, cursor: 'pointer', background: '#21262d', color: C.text },
  go: { background: C.green, color: '#fff' },
  box: { width: '100%', boxSizing: 'border-box', marginTop: 10, minHeight: 88, padding: 10, fontSize: 15, lineHeight: 1.3,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', wordBreak: 'break-all',
    background: C.bg, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10 },
  summary: { marginTop: 10, fontSize: 19, fontWeight: 650 },
  warn: { marginTop: 4, color: C.gold },
  error: { marginTop: 10, color: C.red, fontSize: 19 },
  ok: { marginTop: 10, color: C.text, fontSize: 19 },
}

export function ShareTrip() {
  const favourites = useStore(s => s.favourites)
  const theirFavourites = useStore(s => s.theirFavourites)
  const dayOverrides = useStore(s => s.dayOverrides)
  const customAnchors = useStore(s => s.customAnchors)
  const importShared = useStore(s => s.importShared)
  const forgetImport = useStore(s => s.forgetImport)
  const importedChanges = useStore(s => s.importedChanges)

  const [shared, setShared] = useState<Shared | null>(null)
  const [sendNote, setSendNote] = useState<string | null>(null)
  const [paste, setPaste] = useState('')
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [imported, setImported] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const codeBox = useRef<HTMLTextAreaElement>(null)

  const method = shareMethod(typeof navigator === 'undefined' ? undefined : navigator)

  const make = () => {
    setSendNote(null)
    setShared(buildShareCode({ favourites, dayOverrides, customAnchors }))
  }

  // Share sheet, then clipboard, then the box — and whichever one is used, the box is on screen
  // anyway, so a refusal or a failure is never a dead end.
  const send = (code: string) => {
    setSendNote(null)
    const fail = () => setSendNote('That didn\'t work. The code is in the box below — select it and copy it.')
    if (method === 'share') {
      Promise.resolve(navigator.share({ title: SHARE_TITLE, text: code })).then(
        () => setSendNote('Sent.'),
        // A share sheet the user dismisses rejects too; pointing at the box is right either way.
        () => fail(),
      )
      return
    }
    if (method === 'copy') {
      Promise.resolve(navigator.clipboard.writeText(code)).then(() => setSendNote('Copied.'), () => fail())
      return
    }
    codeBox.current?.select()
    setSendNote('Selected. Copy it and send it however you like.')
  }

  const check = () => {
    setImported(null)
    setPreview(previewImport(paste, theirFavourites))
  }

  const apply = () => {
    if (!preview?.ok) return
    importShared(preview.payload)
    setImported(`Imported: ${preview.summary}.`)
    setPreview(null)
    setPaste('')
  }

  const standing = importedLine(theirFavourites)
  const warning = preview?.ok ? importWarning(preview.replaces) : null

  return (
    <section role="region" aria-label="Share with the other phone" style={S.section}>
      <h2 style={S.h2}>The other phone</h2>
      <div style={S.note}>
        No accounts and no server: the two phones swap a code. It carries your favourites, the days you
        have changed and your bookings — never what you have ticked off.
      </div>

      <div style={S.panel}>
        <h3 style={S.h3}>{SHARE_TITLE}</h3>
        {!shared && (
          <div style={S.acts}>
            <button style={{ ...S.btn, ...S.go }} onClick={make}>Make a code</button>
          </div>
        )}
        {shared && (
          <>
            <div style={S.summary}>{shared.summary}</div>
            <textarea ref={codeBox} readOnly aria-label="Your share code" style={S.box} value={shared.code}
              onFocus={e => e.currentTarget.select()} />
            <div style={S.acts}>
              <button style={{ ...S.btn, ...S.go }} onClick={() => send(shared.code)}>{SHARE_BUTTON[method]}</button>
              <button style={S.btn} onClick={() => { setShared(null); setSendNote(null) }}>Done</button>
            </div>
            {sendNote && <div role="status" style={S.ok}>{sendNote}</div>}
          </>
        )}
      </div>

      <div style={S.panel}>
        <h3 style={S.h3}>Import their picks</h3>
        {standing && <div style={S.note}>{standing}</div>}
        <label htmlFor="share-code-paste" style={S.note}>Paste the code they sent you</label>
        <textarea id="share-code-paste" style={S.box} value={paste} onChange={e => setPaste(e.target.value)} />
        <div style={S.acts}>
          <button style={S.btn} onClick={check}>Check the code</button>
          {canForget(theirFavourites, importedChanges) && !clearing && (
            <button style={S.btn} onClick={() => { setClearing(true); setImported(null) }}>Forget their list</button>
          )}
        </div>

        {preview && !preview.ok && <div role="alert" style={S.error}>{preview.error}</div>}
        {preview?.ok && (
          <div role="group" aria-label="Confirm the import">
            {/* Said before anything is applied: the confirmation is the point. */}
            <div style={S.summary}>This code has {preview.summary}.</div>
            {warning && <div style={S.warn}>{warning}</div>}
            <div style={S.acts}>
              <button style={{ ...S.btn, ...S.go }} onClick={apply}>Import it</button>
              <button style={S.btn} onClick={() => setPreview(null)}>Cancel</button>
            </div>
          </div>
        )}
        {imported && <div role="status" style={S.ok}>{imported}</div>}

        {clearing && (
          <div role="group" aria-label="Forget their list">
            <div style={S.warn}>
              {forgetSentence(theirFavourites, { dayOverrides, customAnchors, importedChanges })}
            </div>
            <div style={S.acts}>
              <button style={S.btn} onClick={() => { forgetImport(); setClearing(false); setImported('Their list has been forgotten.') }}>Forget it</button>
              <button style={S.btn} onClick={() => setClearing(false)}>Keep it</button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
