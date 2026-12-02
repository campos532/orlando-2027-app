import { expect, test } from 'vitest'
import { appDate } from './appDate'

test('during the trip the date is the Orlando date, not the UTC one', () => {
  // 01:30 UTC on the 8th is still the evening of the 7th in Orlando
  expect(appDate('2027-06-08T01:30:00Z')).toEqual({ date: '2027-06-07', phase: 'during' })
  expect(appDate('2027-06-08T04:30:00Z')).toEqual({ date: '2027-06-08', phase: 'during' })
})

test('the first and last days of the trip are during', () => {
  expect(appDate('2027-06-05T16:00:00Z')).toEqual({ date: '2027-06-05', phase: 'during' })
  expect(appDate('2027-06-20T16:00:00Z')).toEqual({ date: '2027-06-20', phase: 'during' })
})

test('before the trip it shows day one, and says it is not today', () => {
  expect(appDate('2026-11-30T09:00:00Z')).toEqual({ date: '2027-06-05', phase: 'before' })
  expect(appDate('2027-06-05T03:00:00Z')).toEqual({ date: '2027-06-05', phase: 'before' }) // 23:00 on the 4th in Orlando
})

test('after the trip it shows the last day, and says it is not today', () => {
  expect(appDate('2027-06-21T12:00:00Z')).toEqual({ date: '2027-06-20', phase: 'after' })
})

test('a clock that cannot be read falls back to day one rather than throwing', () => {
  expect(appDate('not a date')).toEqual({ date: '2027-06-05', phase: 'before' })
})
