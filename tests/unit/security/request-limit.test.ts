import { beforeEach, expect, it, vi } from 'vitest'

const MINUTE = 60_000
const TEN_SECONDS = 10_000
// The beginning of a minute
const START = Date.parse('2026-12-27T08:00:00Z')

let limit: typeof import('@/lib/security/request-limit')
beforeEach(async () => {
  // Empty counters
  vi.resetModules()
  limit = await import('@/lib/security/request-limit')
})

/** How many of `times` requests were answered */
const answered = (times: number, key: string, max: number, now: number, windowMs?: number) =>
  Array.from({ length: times }, () => limit.countRequest(key, max, now, windowMs)).filter(Boolean).length

it('answers request 120, refuses 121, and starts again with the next 10 seconds', () => {
  expect(answered(120, 'a', 120, START, TEN_SECONDS)).toBe(120)
  expect(limit.countRequest('a', 120, START + 9_999, TEN_SECONDS)).toBe(false)
  expect(answered(121, 'a', 120, START + 10_000, TEN_SECONDS)).toBe(120)
})

it('counts for a minute when no window is given', () => {
  expect(answered(601, 'a', 600, START)).toBe(600)
  expect(limit.countRequest('a', 600, START + MINUTE - 1)).toBe(false)
  expect(limit.countRequest('a', 600, START + MINUTE)).toBe(true)
})

it('does not count what it refused', () => {
  expect(answered(500, 'a', 60, START)).toBe(60)
  expect(answered(500, 'a', 120, START)).toBe(60)
})

it('counts each key and each window alone', () => {
  answered(10, 'a', 10, START)
  expect(limit.countRequest('a', 10, START)).toBe(false)
  expect(limit.countRequest('b', 10, START)).toBe(true)
  expect(limit.countRequest('a', 10, START, TEN_SECONDS)).toBe(true)
})

it('keeps at most 100,000 keys: a new one is answered without counting, a known one is still counted', () => {
  for (let i = 0; i < 100_000; i++) limit.countRequest(`ip:${i}`, 2, START)
  expect(answered(5, 'one more', 2, START)).toBe(5)
  expect(answered(5, 'ip:0', 2, START)).toBe(1)
  // Nothing is left of them in the next minute
  expect(answered(5, 'one more', 2, START + MINUTE)).toBe(2)
})

it('goes on when the clock of the server is set back', () => {
  answered(10, 'a', 10, START)
  expect(limit.countRequest('a', 10, START - 3_600_000)).toBe(true)
})

it.each([[0, 60], [1, 60], [1_000, 59], [58_999, 2], [59_000, 1], [59_999, 1]])(
  'says after %d ms that the next minute comes in %d s', (passed, seconds) => {
    expect(limit.secondsLeft(START + passed, MINUTE)).toBe(seconds)
  })
