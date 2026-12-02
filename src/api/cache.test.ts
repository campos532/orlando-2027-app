import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cacheGet, cacheSet } from './cache'

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-01T12:00:00Z')) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

test('cacheSet then cacheGet returns the value before the TTL', () => {
  cacheSet('k', { a: [1, 2] }, 1000)
  vi.advanceTimersByTime(999)
  expect(cacheGet('k')).toEqual({ a: [1, 2] })
})

test('cacheGet returns null after the TTL', () => {
  cacheSet('k', 'v', 1000)
  vi.advanceTimersByTime(1000)
  expect(cacheGet('k')).toBeNull()
})

test('cacheGet returns null and does not throw when storage throws', () => {
  cacheSet('k', 'v', 1000)
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
  expect(() => cacheGet('k')).not.toThrow()
  expect(cacheGet('k')).toBeNull()
})

test('cacheSet does not throw when storage throws', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceeded') })
  expect(() => cacheSet('k', 'v', 1000)).not.toThrow()
})

test('cacheGet returns null for corrupt or foreign-shaped entries', () => {
  localStorage.setItem('a', '{not json')
  localStorage.setItem('b', JSON.stringify({ v: 1 }))
  localStorage.setItem('c', 'null')
  expect(cacheGet('a')).toBeNull()
  expect(cacheGet('b')).toBeNull()
  expect(cacheGet('c')).toBeNull()
})
