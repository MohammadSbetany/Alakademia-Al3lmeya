import { describe, expect, it } from 'vitest'
import { planBulk, reduce, start, unsaved, type BulkEvent, type BulkState } from '@/lib/bulk-save'

type V = number | null
const run = (state: BulkState<V>, ...events: BulkEvent<V>[]) => events.reduce(reduce<V>, state)
const choose = (values: Record<string, V>): BulkEvent<V> => ({ type: 'choose', values })
const SEND = { type: 'send' } as const
const first = start<V>({ a: null, b: null, c: 1 })

describe('the state of a page with many values', () => {
  it('sends only what changed, and drops a choice that is back', () => {
    expect(unsaved(first)).toEqual([])
    expect(unsaved(run(first, choose({ a: 1, c: 1 })))).toEqual([{ id: 'a', value: 1, seen: [null] }])
    expect(unsaved(run(first, choose({ a: 1 }), choose({ a: null })))).toEqual([])
    expect(unsaved(run(first, choose({ a: 1, b: 2 }), { type: 'reset', id: 'a' }))).toEqual([{ id: 'b', value: 2, seen: [null] }])
  })

  it('does not change the state before', () => {
    const before = structuredClone(first)
    run(first, choose({ a: 1 }), SEND, { type: 'noAnswer' }, { type: 'rows', values: { d: 4 } })
    expect(first).toEqual(before)
  })

  it('knows after a lost answer that the sent value may be saved, also when the user goes back', () => {
    const lost = run(first, choose({ a: 1 }), SEND, { type: 'noAnswer' })
    expect(unsaved(lost)).toEqual([{ id: 'a', value: 1, seen: [null, 1] }])
    expect(unsaved(run(lost, choose({ a: null })))).toEqual([{ id: 'a', value: null, seen: [null, 1] }])
    expect(unsaved(run(lost, SEND, { type: 'noAnswer' }))).toEqual([{ id: 'a', value: 1, seen: [null, 1] }])
  })

  it('keeps a choice made during the request, and takes in the values of other people', () => {
    const state = run(first, choose({ a: 1 }), SEND, choose({ a: 2 }), { type: 'saved', values: { a: 1, b: 2, c: 1 } })
    expect(unsaved(state)).toEqual([{ id: 'a', value: 2, seen: [1] }])
    expect(state.items.a.saved).toBe(1)
    expect(state.items.b).toEqual({ saved: 2, choice: 2, seen: [2] })
  })

  it('keeps a choice for another row that was made during the request', () => {
    const state = run(first, choose({ a: 1 }), SEND, choose({ b: 2 }), { type: 'saved', values: { a: 1, b: null, c: 1 } })
    expect(unsaved(state)).toEqual([{ id: 'b', value: 2, seen: [null] }])
  })

  it('does not send a refused row again', () => {
    const state = run(first, choose({ a: 1, b: 2 }), SEND, { type: 'saved', values: { b: 2, c: 1 } })
    expect(unsaved(state)).toEqual([])
    expect(state.items.a).toEqual({ saved: null, choice: null, seen: [null] })
  })

  it('lets the next save win after a conflict, and keeps the choice', () => {
    const state = run(first, choose({ a: 1 }), SEND, { type: 'conflict', conflicts: [{ id: 'a', value: 2 }] })
    expect(state.items.a.saved).toBe(2)
    expect(unsaved(state)).toEqual([{ id: 'a', value: 1, seen: [2] }])
  })

  it('keeps everything when the server refuses', () => {
    const state = run(first, choose({ a: 1 }), SEND, { type: 'refused' })
    expect(unsaved(state)).toEqual([{ id: 'a', value: 1, seen: [null] }])
  })

  it('takes in new rows, and leaves the known ones alone', () => {
    const state = run(first, choose({ a: 1 }), { type: 'rows', values: { a: 7, d: 4 } })
    expect(state.items.d).toEqual({ saved: 4, choice: 4, seen: [4] })
    expect(unsaved(state)).toEqual([{ id: 'a', value: 1, seen: [null] }])
    expect(unsaved(run(state, choose({ a: null, d: 5 })))).toEqual([{ id: 'd', value: 5, seen: [4] }])
  })

  it('takes in a new row while a request is running', () => {
    const state = run(first, choose({ a: 1 }), SEND, { type: 'rows', values: { d: 4 } }, choose({ d: 5 }),
      { type: 'saved', values: { a: 1, b: null, c: 1 } })
    expect(unsaved(state)).toEqual([{ id: 'd', value: 5, seen: [4] }])
  })
})

/** Two pages, lost requests, lost answers and late requests in random order, against a small server */
function stories<T extends number | string>(VALUES: (T | null)[]) {
  let seed = 7
  const random = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return Math.floor((seed / 2147483648) * n)
  }
  let saves = 0
  let conflicts = 0
  for (let round = 0; round < 5000; round++) {
    const stored = new Map<string, T | null>([['a', null], ['b', null]])
    const page = () => start<T | null>({ a: null, b: null })
    const pages = [page(), page()]
    const late: (() => void)[] = []
    for (let step = 0; step < 14; step++) {
      const p = random(2)
      const tell = (event: BulkEvent<T | null>) => { pages[p] = reduce(pages[p], event) }
      if (random(3)) {
        tell({ type: 'choose', values: { [random(2) ? 'a' : 'b']: VALUES[random(VALUES.length)] } })
        continue
      }
      const choices = unsaved(pages[p])
      if (choices.length === 0) continue
      tell({ type: 'send' })
      const server = () => {
        const plan = planBulk(stored, choices)
        // Whatever is overwritten was known to this page
        for (const { id, old } of plan.save) expect(choices.find((c) => c.id === id)!.seen).toContain(old)
        if (plan.conflicts.length === 0) for (const { id, value } of plan.save) stored.set(id, value)
        return plan
      }
      const fate = random(5)
      if (fate === 0) { tell({ type: 'noAnswer' }); continue } // Never arrived
      if (fate === 1) { late.push(server); tell({ type: 'noAnswer' }); continue } // Arrives later
      const plan = server()
      if (fate === 2) { tell({ type: 'noAnswer' }); continue } // The answer was lost
      if (plan.conflicts.length > 0) {
        conflicts++
        tell({ type: 'conflict', conflicts: plan.conflicts })
        continue
      }
      saves++
      tell({ type: 'saved', values: Object.fromEntries(stored) })
      for (const { id, value } of choices) expect(stored.get(id)).toBe(value) // "Saved" is true
      expect(unsaved(pages[p])).toEqual([])
      if (late.length > 0 && random(2)) late.shift()!()
    }
  }
  return { saves, conflicts }
}

describe('5,000 random stories of two pages', () => {
  it.each([
    ['words', ['yes', 'no', null]],
    ['numbers, with zero', [0, 8550, null]],
  ] as [string, (string | number | null)[]][])('never says "saved" wrongly and never overwrites silently: %s', (_, values) => {
    const { saves, conflicts } = stories(values)
    expect(saves).toBeGreaterThan(3000)
    expect(conflicts).toBeGreaterThan(300)
  })
})
