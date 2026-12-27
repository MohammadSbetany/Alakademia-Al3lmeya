import { describe, expect, it } from 'vitest'
import { planBulk } from '@/lib/bulk-save'

const none = { save: [], conflicts: [], unknown: [] }

describe('planBulk', () => {
  it('has nothing to do when the choice is saved already, whatever the page knew', () => {
    expect(planBulk(new Map([['a', 5]]), [{ id: 'a', value: 5, seen: [1] }])).toEqual(none)
    expect(planBulk(new Map([['a', null]]), [{ id: 'a', value: null, seen: [7] }])).toEqual(none)
  })

  it('saves over a value that the page knew', () => {
    expect(planBulk<number | null>(new Map([['a', null]]), [{ id: 'a', value: 5, seen: [null] }]))
      .toEqual({ ...none, save: [{ id: 'a', old: null, value: 5 }] })
    expect(planBulk<string | null>(new Map([['a', 'red']]), [{ id: 'a', value: null, seen: ['blue', 'red'] }]))
      .toEqual({ ...none, save: [{ id: 'a', old: 'red', value: null }] })
  })

  it('reports a value that the page did not know', () => {
    expect(planBulk(new Map([['a', 9]]), [{ id: 'a', value: 5, seen: [1, 2] }]))
      .toEqual({ ...none, conflicts: [{ id: 'a', value: 9 }] })
    // Zero and "nothing" are different values
    expect(planBulk<number | null>(new Map([['a', 0]]), [{ id: 'a', value: 5, seen: [null] }]))
      .toEqual({ ...none, conflicts: [{ id: 'a', value: 0 }] })
  })

  it('never saves a row that is not stored', () => {
    expect(planBulk(new Map([['a', 1]]), [{ id: 'b', value: 5, seen: [1] }])).toEqual({ ...none, unknown: ['b'] })
  })

  it('decides each row alone', () => {
    const stored = new Map([['a', 'x'], ['b', 'x'], ['c', 'z'], ['e', 'x']])
    const choices = ['a', 'b', 'c', 'd'].map((id) => ({ id, value: id === 'a' ? 'x' : 'y', seen: ['x'] }))
    expect(planBulk(stored, choices)).toEqual({
      save: [{ id: 'b', old: 'x', value: 'y' }], conflicts: [{ id: 'c', value: 'z' }], unknown: ['d'],
    })
  })
})
