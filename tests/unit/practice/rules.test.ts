import { expect, it } from 'vitest'
import { timeIsOver } from '@/lib/practice/rules'

it('the time is over exactly 24 hours later, not a millisecond before (3.6, 4.3)', () => {
  const from = new Date('2026-10-23T20:00:00Z') // The clock in Hebron changes in this night
  const after = (ms: number) => new Date(from.getTime() + ms)
  expect(timeIsOver(from, from)).toBe(false)
  expect(timeIsOver(from, after(24 * 3_600_000 - 1))).toBe(false)
  expect(timeIsOver(from, after(24 * 3_600_000))).toBe(true)
})
