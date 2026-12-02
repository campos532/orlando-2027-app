import { expect, test } from 'vitest'
import { DEFAULT_DURATION_MINUTES, durationMinutesFor } from './durations'

test('an attraction the table does not know takes the default', () => {
  expect(DEFAULT_DURATION_MINUTES).toBe(10)
  expect(durationMinutesFor({ name: 'Some Spinner Nobody Listed' })).toBe(10)
})

test('the known outliers are costed as outliers, not as ten-minute rides', () => {
  expect(durationMinutesFor({ name: 'Kilimanjaro Safaris' })).toBe(25)
  expect(durationMinutesFor({ name: 'Spaceship Earth' })).toBe(20)
  expect(durationMinutesFor({ name: 'Maharajah Jungle Trek' })).toBe(25)
  expect(durationMinutesFor({ name: 'Living with the Land' })).toBe(20)
})

test('a station or land suffix on the operator name still matches the entry', () => {
  expect(durationMinutesFor({ name: 'Hogwarts Express - Hogsmeade Station' })).toBe(20)
  expect(durationMinutesFor({ name: 'Hogwarts Express - Kings Cross Station' })).toBe(20)
  expect(durationMinutesFor({ name: 'Monsters Unchained: The Frankenstein Experiment' })).toBe(15)
  expect(durationMinutesFor({ name: "Soarin' Around the World" })).toBe(14)
})

test('punctuation and spacing cannot decide how long a ride is', () => {
  expect(durationMinutesFor({ name: 'kilimanjaro  safaris!' })).toBe(25)
  expect(durationMinutesFor({ name: 'MISSION: SPACE' })).toBe(12)
})

test('two rides whose names start alike each get their own figure', () => {
  expect(durationMinutesFor({ name: 'Harry Potter and the Battle at the Ministry' })).toBe(15)
  expect(durationMinutesFor({ name: 'Harry Potter and the Escape from Gringotts' })).toBe(13)
  expect(durationMinutesFor({ name: 'Jurassic Park River Adventure' })).toBe(12)
  expect(durationMinutesFor({ name: 'Jurassic Park Discovery Center' })).toBe(20)
})

test('a nameless or blank attraction is the default, never a crash', () => {
  expect(durationMinutesFor({ name: '' })).toBe(10)
  expect(durationMinutesFor({ name: '!!!' })).toBe(10)
})
