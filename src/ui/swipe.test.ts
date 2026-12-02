import { expect, test } from 'vitest'
import { swipeDirection } from './swipe'

test('a clear sideways drag is a swipe, in its own direction', () => {
  expect(swipeDirection(-180, 10)).toBe('left')
  expect(swipeDirection(180, -10)).toBe('right')
})
test('too short is not a swipe: 59 no, 60 yes', () => {
  expect(swipeDirection(-59, 0)).toBeNull()
  expect(swipeDirection(-60, 0)).toBe('left')
})
test('a scroll with sideways drift is not a swipe: 1.5x across is the line', () => {
  expect(swipeDirection(-150, 300)).toBeNull()
  expect(swipeDirection(-150, 101)).toBeNull()
  expect(swipeDirection(-150, 100)).toBe('left')
})
test('garbage is not a swipe', () => {
  expect(swipeDirection(Number.NaN, 0)).toBeNull()
})
