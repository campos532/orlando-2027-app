import { expect, test } from 'vitest'
import { bothWant, markFor, markLabel, MARK_LABEL, MARK_SPOKEN, nameWithMark, planningSet, wantsFrom } from './attribution'

const w = wantsFrom(['mine-only', 'shared'], ['shared', 'theirs-only'])

test('the three states are told apart', () => {
  expect(markFor('shared', w)).toBe('both')
  expect(markFor('mine-only', w)).toBe('mine')
  expect(markFor('theirs-only', w)).toBe('theirs')
})

test('an id neither of them starred has no mark', () => {
  expect(markFor('nobody', w)).toBeNull()
})

test('with nothing imported there are no marks at all', () => {
  const alone = wantsFrom(['mine-only', 'shared'], [])
  expect(markFor('mine-only', alone)).toBeNull()
  expect(markFor('shared', alone)).toBeNull()
  expect(markLabel('shared', alone)).toBeNull()
})

test('an imported list with none of the owner\'s own still marks every row', () => {
  const hers = wantsFrom([], ['a', 'b'])
  expect(markFor('a', hers)).toBe('theirs')
  expect(markFor('b', hers)).toBe('theirs')
})

test('the labels are words, short, and all different', () => {
  expect(MARK_LABEL).toEqual({ both: 'BOTH', mine: 'YOURS', theirs: 'THEIRS' })
  expect(new Set(Object.values(MARK_LABEL)).size).toBe(3)
  for (const label of Object.values(MARK_LABEL)) expect(label.length).toBeLessThanOrEqual(6)
  expect(markLabel('shared', w)).toBe('BOTH')
  expect(markLabel('theirs-only', w)).toBe('THEIRS')
  expect(markLabel('mine-only', w)).toBe('YOURS')
})

test('the planning set is the union, and neither input is mutated', () => {
  expect([...planningSet(w)].sort()).toEqual(['mine-only', 'shared', 'theirs-only'])
  expect([...w.mine]).toEqual(['mine-only', 'shared'])
  expect([...w.theirs]).toEqual(['shared', 'theirs-only'])
})

test('both-wanted is the intersection, not the union', () => {
  expect(bothWant('shared', w)).toBe(true)
  expect(bothWant('mine-only', w)).toBe(false)
  expect(bothWant('theirs-only', w)).toBe(false)
  expect(bothWant('nobody', w)).toBe(false)
})

test('missing lists are empty lists', () => {
  const none = wantsFrom()
  expect(planningSet(none).size).toBe(0)
  expect(markFor('x', none)).toBeNull()
  expect(bothWant('x', none)).toBe(false)
})

test('the spoken phrases are words a person would say, all different', () => {
  expect(MARK_SPOKEN).toEqual({ both: 'you both picked it', mine: 'your pick', theirs: 'their pick' })
  expect(nameWithMark('E.T. Adventure', 'theirs')).toBe('E.T. Adventure, their pick')
  expect(nameWithMark('E.T. Adventure', null)).toBe('E.T. Adventure')
})
