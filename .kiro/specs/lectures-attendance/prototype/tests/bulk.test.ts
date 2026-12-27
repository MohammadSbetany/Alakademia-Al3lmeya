import { expect, it } from 'vitest'
import { planBulk, reduce, start, unsaved, type BulkEvent, type BulkState } from '@/lib/bulk-save'

type V = 'P' | 'A' | null
const run = (s: BulkState<V>, ...events: BulkEvent<V>[]) => events.reduce(reduce<V>, s)
const s0 = start<V>({ a: null, b: null, c: 'P' })

it('sends only what changed, and drops a choice that is back', () => {
  expect(unsaved(run(s0, { type: 'choose', values: { a: 'P', c: 'P' } }))).toEqual([{ id: 'a', value: 'P', seen: [null] }])
  expect(unsaved(run(s0, { type: 'choose', values: { a: 'P' } }, { type: 'choose', values: { a: null } }))).toEqual([])
})
it('after no answer the sent value may be saved, also when the user goes back to the old one', () => {
  const s = run(s0, { type: 'choose', values: { a: 'P' } }, { type: 'send' }, { type: 'noAnswer' })
  expect(unsaved(s)).toEqual([{ id: 'a', value: 'P', seen: [null, 'P'] }])
  expect(unsaved(run(s, { type: 'choose', values: { a: null } }))).toEqual([{ id: 'a', value: null, seen: [null, 'P'] }])
})
it('a choice made while saving stays, and values of other people arrive', () => {
  const s = run(s0, { type: 'choose', values: { a: 'P' } }, { type: 'send' }, { type: 'choose', values: { a: 'A' } }, { type: 'saved', values: { a: 'P', b: 'A', c: 'P' } })
  expect(unsaved(s)).toEqual([{ id: 'a', value: 'A', seen: ['P'] }])
  expect(s.items.b).toEqual({ saved: 'A', choice: 'A', seen: ['A'] })
})
it('a refused student is not sent again', () => {
  expect(unsaved(run(s0, { type: 'choose', values: { a: 'P', b: 'A' } }, { type: 'send' }, { type: 'saved', values: { b: 'A', c: 'P' } }))).toEqual([])
})
it('after a conflict the next save wins', () => {
  const s = run(s0, { type: 'choose', values: { a: 'P' } }, { type: 'send' }, { type: 'conflict', conflicts: [{ id: 'a', value: 'A' }] })
  expect(unsaved(s)).toEqual([{ id: 'a', value: 'P', seen: ['A'] }])
})

// Two pages, lost requests, lost answers, late requests: random orders against a small server
it('random: the page never says "saved" for something that is not saved, and never overwrites another person silently', () => {
  let seed = 7
  const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n) }
  const VALUES: V[] = ['P', 'A', null]
  let saves = 0, conflicts = 0
  for (let round = 0; round < 5000; round++) {
    const stored = new Map<string, V>([['a', null], ['b', null]])
    const pages = [start<V>({ a: null, b: null }), start<V>({ a: null, b: null })]
    const late: (() => void)[] = []
    for (let step = 0; step < 14; step++) {
      const p = random(2)
      if (random(3)) { pages[p] = reduce(pages[p], { type: 'choose', values: { [random(2) ? 'a' : 'b']: VALUES[random(3)] } }); continue }
      const choices = unsaved(pages[p])
      if (choices.length === 0) continue
      pages[p] = reduce(pages[p], { type: 'send' })
      const server = () => {
        const plan = planBulk(stored, choices)
        // What gets lost was known to this page
        for (const { id, old } of plan.save) expect(choices.find((c) => c.id === id)!.seen).toContain(old)
        if (plan.conflicts.length > 0) return plan
        for (const { id, value } of plan.save) stored.set(id, value)
        return plan
      }
      const fate = random(5)
      if (fate === 0) { pages[p] = reduce(pages[p], { type: 'noAnswer' }); continue } // Never arrived
      if (fate === 1) { late.push(server); pages[p] = reduce(pages[p], { type: 'noAnswer' }); continue } // Arrives later
      const plan = server()
      if (fate === 2) { pages[p] = reduce(pages[p], { type: 'noAnswer' }); continue } // The answer was lost
      if (plan.conflicts.length > 0) { conflicts++; pages[p] = reduce(pages[p], { type: 'conflict', conflicts: plan.conflicts }); continue }
      saves++
      pages[p] = reduce(pages[p], { type: 'saved', values: Object.fromEntries(stored) })
      for (const { id, value } of choices) expect(stored.get(id)).toBe(value) // "تم حفظ" is true
      expect(unsaved(pages[p])).toEqual([])
      if (late.length > 0 && random(2)) late.shift()!()
    }
  }
  expect(saves).toBeGreaterThan(3000); expect(conflicts).toBeGreaterThan(300)
})
