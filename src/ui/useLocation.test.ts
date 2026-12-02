import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useLocation } from './useLocation'

type Ok = (p: { coords: { latitude: number; longitude: number; accuracy: number } }) => void
type Fail = (e: { code: number }) => void

function install() {
  let ok: Ok = () => {}
  let fail: Fail = () => {}
  const clearWatch = vi.fn()
  const watchPosition = vi.fn((o: Ok, f: Fail) => { ok = o; fail = f; return 7 })
  Object.defineProperty(navigator, 'geolocation', { value: { watchPosition, clearWatch }, configurable: true })
  return {
    clearWatch, watchPosition,
    fix: (latitude: number, longitude: number, accuracy: number) => act(() => ok({ coords: { latitude, longitude, accuracy } })),
    error: (code: number) => act(() => fail({ code })),
  }
}

afterEach(() => { Reflect.deleteProperty(navigator, 'geolocation') })

test('useLocation is null until there is a fix', () => {
  install()
  expect(renderHook(() => useLocation()).result.current).toBeNull()
})

test('useLocation returns null when permission is denied', () => {
  const g = install()
  const { result } = renderHook(() => useLocation())
  g.error(1)
  expect(result.current).toBeNull()
})

test('useLocation forgets a good fix when permission is then revoked', () => {
  const g = install()
  const { result } = renderHook(() => useLocation())
  g.fix(28.47, -81.47, 20)
  expect(result.current).toEqual({ lat: 28.47, lon: -81.47 })
  g.error(1)
  expect(result.current).toBeNull()
})

test('useLocation keeps the last fix through a timeout or a lost signal', () => {
  const g = install()
  const { result } = renderHook(() => useLocation())
  g.fix(28.47, -81.47, 20)
  g.error(2) // POSITION_UNAVAILABLE
  g.error(3) // TIMEOUT
  expect(result.current).toEqual({ lat: 28.47, lon: -81.47 })
})

test('useLocation rejects a fix with accuracy worse than 100 m', () => {
  const g = install()
  const { result } = renderHook(() => useLocation())
  g.fix(28.5, -81.5, 100.5)
  expect(result.current).toBeNull()
  g.fix(28.5, -81.5, 5000)
  expect(result.current).toBeNull()
})

test('useLocation accepts a fix at exactly 100 m and keeps it when a worse one follows', () => {
  const g = install()
  const { result } = renderHook(() => useLocation())
  g.fix(28.47, -81.47, 100)
  expect(result.current).toEqual({ lat: 28.47, lon: -81.47 })
  g.fix(28.9, -81.9, 400) // walked into a building: the bad fix is discarded, not adopted
  expect(result.current).toEqual({ lat: 28.47, lon: -81.47 })
  g.fix(28.48, -81.48, 30)
  expect(result.current).toEqual({ lat: 28.48, lon: -81.48 })
})

test('useLocation discards a fix with no usable accuracy or coordinates', () => {
  const g = install()
  const { result } = renderHook(() => useLocation())
  g.fix(28.5, -81.5, Number.NaN)
  g.fix(Number.NaN, -81.5, 10)
  g.fix(95, -81.5, 10)
  g.fix(28.5, 181, 10)
  expect(result.current).toBeNull()
})

test('useLocation returns null rather than throwing where geolocation is absent', () => {
  Reflect.deleteProperty(navigator, 'geolocation')
  expect(renderHook(() => useLocation()).result.current).toBeNull()
})

test('useLocation returns null rather than throwing when watchPosition itself throws', () => {
  Object.defineProperty(navigator, 'geolocation', { value: { watchPosition: () => { throw new Error('SecurityError') }, clearWatch: () => {} }, configurable: true })
  expect(renderHook(() => useLocation()).result.current).toBeNull()
})

test('useLocation stops watching on unmount', () => {
  const g = install()
  const { unmount } = renderHook(() => useLocation())
  unmount()
  expect(g.clearWatch).toHaveBeenCalledWith(7)
})

test('a fix ages out after five minutes of nothing better: position is unknown again, not stale-but-current', () => {
  vi.useFakeTimers()
  try {
    const g = install()
    const { result } = renderHook(() => useLocation())
    g.fix(28.47, -81.47, 20)
    act(() => { vi.advanceTimersByTime(5 * 60_000 - 1) })
    expect(result.current).toEqual({ lat: 28.47, lon: -81.47 })
    act(() => { vi.advanceTimersByTime(1) })
    expect(result.current).toBeNull()
  } finally { vi.useRealTimers() }
})

test('a fresh good fix restarts the clock; a vague one does not', () => {
  vi.useFakeTimers()
  try {
    const g = install()
    const { result } = renderHook(() => useLocation())
    g.fix(28.47, -81.47, 20)
    act(() => { vi.advanceTimersByTime(4 * 60_000) })
    g.fix(28.9, -81.9, 500) // vague: ignored, does not renew the old fix
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(result.current).toBeNull()
    g.fix(28.48, -81.48, 20)
    act(() => { vi.advanceTimersByTime(4 * 60_000) })
    g.fix(28.49, -81.49, 20) // good: renews
    act(() => { vi.advanceTimersByTime(4 * 60_000) })
    expect(result.current).toEqual({ lat: 28.49, lon: -81.49 })
  } finally { vi.useRealTimers() }
})
