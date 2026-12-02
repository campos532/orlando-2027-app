import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { parkById } from '../data/parks'

type Api = typeof import('./themeparks')
let api: Api
const fetchMock = vi.fn()
const TPW = parkById('usf').tpwId

const json = (body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: init.status ?? 200, headers: init.headers }))

const LIVE = {
  liveData: [
    { id: 'r1', name: 'Ride 1', entityType: 'ATTRACTION', status: 'OPERATING', queue: { STANDBY: { waitTime: 35 } } },
    { id: 'r2', name: 'Ride 2', entityType: 'ATTRACTION', status: 'CLOSED' },
    { id: 's1', name: 'Show 1', entityType: 'SHOW', status: 'OPERATING', showtimes: [
      { type: 'Performance Time', startTime: '2027-06-10T11:00:00-04:00', endTime: '2027-06-10T11:30:00-04:00' },
      { type: 'Performance Time', startTime: '2027-06-10T14:00:00-04:00' },
    ] },
  ],
}

beforeEach(async () => {
  localStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-01T12:00:00Z'))
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.resetModules()
  api = await import('./themeparks')
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

test('fetchLive maps STANDBY waitTime and OPERATING status', async () => {
  fetchMock.mockReturnValueOnce(json(LIVE))
  const { waits } = await api.fetchLive('usf')
  expect(fetchMock).toHaveBeenCalledWith(`https://api.themeparks.wiki/v1/entity/${TPW}/live`, expect.objectContaining({ signal: expect.any(AbortSignal) }))
  expect(waits.map(w => [w.attractionId, w.waitMinutes, w.isOpen])).toEqual([['r1', 35, true], ['r2', null, false]])
})

test('fetchLive normalises missing or malformed waits to null, never undefined', async () => {
  const bad = (id: string, queue: unknown) => ({ id, name: id, entityType: 'ATTRACTION', status: 'OPERATING', queue })
  fetchMock.mockReturnValueOnce(json({ liveData: [
    bad('noqueue', undefined), bad('nostandby', {}), bad('nowait', { STANDBY: {} }),
    bad('nullwait', { STANDBY: { waitTime: null } }), bad('strwait', { STANDBY: { waitTime: '20' } }),
    bad('negwait', { STANDBY: { waitTime: -5 } }), bad('queuestr', 'x'), bad('zero', { STANDBY: { waitTime: 0 } }),
    { id: 'nostatus', name: 'n', entityType: 'ATTRACTION' },
  ] }))
  const { waits } = await api.fetchLive('usf')
  expect(waits).toHaveLength(9)
  for (const w of waits) {
    expect(w.waitMinutes === null || typeof w.waitMinutes === 'number').toBe(true)
    expect(typeof w.isOpen).toBe('boolean')
    expect(Number.isNaN(Date.parse(w.updatedAt))).toBe(false)
  }
  expect(waits.map(w => w.waitMinutes)).toEqual([null, null, null, null, null, null, null, 0, null])
})

test('fetchLive maps showtimes to Showtime[]', async () => {
  fetchMock.mockReturnValueOnce(json(LIVE))
  const { showtimes } = await api.fetchLive('usf')
  expect(showtimes).toEqual([
    { attractionId: 's1', start: '2027-06-10T11:00:00-04:00', end: '2027-06-10T11:30:00-04:00', label: 'Show 1' },
    { attractionId: 's1', start: '2027-06-10T14:00:00-04:00', label: 'Show 1' },
  ])
  expect('end' in showtimes[1]).toBe(false)
})

test('fetchLive drops showtimes with unparseable times instead of leaking them', async () => {
  fetchMock.mockReturnValueOnce(json({ liveData: [{ id: 's', name: 'S', entityType: 'SHOW', showtimes: [
    { startTime: 'soon' }, { startTime: 5 }, {}, { startTime: '2027-06-10T11:00:00-04:00', endTime: 'later' }] }] }))
  const { showtimes } = await api.fetchLive('usf')
  expect(showtimes).toEqual([{ attractionId: 's', start: '2027-06-10T11:00:00-04:00', label: 'S' }])
})

test('fetchLive serves stale cache when the network fails', async () => {
  fetchMock.mockReturnValueOnce(json(LIVE))
  const first = await api.fetchLive('usf')
  vi.advanceTimersByTime(121_000)
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  expect(await api.fetchLive('usf')).toEqual({ ...first, stale: true })
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('fetchLive serves the persisted cache after a reload while offline', async () => {
  fetchMock.mockReturnValueOnce(json(LIVE))
  const first = await api.fetchLive('usf')
  vi.advanceTimersByTime(3_600_000)
  vi.resetModules()
  api = await import('./themeparks')
  fetchMock.mockRejectedValueOnce(new TypeError('offline'))
  expect(await api.fetchLive('usf')).toEqual({ ...first, stale: true })
})

test('fetchLive rethrows when the network fails and nothing is cached', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await expect(api.fetchLive('usf')).rejects.toThrow('Failed to fetch')
})

test('a malformed body counts as a failure and does not overwrite the good cache', async () => {
  fetchMock.mockReturnValueOnce(json(LIVE))
  const first = await api.fetchLive('usf')
  vi.advanceTimersByTime(121_000)
  fetchMock.mockReturnValueOnce(json({ nope: true }))
  expect(await api.fetchLive('usf')).toEqual({ ...first, stale: true })
})

test('fetchLive does not re-request within 2 minutes', async () => {
  fetchMock.mockReturnValue(json(LIVE))
  await api.fetchLive('usf')
  vi.advanceTimersByTime(119_000)
  await api.fetchLive('usf')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(2_000)
  fetchMock.mockReturnValue(json(LIVE))
  await api.fetchLive('usf')
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('the 2-minute interval holds even when storage is unavailable', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('private mode') })
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('private mode') })
  fetchMock.mockReturnValue(json(LIVE))
  await api.fetchLive('usf')
  await api.fetchLive('usf')
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('a failed request is not retried within 2 minutes', async () => {
  fetchMock.mockRejectedValue(new TypeError('offline'))
  await expect(api.fetchLive('usf')).rejects.toThrow()
  await expect(api.fetchLive('usf')).rejects.toThrow()
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('concurrent callers share one request', async () => {
  fetchMock.mockReturnValue(json(LIVE))
  await Promise.all([api.fetchLive('usf'), api.fetchLive('usf')])
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('each park has its own interval', async () => {
  fetchMock.mockImplementation(() => json(LIVE))
  await api.fetchLive('usf')
  await api.fetchLive('ioa')
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('a 429 backs off and serves cache rather than throwing', async () => {
  fetchMock.mockReturnValueOnce(json(LIVE))
  const first = await api.fetchLive('usf')
  vi.advanceTimersByTime(121_000)
  fetchMock.mockReturnValueOnce(json({}, { status: 429 }))
  expect(await api.fetchLive('usf')).toEqual({ ...first, stale: true })
  expect(fetchMock).toHaveBeenCalledTimes(2)
  // still inside the back-off window: no request
  vi.advanceTimersByTime(119_000)
  expect(await api.fetchLive('usf')).toEqual({ ...first, stale: true })
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('429 back-off grows exponentially and Retry-After is honoured', async () => {
  fetchMock.mockReturnValueOnce(json(LIVE))
  await api.fetchLive('usf')
  vi.advanceTimersByTime(121_000)
  fetchMock.mockReturnValueOnce(json({}, { status: 429 }))
  await api.fetchLive('usf') // strike 1: 120s
  vi.advanceTimersByTime(121_000)
  fetchMock.mockReturnValueOnce(json({}, { status: 429 }))
  await api.fetchLive('usf') // strike 2: 240s
  expect(fetchMock).toHaveBeenCalledTimes(3)
  vi.advanceTimersByTime(239_000)
  await api.fetchLive('usf')
  expect(fetchMock).toHaveBeenCalledTimes(3)
  vi.advanceTimersByTime(2_000)
  fetchMock.mockReturnValueOnce(json({}, { status: 429, headers: { 'Retry-After': '900' } }))
  await api.fetchLive('usf') // strike 3: max(480s, 900s)
  vi.advanceTimersByTime(899_000)
  await api.fetchLive('usf')
  expect(fetchMock).toHaveBeenCalledTimes(4)
  vi.advanceTimersByTime(2_000)
  fetchMock.mockReturnValueOnce(json(LIVE))
  await api.fetchLive('usf')
  expect(fetchMock).toHaveBeenCalledTimes(5)
})

test('a 429 with nothing cached rethrows', async () => {
  fetchMock.mockReturnValueOnce(json({}, { status: 429 }))
  await expect(api.fetchLive('usf')).rejects.toThrow('429')
})

test('an exhausted RateLimit header pauses every endpoint until the reset', async () => {
  fetchMock.mockReturnValueOnce(json(LIVE, { headers: { 'RateLimit-Remaining': '0', 'RateLimit-Reset': '300' } }))
  await api.fetchLive('usf')
  fetchMock.mockReturnValue(json({ children: [] }))
  await expect(api.fetchChildren('ioa')).rejects.toThrow(/rate limit/)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(301_000)
  await api.fetchChildren('ioa')
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('fetchChildren maps entities and drops those without usable coordinates', async () => {
  const c = (id: string, location: unknown, entityType = 'ATTRACTION') => ({ id, name: `N${id}`, entityType, location })
  fetchMock.mockReturnValueOnce(json({ children: [
    c('a', { latitude: 28.47, longitude: -81.47 }),
    c('b', { latitude: 28.4, longitude: -81.4 }, 'SHOW'),
    c('noloc', undefined), c('strloc', { latitude: '28.4', longitude: '-81.4' }),
    c('nulllat', { latitude: null, longitude: -81 }), c('range', { latitude: 128, longitude: 0 }),
    c('weird', { latitude: 28, longitude: -81 }, 'PARK'),
    { name: 'noid', entityType: 'ATTRACTION', location: { latitude: 1, longitude: 1 } },
  ] }))
  const out = await api.fetchChildren('epic')
  expect(out).toEqual([
    { id: 'a', parkId: 'epic', name: 'Na', kind: 'ATTRACTION', lat: 28.47, lon: -81.47 },
    { id: 'b', parkId: 'epic', name: 'Nb', kind: 'SHOW', lat: 28.4, lon: -81.4 },
  ])
})

test('fetchChildren keeps a land when the API gives one, and omits the key when it does not', async () => {
  const loc = { latitude: 28.47, longitude: -81.47 }
  fetchMock.mockReturnValueOnce(json({ children: [
    { id: 'a', name: 'A', entityType: 'ATTRACTION', location: loc, land: 'Super Nintendo World' },
    { id: 'b', name: 'B', entityType: 'ATTRACTION', location: loc, land: 7 },
  ] }))
  const out = await api.fetchChildren('epic')
  expect(out.map(x => x.land)).toEqual(['Super Nintendo World', undefined])
  expect('land' in out[1]).toBe(false)
})

const day = (date: string, type: string, o: string, c: string) =>
  ({ date, type, openingTime: `${date}T${o}:00-04:00`, closingTime: `${date}T${c}:00-04:00` })

test('fetchSchedule prefers OPERATING and exposes EXTRA_HOURS as earlyEntryOpening', async () => {
  fetchMock.mockReturnValueOnce(json({ schedule: [
    day('2027-06-10', 'EXTRA_HOURS', '07:00', '09:00'),
    day('2027-06-10', 'OPERATING', '09:00', '21:00'),
    day('2027-06-11', 'OPERATING', '09:00', '20:00'),
  ] }))
  expect(await api.fetchSchedule('usf', '2027-06-10')).toEqual({
    date: '2027-06-10', opening: '2027-06-10T09:00:00-04:00', closing: '2027-06-10T21:00:00-04:00',
    earlyEntryOpening: '2027-06-10T07:00:00-04:00',
  })
  const other = await api.fetchSchedule('usf', '2027-06-11')
  expect(other).toEqual({ date: '2027-06-11', opening: '2027-06-11T09:00:00-04:00', closing: '2027-06-11T20:00:00-04:00' })
  expect('earlyEntryOpening' in other!).toBe(false)
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('fetchSchedule does not treat evening EXTRA_HOURS as early entry', async () => {
  fetchMock.mockReturnValueOnce(json({ schedule: [
    day('2027-06-10', 'OPERATING', '09:00', '21:00'), day('2027-06-10', 'EXTRA_HOURS', '21:00', '23:00'),
  ] }))
  const h = await api.fetchSchedule('usf', '2027-06-10')
  expect(h?.earlyEntryOpening).toBeUndefined()
})

test('fetchSchedule returns null for a date the API has not published', async () => {
  fetchMock.mockReturnValueOnce(json({ schedule: [day('2026-12-02', 'OPERATING', '09:00', '21:00')] }))
  expect(await api.fetchSchedule('usf', '2027-06-10')).toBeNull()
  fetchMock.mockReturnValueOnce(json({ schedule: [] }))
  expect(await api.fetchSchedule('ioa', '2027-06-10')).toBeNull()
})

test('fetchSchedule returns null when only EXTRA_HOURS exists, or times are mangled', async () => {
  fetchMock.mockReturnValueOnce(json({ schedule: [
    day('2027-06-10', 'EXTRA_HOURS', '07:00', '09:00'),
    { date: '2027-06-11', type: 'OPERATING', openingTime: 'nine', closingTime: '2027-06-11T21:00:00-04:00' },
    { date: '2027-06-12', type: 'OPERATING', openingTime: '2027-06-12T21:00:00-04:00', closingTime: '2027-06-12T09:00:00-04:00' },
  ] }))
  expect(await api.fetchSchedule('usf', '2027-06-10')).toBeNull()
  expect(await api.fetchSchedule('usf', '2027-06-11')).toBeNull()
  expect(await api.fetchSchedule('usf', '2027-06-12')).toBeNull()
})

test('fetchSchedule serves stale schedule on failure', async () => {
  fetchMock.mockReturnValueOnce(json({ schedule: [day('2027-06-10', 'OPERATING', '09:00', '21:00')] }))
  const first = await api.fetchSchedule('usf', '2027-06-10')
  vi.advanceTimersByTime(2 * 3_600_000)
  fetchMock.mockRejectedValueOnce(new TypeError('offline'))
  expect(await api.fetchSchedule('usf', '2027-06-10')).toEqual(first)
})

// ---- fix round ----

test('a hung request times out and serves the cached value', async () => {
  fetchMock.mockReturnValueOnce(json(LIVE))
  const first = await api.fetchLive('usf')
  vi.advanceTimersByTime(121_000)
  fetchMock.mockImplementationOnce(() => new Promise(() => {})) // never settles, ignores the signal
  const p = api.fetchLive('usf')
  await vi.advanceTimersByTimeAsync(10_000)
  expect(await p).toEqual({ ...first, stale: true })
})

test('a hung request with nothing cached rejects, and the signal is aborted', async () => {
  let signal: AbortSignal | undefined
  fetchMock.mockImplementationOnce((_u: string, init?: RequestInit) => { signal = init?.signal ?? undefined; return new Promise(() => {}) })
  const p = api.fetchLive('usf').catch(e => e)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(String(await p)).toMatch(/timed out/)
  expect(signal?.aborted).toBe(true)
})

test('fetchLive reports fetchedAt and stale=false for a fresh response, stale=true from cache', async () => {
  fetchMock.mockReturnValueOnce(json(LIVE))
  const fresh = await api.fetchLive('usf')
  expect(fresh.stale).toBe(false)
  expect(fresh.fetchedAt).toBe('2026-12-01T12:00:00.000Z')
  vi.advanceTimersByTime(300_000)
  fetchMock.mockRejectedValueOnce(new TypeError('offline'))
  const old = await api.fetchLive('usf')
  expect(old.stale).toBe(true)
  expect(old.fetchedAt).toBe('2026-12-01T12:00:00.000Z')
})

test('persisted data of the wrong shape is discarded, never returned', async () => {
  const far = Date.now() + 1e9
  const poison = async (v: unknown) => {
    localStorage.clear()
    fetchMock.mockReset()
    vi.resetModules()
    api = await import('./themeparks')
    for (const k of ['live', 'schedule']) {
      for (const prefix of ['tpw:', 'tpw:v1:', 'tpw:v2:']) {
        localStorage.setItem(`${prefix}${k}:${TPW}`, JSON.stringify({ v, exp: far }))
      }
    }
  }
  for (const v of [null, { at: 1, data: null }, { at: Date.now(), data: {} }, { at: Date.now(), raw: null },
    { at: Date.now(), raw: { liveData: 5, schedule: 5 } }, { at: Date.now(), raw: { nope: 1 } }, 'junk']) {
    await poison(v)
    fetchMock.mockRejectedValue(new TypeError('offline'))
    await expect(api.fetchLive('usf')).rejects.toThrow('offline')
    await expect(api.fetchSchedule('usf', '2027-06-10')).rejects.toThrow()
  }
  await poison({ at: Date.now(), data: null })
  fetchMock.mockReturnValue(json(LIVE))
  expect((await api.fetchLive('usf')).waits).toHaveLength(2)
})

test('well-formed persisted data written by this build is still served offline', async () => {
  fetchMock.mockReturnValueOnce(json(LIVE))
  await api.fetchLive('usf')
  vi.resetModules()
  api = await import('./themeparks')
  vi.advanceTimersByTime(3_600_000)
  fetchMock.mockRejectedValueOnce(new TypeError('offline'))
  const r = await api.fetchLive('usf')
  expect(r.stale).toBe(true)
  expect(r.waits).toHaveLength(2)
})

test('only ATTRACTION entities become waits', async () => {
  fetchMock.mockReturnValueOnce(json({ liveData: [
    { id: 'a', name: 'A', entityType: 'ATTRACTION', status: 'OPERATING' },
    { id: 'p', name: 'P', entityType: 'PARK', status: 'OPERATING' },
    { id: 'm', name: 'M', status: 'OPERATING' },
    { id: 'r', name: 'R', entityType: 'RESTAURANT', status: 'OPERATING' },
  ] }))
  expect((await api.fetchLive('usf')).waits.map(w => w.attractionId)).toEqual(['a'])
})

test('a synchronous fetch throw does not wedge the endpoint', async () => {
  fetchMock.mockImplementationOnce(() => { throw new TypeError('sync boom') })
  await expect(api.fetchLive('usf')).rejects.toThrow('sync boom')
  vi.advanceTimersByTime(121_000)
  fetchMock.mockReturnValueOnce(json(LIVE))
  expect((await api.fetchLive('usf')).waits).toHaveLength(2)
})

test('entries under unversioned or older key prefixes are ignored even when well-formed', async () => {
  const raw = LIVE
  for (const prefix of ['tpw:', 'tpw:v1:']) {
    localStorage.setItem(`${prefix}live:${TPW}`, JSON.stringify({ v: { at: Date.now(), raw }, exp: Date.now() + 1e9 }))
  }
  fetchMock.mockRejectedValue(new TypeError('offline'))
  await expect(api.fetchLive('usf')).rejects.toThrow('offline')
})
