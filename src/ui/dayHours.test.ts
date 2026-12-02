import { expect, test } from 'vitest'
import type { ParkHours } from '../domain/types'
import { combineHours } from './dayHours'

const H = (opening: string, closing: string, earlyEntryOpening?: string): ParkHours =>
  ({ date: '2027-06-08', opening, closing, ...(earlyEntryOpening ? { earlyEntryOpening } : {}) })
const usf = H('2027-06-08T12:00:00Z', '2027-06-09T00:00:00Z')
const epic = H('2027-06-08T13:00:00Z', '2027-06-09T02:00:00Z', '2027-06-08T11:00:00Z')

test('a single park uses its own hours whole', () => {
  expect(combineHours(['epic'], { epic }, true)).toEqual(epic)
})

test('no published hours is null, so the planner falls back', () => {
  expect(combineHours(['epic'], {}, true)).toBeNull()
  expect(combineHours(['epic'], { epic: null }, true)).toBeNull()
  expect(combineHours([], {}, true)).toBeNull()
})

test('a two-park day opens with the first park and closes with the last', () => {
  expect(combineHours(['usf', 'epic'], { usf, epic }, true)).toEqual(
    { date: '2027-06-08', opening: usf.opening, closing: epic.closing })
})

test('early entry only comes from the park the day starts in', () => {
  expect(combineHours(['epic', 'usf'], { usf, epic }, true)).toEqual(
    { date: '2027-06-08', opening: epic.opening, closing: usf.closing, earlyEntryOpening: epic.earlyEntryOpening })
})

test('early entry is dropped when this party does not have it that day', () => {
  // The feed reports Early Park Admission for every guest who has it. Whether these two do depends on
  // where they are sleeping, so a day without it must plan from the public gate time.
  expect(combineHours(['epic'], { epic }, false)).toEqual(
    { date: '2027-06-08', opening: epic.opening, closing: epic.closing })
  expect(combineHours(['epic'], { epic }, true)).toHaveProperty('earlyEntryOpening', epic.earlyEntryOpening)
})

test('one end unknown means the whole window is unknown rather than half-guessed', () => {
  expect(combineHours(['usf', 'epic'], { usf }, true)).toBeNull()
  expect(combineHours(['usf', 'epic'], { epic }, true)).toBeNull()
})
