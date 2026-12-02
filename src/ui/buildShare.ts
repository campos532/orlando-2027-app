// What the Share and Import panel on the trip overview decides. All of it, so the component is a
// painter: Task 14 shipped a Critical that went untested precisely because the logic lived inside a
// 300-line component.
import { planForget, hasImportedChanges, type ImportSlice } from '../state/imported'
import { dayMonth } from './buildOverview'
import { decodeShare, encodeShare, SHARE_VERSION, type SharePayload } from '../state/shareCode'

/**
 * How this phone can hand the code over, best first.
 * `share`  — the system share sheet (WhatsApp, Messages, AirDrop). iOS Safari and Android Chrome.
 * `copy`   — the clipboard. Needs a secure context; a plain-http LAN preview has no `navigator.clipboard`.
 * `select` — neither: the code is on screen in a box, select it and copy by hand. Always available.
 */
export type ShareMethod = 'share' | 'copy' | 'select'

export const SHARE_BUTTON: Record<ShareMethod, string> = {
  share: 'Send the code', copy: 'Copy the code', select: 'Select the code below',
}

/** `nav` is passed in rather than read off `window`, so this stays a pure function of its input. */
export function shareMethod(nav: Partial<Navigator> | undefined): ShareMethod {
  if (typeof nav?.share === 'function') return 'share'
  if (typeof nav?.clipboard?.writeText === 'function') return 'copy'
  return 'select'
}

/** What a share code is for, in the words of the two people using it. */
export const SHARE_TITLE = 'Send your picks to the other phone'

export interface Shared { code: string; counts: Counts; summary: string }

/** Builds the code and says, in the same breath, exactly what is in it. */
export function buildShareCode(state: SharePayload): Shared {
  const counts = countOf(state)
  return { code: encodeShare(state), counts, summary: summarise(counts) }
}

export interface Counts { favourites: number; dayChanges: number; bookings: number }

const countOf = (p: SharePayload): Counts => ({
  favourites: new Set(p.favourites).size,
  dayChanges: Object.keys(p.dayOverrides).length,
  bookings: Object.values(p.customAnchors).reduce((n, list) => n + list.length, 0),
})

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "14 favourites, 2 day changes, 1 booking" — exact counts, every time, including the zeros. */
export const summarise = (c: Counts): string => [
  plural(c.favourites, 'favourite', 'favourites'),
  plural(c.dayChanges, 'day change', 'day changes'),
  plural(c.bookings, 'booking', 'bookings'),
].join(', ')

export type ImportPreview =
  | { ok: true; payload: SharePayload; counts: Counts; summary: string; replaces: number }
  | { ok: false; error: string }

/**
 * Paste → validate → say what WILL happen. Nothing is applied here: the caller shows this and waits
 * for a confirmation. A code that does not decode changes nothing and says why.
 */
export function previewImport(text: string, replacing: readonly string[] = []): ImportPreview {
  const r = decodeShare(text)
  if (!r.ok) {
    if (r.reason === 'empty') return { ok: false, error: 'Paste the code into the box first.' }
    if (r.reason === 'version') {
      return {
        ok: false,
        error: `That code was made by a different version of the app (version ${r.found}; this phone writes version ${SHARE_VERSION}). Update both phones, then share again.`,
      }
    }
    return { ok: false, error: "That code can't be read. Copy the whole thing — it is long — and paste it again." }
  }
  const counts = countOf(r.payload)
  return { ok: true, payload: r.payload, counts, summary: summarise(counts), replaces: replacing.length }
}

/** The sentence under the confirm button: what the import does to what is already here. */
export function importWarning(replaces: number): string | null {
  if (replaces === 0) return null
  return `This replaces the ${plural(replaces, 'favourite', 'favourites')} imported last time. Your own stars are not touched.`
}

/** The standing line on the panel when a list has already been imported, or null when none has. */
export function importedLine(theirFavourites: readonly string[]): string | null {
  if (theirFavourites.length === 0) return null
  return `${plural(theirFavourites.length, 'favourite', 'favourites')} imported from the other phone. They are planned alongside yours and marked THEIRS or BOTH.`
}

const list = (xs: string[]): string => xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`

/** Is there anything for "Forget their list" to act on? Their picks, or changes that arrived with them. */
export const canForget = (theirFavourites: readonly string[], imported: ImportSlice['importedChanges']): boolean =>
  theirFavourites.length > 0 || hasImportedChanges(imported)

/**
 * The sentence under "Forget their list": what will be removed, and what will be kept because it has
 * been edited since. Built from the same `planForget` the action runs, so the promise and the deed
 * cannot disagree.
 */
export function forgetSentence(theirFavourites: readonly string[], slice: ImportSlice): string {
  const plan = planForget(slice)
  const parts: string[] = []
  const n = new Set(theirFavourites).size
  if (n > 0) parts.push(n === 1 ? 'their 1 pick' : `${n} of their picks`)
  if (plan.removed.dayChanges > 0) parts.push(plural(plan.removed.dayChanges, 'day change', 'day changes'))
  if (plan.removed.bookings > 0) parts.push(plural(plan.removed.bookings, 'booking', 'bookings'))
  const out = [parts.length ? `Forgets ${list(parts)}.` : 'Forgets nothing that is still here.']
  if (plan.kept.length > 0) {
    const what = plan.kept.map(k => k.kind === 'change' ? `the ${dayMonth(k.date)} change` : `the ${k.label} booking on ${dayMonth(k.date)}`)
    out.push(`Keeps ${list(what)}, which you have edited since.`)
  }
  out.push('Your own stars are not touched.')
  return out.join(' ')
}
