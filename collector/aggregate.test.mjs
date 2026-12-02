import { test, expect } from 'vitest'
import { aggregate, MIN_SAMPLES_PER_HOUR, summarise } from './aggregate.mjs'

const TZ = 'America/New_York'

test('aggregate averages waits into park-local hour buckets', () => {
  const lines = [
    '{"t":"2026-12-01T15:00:00.000Z","r":"a1","w":20,"o":true}', // 10:00 EST
    '{"t":"2026-12-02T15:00:00.000Z","r":"a1","w":40,"o":true}',
    '{"t":"2026-12-03T15:00:00.000Z","r":"a1","w":30,"o":true}',
  ]
  const out = aggregate(lines, TZ)
  expect(out.a1.hours[10]).toBe(30)
  expect(out.a1.samples).toBe(3)
})

test('a bucket with fewer than MIN_SAMPLES_PER_HOUR samples is null; at the minimum it is averaged', () => {
  expect(MIN_SAMPLES_PER_HOUR).toBe(3)
  const at = (hourUtc, w, day) => `{"t":"2026-12-0${day}T${hourUtc}:00:00.000Z","r":"a1","w":${w},"o":true}`
  const out = aggregate([
    at('15', 10, 1), at('15', 20, 2),                 // 10:00 local, 2 samples
    at('16', 10, 1), at('16', 20, 2), at('16', 30, 3), // 11:00 local, 3 samples
  ], TZ)
  expect(out.a1.hours[10]).toBeNull()
  expect(out.a1.hours[11]).toBe(20)
  expect(out.a1.samples).toBe(5) // raw total is unchanged
})

test('aggregate ignores closed and null-wait samples', () => {
  const lines = [
    '{"t":"2026-12-01T15:00:00.000Z","r":"a1","w":20,"o":true}',
    '{"t":"2026-12-02T15:00:00.000Z","r":"a1","w":20,"o":true}',
    '{"t":"2026-12-03T15:00:00.000Z","r":"a1","w":20,"o":true}',
    '{"t":"2026-12-01T15:05:00.000Z","r":"a1","w":90,"o":false}',
    '{"t":"2026-12-01T15:10:00.000Z","r":"a1","w":null,"o":true}',
    '{"t":"2026-12-01T15:00:00.000Z","r":"closedOnly","w":null,"o":false}',
  ]
  const out = aggregate(lines, TZ)
  expect(out.a1.hours[10]).toBe(20)
  expect(out.a1.samples).toBe(3)
  expect(out.closedOnly).toBeUndefined()
})

test('aggregate leaves hours with no samples as null', () => {
  const out = aggregate([1, 2, 3].map((d) => `{"t":"2026-12-0${d}T15:00:00.000Z","r":"a1","w":20,"o":true}`), TZ)
  expect(out.a1.hours).toHaveLength(24)
  expect(out.a1.hours.filter((h) => h !== null)).toEqual([20])
  expect(out.a1.hours[9]).toBeNull()
})

test('aggregate maps local midnight to bucket 0 (not 24) and respects DST', () => {
  const out = aggregate([
    '{"t":"2026-12-01T05:00:00.000Z","r":"a1","w":10,"o":true}', // 00:00 EST
    '{"t":"2026-12-02T05:00:00.000Z","r":"a1","w":10,"o":true}',
    '{"t":"2026-07-01T04:00:00.000Z","r":"a1","w":30,"o":true}', // 00:00 EDT
    '{"t":"2026-07-02T04:00:00.000Z","r":"a1","w":30,"o":true}',
  ], TZ)
  expect(out.a1.hours[0]).toBe(20) // 4 samples
  expect(out.a1.hours[24]).toBeUndefined()
})

test('aggregate rounds the mean and skips blank or malformed lines', () => {
  const out = aggregate([
    '',
    'not json',
    '{"t":"2026-12-01T15:00:00.000Z","r":"a1","w":10,"o":true}',
    '{"t":"2026-12-01T15:01:00.000Z","r":"a1","w":11,"o":true}',
    '{"t":"2026-12-01T15:02:00.000Z","r":"a1","w":11,"o":true}',
    '{"t":"2026-12-01T15:03:00.000Z","r":"a1","w":10,"o":true}',
  ], TZ)
  expect(out.a1.hours[10]).toBe(11) // 10.5 rounds up
  expect(out.a1.samples).toBe(4)
})

test('a line that parses to literal null is skipped, not allowed to abort the aggregation', () => {
  const lines = [
    JSON.stringify({ t: '2027-01-02T15:00:00Z', r: 'a', w: 30, o: true }),
    'null',
    '42',
    '"a string"',
    JSON.stringify({ t: '2027-01-02T15:10:00Z', r: 'a', w: 40, o: true }),
    JSON.stringify({ t: '2027-01-02T15:20:00Z', r: 'a', w: 50, o: true }),
  ]
  const out = aggregate(lines, 'America/New_York')
  expect(out.a.samples).toBe(3)
  expect(out.a.hours[10]).toBe(40)
})

test('summarise counts rides, readings and the hour buckets that actually came out usable', () => {
  const attractions = {
    a: { hours: [null, 30, 40, ...Array(21).fill(null)], samples: 12 },
    b: { hours: Array(24).fill(null), samples: 2 },
  }
  expect(summarise(attractions)).toEqual({ rides: 2, samples: 14, hoursFilled: 2 })
})

test('summarise on nothing collected is all zeroes, never a crash', () => {
  expect(summarise({})).toEqual({ rides: 0, samples: 0, hoursFilled: 0 })
})
