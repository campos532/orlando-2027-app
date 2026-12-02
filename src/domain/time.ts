// Park-local time helpers. Phones sit on Europe/Lisbon, parks on America/New_York,
// the collector writes UTC. Everything shown or entered goes through these four
// functions; never use host-local Date getters or a bare toLocaleTimeString().
// Intentionally duplicates the collector's bucketing (collector/aggregate.mjs).

interface WallClock {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatterFor(tz: string): Intl.DateTimeFormat {
  let fmt = formatters.get(tz)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    formatters.set(tz, fmt)
  }
  return fmt
}

function wallClock(ms: number, tz: string): WallClock {
  const out: Record<string, number> = {}
  for (const p of formatterFor(tz).formatToParts(new Date(ms))) {
    if (p.type !== 'literal') out[p.type] = Number(p.value)
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    // Some Intl implementations still emit '24' for midnight.
    hour: out.hour % 24,
    minute: out.minute,
  }
}

// Require an explicit Z or offset: offset-less strings parse as host-local and
// would silently reintroduce the device-timezone skew this module exists to stop.
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/

export function toMs(iso: string): number {
  if (!ISO_INSTANT.test(iso)) {
    throw new RangeError(`ISO instant needs a Z or UTC offset: ${iso}`)
  }
  const ms = new Date(iso).getTime()
  if (Number.isNaN(ms)) throw new RangeError(`Invalid ISO instant: ${iso}`)
  return ms
}

const pad = (n: number) => String(n).padStart(2, '0')

export function parkHour(iso: string, tz: string): number {
  return wallClock(toMs(iso), tz).hour
}

export function parkTimeLabel(iso: string, tz: string): string {
  const w = wallClock(toMs(iso), tz)
  return `${pad(w.hour)}:${pad(w.minute)}`
}

export function parkDate(iso: string, tz: string): string {
  const w = wallClock(toMs(iso), tz)
  return `${w.year}-${pad(w.month)}-${pad(w.day)}`
}

/** Instant (ISO, UTC) at which the clock in `tz` reads `date` `hhmm`. */
export function atParkTime(date: string, hhmm: string, tz: string): string {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  const t = /^(\d{2}):(\d{2})$/.exec(hhmm)
  if (!d || !t) throw new RangeError(`Invalid park time: ${date} ${hhmm}`)
  const wantedAsUtc = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2])
  // Date.UTC rolls out-of-range fields over (02-31 -> 03-03, 25:99 -> next day); reject instead.
  const back = new Date(wantedAsUtc)
  if (
    back.getUTCFullYear() !== +d[1] || back.getUTCMonth() !== +d[2] - 1 ||
    back.getUTCDate() !== +d[3] || back.getUTCHours() !== +t[1] || back.getUTCMinutes() !== +t[2]
  ) {
    throw new RangeError(`Out-of-range park time: ${date} ${hhmm}`)
  }
  // Treat the wall time as UTC, measure how far the zone's wall clock is from it
  // at that guess, and correct. A second pass settles offsets that change in between.
  let ms = wantedAsUtc
  for (let i = 0; i < 2; i++) {
    const w = wallClock(ms, tz)
    const shownAsUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute)
    ms -= shownAsUtc - wantedAsUtc
  }
  return new Date(ms).toISOString()
}
