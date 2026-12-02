// Aggregates raw collector NDJSON into per-attraction, per-park-local-hour average waits.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, '..')

function localHourFn(timezone) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric', hour12: false })
  // Some Intl implementations render midnight as '24'; bucket it as 0.
  return (date) => Number(fmt.format(date)) % 24
}

/** An hour bucket backed by fewer samples than this is written as null, so the
 * consumer falls through to its fallback tier instead of trusting a thin "usually". */
export const MIN_SAMPLES_PER_HOUR = 3

/** @returns {Record<string, {hours: Array<number|null>, samples: number}>} */
export function aggregate(lines, timezone) {
  const localHour = localHourFn(timezone)
  const acc = new Map() // id -> { sums: number[24], counts: number[24] }
  for (const line of lines) {
    if (!line.trim()) continue
    let rec
    try { rec = JSON.parse(line) } catch { continue }
    // A line that parses to literal null (or to a number, or a string) is valid JSON and not a record:
    // reading rec.o off it throws, and one such line would abort the whole six-month aggregation.
    if (rec === null || typeof rec !== 'object') continue
    if (rec.o !== true || typeof rec.w !== 'number') continue
    const date = new Date(rec.t)
    if (Number.isNaN(date.getTime())) continue
    let a = acc.get(rec.r)
    if (!a) acc.set(rec.r, (a = { sums: Array(24).fill(0), counts: Array(24).fill(0) }))
    const h = localHour(date)
    a.sums[h] += rec.w
    a.counts[h] += 1
  }
  const out = {}
  for (const [id, { sums, counts }] of acc) {
    out[id] = {
      hours: sums.map((s, h) => (counts[h] >= MIN_SAMPLES_PER_HOUR ? Math.round(s / counts[h]) : null)),
      samples: counts.reduce((x, y) => x + y, 0),
    }
  }
  return out
}

/**
 * What the aggregate actually amounts to, so it can be said out loud in the app.
 *
 * `samples` is every reading that went in. `hoursFilled` is how many hour buckets came out with a
 * number in them — the figure that matters, because a bucket backed by fewer than MIN_SAMPLES_PER_HOUR
 * readings is written as null and the app falls through to its 30-minute shrug. A collector that died
 * in February and one that ran perfectly produce builds that look identical without these two numbers.
 */
export function summarise(attractions) {
  let samples = 0
  let hoursFilled = 0
  for (const v of Object.values(attractions)) {
    samples += v.samples
    hoursFilled += v.hours.filter((h) => h !== null).length
  }
  return { rides: Object.keys(attractions).length, samples, hoursFilled }
}

export function aggregateAll(waitsDir = path.join(root, 'data', 'waits')) {
  const parks = JSON.parse(readFileSync(path.join(here, 'parks.json'), 'utf8'))
  const result = {}
  for (const park of parks) {
    const dir = path.join(waitsDir, park.slug)
    if (!existsSync(dir)) continue
    const lines = readdirSync(dir)
      .filter((f) => f.endsWith('.ndjson'))
      .sort()
      .flatMap((f) => readFileSync(path.join(dir, f), 'utf8').split('\n'))
    Object.assign(result, aggregate(lines, park.timezone))
  }
  return result
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outFile = path.join(root, 'src', 'data', 'wait-averages.json')
  mkdirSync(path.dirname(outFile), { recursive: true })
  const attractions = aggregateAll()
  const summary = summarise(attractions)
  // generatedAt is the whole point of the wrapper: it is what makes a dead collector visible in a
  // build. If it stops advancing, the app says so on the trip screen instead of quietly shrugging.
  const file = { generatedAt: new Date().toISOString(), ...summary, attractions }
  writeFileSync(outFile, JSON.stringify(file, null, 2) + '\n')
  console.log(`wrote ${outFile}: ${summary.rides} rides, ${summary.samples} samples, ${summary.hoursFilled} hour buckets`)
}
