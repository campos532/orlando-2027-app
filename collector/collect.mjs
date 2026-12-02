// Standalone wait-time collector. Node 20, zero dependencies, no build step.
// parks.json intentionally duplicates src/data/parks.ts so this runs on bare Node.
import { readFileSync, mkdirSync, appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const API = 'https://api.themeparks.wiki/v1'
const GAP_MS = 2000
const RETRY_DELAYS_MS = [2000, 4000, 8000]
/** However long the server asks us to wait, this job runs every 30 minutes: a longer sleep is a lost tick. */
const MAX_RETRY_AFTER_MS = 60_000
const LOOP_MS = 15 * 60 * 1000
const here = path.dirname(fileURLToPath(import.meta.url))
const parks = JSON.parse(readFileSync(path.join(here, 'parks.json'), 'utf8'))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** GET with exponential back-off on 429 (honours Retry-After). Returns the final response. */
async function fetchWithBackoff(fetchImpl, url, delaysMs) {
  let res = await fetchImpl(url)
  for (const delay of delaysMs) {
    if (res.status !== 429) break
    const retryAfter = Number(res.headers?.get?.('retry-after'))
    const asked = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : delay
    await sleep(Math.min(asked, MAX_RETRY_AFTER_MS))
    res = await fetchImpl(url)
  }
  return res
}

/** Fetch every collectable park sequentially; returns { slug: ndjsonLines[] }. */
export async function collectOnce(fetchImpl, now, { gapMs = GAP_MS, retryDelaysMs = RETRY_DELAYS_MS } = {}) {
  const out = {}
  const t = now.toISOString()
  let first = true
  for (const park of parks) {
    if (park.collect === false) continue
    if (!first) await sleep(gapMs)
    first = false
    try {
      const res = await fetchWithBackoff(fetchImpl, `${API}/entity/${park.tpwId}/live`, retryDelaysMs)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      out[park.slug] = (body.liveData ?? [])
        .filter((e) => e.entityType === 'ATTRACTION')
        .map((e) =>
          JSON.stringify({
            t,
            r: e.id,
            w: e.queue?.STANDBY?.waitTime ?? null,
            o: e.status === 'OPERATING',
          }),
        )
    } catch (err) {
      console.error(`[collect] ${park.slug} failed: ${err.message}`)
    }
  }
  return out
}

function writeLines(out, now, root) {
  const month = now.toISOString().slice(0, 7)
  for (const [slug, lines] of Object.entries(out)) {
    if (!lines.length) continue
    const dir = path.join(root, 'data', 'waits', slug)
    mkdirSync(dir, { recursive: true })
    appendFileSync(path.join(dir, `${month}.ndjson`), lines.join('\n') + '\n')
  }
}

async function run() {
  const now = new Date()
  const out = await collectOnce(globalThis.fetch, now)
  writeLines(out, now, path.resolve(here, '..'))
  const total = Object.values(out).reduce((n, l) => n + l.length, 0)
  console.log(`[collect] ${now.toISOString()} wrote ${total} lines across ${Object.keys(out).length} parks`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--loop')) {
    for (;;) {
      await run().catch((e) => console.error('[collect] run failed:', e))
      await sleep(LOOP_MS)
    }
  } else {
    await run()
  }
}
