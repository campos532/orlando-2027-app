import { test, expect } from 'vitest'
import parks from './parks.json'
import { collectOnce } from './collect.mjs'

const idToSlug = Object.fromEntries(parks.map((p) => [p.tpwId, p.slug]))

// Builds a fetch stand-in keyed by park slug. A value of Error makes that park fail.
function fakeFetch(bySlug, calls = []) {
  return async (url) => {
    calls.push(url)
    const id = /\/entity\/([^/]+)\/live$/.exec(url)?.[1]
    const slug = idToSlug[id]
    const body = bySlug[slug]
    if (body instanceof Error) throw body
    if (!body) return { ok: false, status: 404, json: async () => ({}) }
    return { ok: true, status: 200, json: async () => body }
  }
}

const NOW = new Date('2026-12-01T15:00:00Z')
const fast = { gapMs: 0, retryDelaysMs: [0, 0, 0] }

test('collectOnce emits one NDJSON line per attraction with a live entry', async () => {
  const fake = fakeFetch({
    epic: {
      liveData: [
        { id: 'a1', entityType: 'ATTRACTION', status: 'OPERATING', queue: { STANDBY: { waitTime: 25 } } },
        { id: 'a2', entityType: 'ATTRACTION', status: 'CLOSED', queue: { STANDBY: { waitTime: null } } },
        { id: 's1', entityType: 'SHOW', status: 'OPERATING' },
      ],
    },
  })
  const out = await collectOnce(fake, NOW, fast)
  expect(out.epic).toEqual([
    '{"t":"2026-12-01T15:00:00.000Z","r":"a1","w":25,"o":true}',
    '{"t":"2026-12-01T15:00:00.000Z","r":"a2","w":null,"o":false}',
  ])
})

test('collectOnce skips parks marked collect:false', async () => {
  const calls = []
  const out = await collectOnce(fakeFetch({}, calls), NOW, fast)
  expect(out['discovery-cove']).toBeUndefined()
  expect(calls.some((u) => u.includes('91f5c7f3-373b-42e1-9f24-f769e4a3f7da'))).toBe(false)
  expect(calls).toHaveLength(parks.filter((p) => p.collect !== false).length)
})

test('collectOnce survives one park failing and still returns the others', async () => {
  const fake = fakeFetch({
    usf: new Error('network down'),
    epcot: { liveData: [{ id: 'e1', entityType: 'ATTRACTION', status: 'OPERATING', queue: { STANDBY: { waitTime: 5 } } }] },
  })
  const out = await collectOnce(fake, NOW, fast)
  expect(out.usf).toBeUndefined()
  expect(out.epcot).toEqual(['{"t":"2026-12-01T15:00:00.000Z","r":"e1","w":5,"o":true}'])
})

test('collectOnce treats OPERATING with no standby queue as open with null wait', async () => {
  const fake = fakeFetch({
    ioa: { liveData: [{ id: 'x', entityType: 'ATTRACTION', status: 'OPERATING' }] },
  })
  const out = await collectOnce(fake, NOW, fast)
  expect(out.ioa).toEqual(['{"t":"2026-12-01T15:00:00.000Z","r":"x","w":null,"o":true}'])
})

test('collectOnce retries a 429 and succeeds on the third attempt', async () => {
  let epicCalls = 0
  const ok = { liveData: [{ id: 'r1', entityType: 'ATTRACTION', status: 'OPERATING', queue: { STANDBY: { waitTime: 7 } } }] }
  const fetchImpl = async (url) => {
    if (!url.includes('12dbb85b-265f-44e6-bccf-f1faa17211fc')) return { ok: false, status: 404, json: async () => ({}) }
    epicCalls++
    if (epicCalls <= 2) return { ok: false, status: 429, json: async () => ({}) }
    return { ok: true, status: 200, json: async () => ok }
  }
  const out = await collectOnce(fetchImpl, NOW, fast)
  expect(epicCalls).toBe(3)
  expect(out.epic).toEqual(['{"t":"2026-12-01T15:00:00.000Z","r":"r1","w":7,"o":true}'])
})

test('collectOnce gives up on a park that keeps returning 429', async () => {
  let epicCalls = 0
  const fetchImpl = async (url) => {
    if (url.includes('12dbb85b-265f-44e6-bccf-f1faa17211fc')) epicCalls++
    return { ok: false, status: 429, json: async () => ({}) }
  }
  const out = await collectOnce(fetchImpl, NOW, fast)
  expect(epicCalls).toBe(4)
  expect(out.epic).toBeUndefined()
})

test('a huge Retry-After is capped: the job runs every 30 minutes and a longer sleep is a lost tick', async () => {
  const slept = []
  const realSetTimeout = globalThis.setTimeout
  globalThis.setTimeout = (fn, ms) => { slept.push(ms); return realSetTimeout(fn, 0) }
  try {
    let calls = 0
    const fetchImpl = async () => {
      calls += 1
      if (calls === 1) return { status: 429, headers: { get: () => '3600' }, ok: false }
      return { ok: true, status: 200, json: async () => ({ liveData: [] }) }
    }
    await collectOnce(fetchImpl, new Date('2027-01-01T00:00:00Z'), { gapMs: 0, retryDelaysMs: [2000] })
    expect(slept.some(ms => ms === 3600 * 1000)).toBe(false)
    expect(slept).toContain(60_000)
  } finally {
    globalThis.setTimeout = realSetTimeout
  }
})
