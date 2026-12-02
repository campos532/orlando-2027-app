import { expect, test } from 'vitest'
import { buildDayView, emptyDayMessage, faceClock } from './buildView'

const DEC = '2026-12-02T10:00:00Z'
const DURING = '2027-06-07T14:42:00Z' // 7 June in Orlando

test('no preview: today, and only the clamp notices say anything', () => {
  expect(buildDayView(DURING, null)).toEqual({ date: '2027-06-07', previewing: false, phase: 'during', notice: null })
  expect(buildDayView(DEC, null)).toEqual({ date: '2027-06-05', previewing: false, phase: 'before',
    notice: { text: 'The trip starts on 5 June. Showing day one.', action: null } })
  expect(buildDayView('2027-06-21T12:00:00Z', null).notice).toEqual({ text: 'The trip is over. Showing the last day.', action: null })
})

test('a preview shows that date and replaces the clamp notice with ONE banner that says the queues are not that day\'s', () => {
  expect(buildDayView(DEC, '2027-06-10')).toEqual({ date: '2027-06-10', previewing: true, phase: 'before',
    notice: { text: "Previewing Thu 10 Jun. Queue times are today's live waits, not that day's.", action: 'Back to today' } })
  expect(buildDayView('2027-06-21T12:00:00Z', '2027-06-08').notice?.text).toBe("Previewing Tue 8 Jun. Queue times are today's live waits, not that day's.")
  expect(buildDayView(DURING, '2027-06-12').notice?.action).toBe('Back to today')
})

test('before the trip, previewing day one is still a preview: the clamp notice does not say the queues are not that day\'s', () => {
  const v = buildDayView(DEC, '2027-06-05')
  expect(v.previewing).toBe(true)
  expect(v.notice?.text).toBe("Previewing Sat 5 Jun. Queue times are today's live waits, not that day's.")
})

test("during the trip, previewing today's own date is just today", () => {
  expect(buildDayView(DURING, '2027-06-07')).toEqual({ date: '2027-06-07', previewing: false, phase: 'during', notice: null })
})

test('a date outside the trip is ignored rather than rendered', () => {
  expect(buildDayView(DEC, '2027-07-01').previewing).toBe(false)
  expect(buildDayView(DEC, '2027-07-01').date).toBe('2027-06-05')
  expect(buildDayView(DEC, 'garbage').previewing).toBe(false)
})

test('empty-day sentences do not say "today" about another date', () => {
  expect(emptyDayMessage('no-park', false)).toBe('No park today.')
  expect(emptyDayMessage('no-park', true)).toBe('No park on this day.')
  expect(emptyDayMessage('no-queues', false)).toBe('No ride queues to plan today.')
  expect(emptyDayMessage('no-queues', true)).toBe('No ride queues to plan on this day.')
})

test('faceClock: not previewing is the real clock, untouched', () => {
  expect(faceClock('2027-06-07', '2027-06-07T14:42:00Z', false, ['epic'])).toEqual({ nowIso: '2027-06-07T14:42:00Z', liveNowIso: '2027-06-07T14:42:00Z' })
})

test("faceClock: previewing plans from that day's midnight in park time and keeps the real instant for reading ages", () => {
  expect(faceClock('2027-06-08', '2026-12-02T10:00:00Z', true, ['epic'])).toEqual({ nowIso: '2027-06-08T04:00:00.000Z', liveNowIso: '2026-12-02T10:00:00Z' })
  expect(faceClock('2027-06-08', '2027-06-20T10:00:00Z', true, ['epic']).nowIso).toBe('2027-06-08T04:00:00.000Z')
})

test('faceClock: no parks or an unreadable date falls back to the real clock', () => {
  expect(faceClock('2027-06-08', '2026-12-02T10:00:00Z', true, [])).toEqual({ nowIso: '2026-12-02T10:00:00Z', liveNowIso: '2026-12-02T10:00:00Z' })
  expect(faceClock('nope', '2026-12-02T10:00:00Z', true, ['epic']).nowIso).toBe('2026-12-02T10:00:00Z')
})
