// What the browse screen shows for one park: kinds in a fixed order, items alphabetical, show and meet times
// park-local. There is no land grouping: the API's children carry no land. All decisions live here so the component only draws them.
import { parkTimeLabel, toMs } from '../domain/time'
import type { Attraction, Showtime } from '../domain/types'
import { markFor, nameWithMark, wantsFrom, type Mark } from './attribution'
import { ageMs, LIVE_MAX_AGE_MINUTES, MS_PER_MINUTE } from './buildFace'
import { ageLabel } from './freshness'

/** Character meets arrive from the API as SHOW entities; the name is the only tell. */
const MEET_NAME = /^meet |encounter|character zone/i
export const isCharacterMeet = (a: Attraction): boolean => a.kind === 'SHOW' && MEET_NAME.test(a.name.trim())

export type SectionKey = 'ATTRACTION' | 'MEET' | 'SHOW' | 'RESTAURANT'
const SECTIONS: { key: SectionKey; heading: string }[] = [
  { key: 'ATTRACTION', heading: 'Rides' }, { key: 'MEET', heading: 'Character meets' },
  { key: 'SHOW', heading: 'Shows' }, { key: 'RESTAURANT', heading: 'Restaurants' },
]
const sectionOf = (a: Attraction): SectionKey => isCharacterMeet(a) ? 'MEET' : a.kind

/**
 * `favourite` is the OWNER's own star and nothing else: the star button toggles that one list, so what
 * it draws must be that one list. `mark` is who wants it — null when no list has been imported, when
 * every row would read YOURS and the column would be noise.
 */
export interface BrowseItem {
  id: string; name: string; favourite: boolean; mark: Mark | null; times: string[]
  /**
   * What the row is called to a screen reader: the name and whose pick it is ("E.T. Adventure, their
   * pick"). Attribution is part of what the thing is. Whether the OWNER has starred it is the toggle's
   * state, carried by aria-pressed on the button, not repeated here.
   */
  label: string
}
export interface BrowseSection { key: SectionKey; heading: string; items: BrowseItem[] }

export interface BrowseInput {
  catalogue: Attraction[]
  /** The owner's own stars. */
  favourites: string[]
  /** The imported list, if a share code has been imported. */
  theirFavourites?: string[]
  live: { showtimes: Showtime[]; fetchedAt: string; stale?: boolean } | undefined
  liveFailed: boolean
  nowMs: number
  tz: string
}
export interface Browse {
  sections: BrowseSection[]
  /** The owner's own stars in this park. Unchanged in meaning by the import. */
  favouriteCount: number
  /** The sub-head, written here rather than in the painter: with an import it has to name three numbers. */
  favouritesLine: string
  timesHidden: boolean
  status: string
}

const byName = (a: string, b: string) => a.localeCompare(b)

function timesFor(id: string, showtimes: Showtime[], tz: string): string[] {
  const at: { ms: number; label: string }[] = []
  for (const s of showtimes) {
    if (s.attractionId !== id) continue
    try { at.push({ ms: toMs(s.start), label: parkTimeLabel(s.start, tz) }) } catch { /* a malformed instant is dropped, not fatal */ }
  }
  at.sort((x, y) => x.ms - y.ms)
  return [...new Set(at.map(t => t.label))]
}

export function buildBrowse(i: BrowseInput): Browse {
  const age = i.live ? ageMs(i.live.fetchedAt, i.nowMs) : null
  const timesHidden = age !== null && age > LIVE_MAX_AGE_MINUTES * MS_PER_MINUTE
  const showtimes = i.live && !timesHidden ? i.live.showtimes : []
  const whose = wantsFrom(i.favourites, i.theirFavourites)
  // The star draws the owner's own list; the planner (and so this screen's counts) uses the union.
  const favs = whose.mine

  const sections: BrowseSection[] = []
  for (const { key, heading } of SECTIONS) {
    const inSection = i.catalogue.filter(a => sectionOf(a) === key)
    if (inSection.length === 0) continue
    const items = inSection.sort((x, y) => byName(x.name, y.name)).map(a => ({
      id: a.id, name: a.name, favourite: favs.has(a.id), mark: markFor(a.id, whose),
      label: nameWithMark(a.name, markFor(a.id, whose)),
      times: key === 'MEET' || key === 'SHOW' ? timesFor(a.id, showtimes, i.tz) : [],
    }))
    sections.push({ key, heading, items })
  }

  let status: string
  if (!i.live) status = i.liveFailed ? 'Live show times unavailable.' : 'Checking live show times…'
  else if (timesHidden) status = `Show times too old to show. Last update ${ageLabel(age!)}.`
  else if (!i.catalogue.some(a => a.kind === 'SHOW') || i.live.showtimes.length > 0) status = `Show times as of ${ageLabel(age!)}${i.live.stale ? " (can't refresh right now)" : ''}`
  else status = `No show times posted right now. Checked ${ageLabel(age!)}.`

  const mine = i.catalogue.filter(a => favs.has(a.id)).length
  return { sections, favouriteCount: mine, favouritesLine: favouritesLine(i.catalogue, whose.mine, whose.theirs), timesHidden, status }
}

/**
 * "4 favourites here", or, once a list has been imported, the three numbers that matter: how many of
 * this park's rides the day will plan, and how that splits. Exact counts, no percentages, no colours.
 */
function favouritesLine(catalogue: Attraction[], mine: Set<string>, theirs: Set<string>): string {
  const mineHere = catalogue.filter(a => mine.has(a.id)).length
  if (theirs.size === 0) return mineHere === 1 ? '1 favourite here' : `${mineHere} favourites here`
  const both = catalogue.filter(a => mine.has(a.id) && theirs.has(a.id)).length
  const theirsHere = catalogue.filter(a => theirs.has(a.id)).length
  const planned = mineHere + theirsHere - both
  return `${planned} to plan here · ${both} both, ${mineHere - both} yours, ${theirsHere - both} theirs`
}
