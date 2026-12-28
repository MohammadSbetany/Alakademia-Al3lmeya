import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { inLoginQueue } from '@/lib/auth/login-queue'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

/** A login that takes this long, and when each one began */
const login = (time: number, begun: number[] = []) => () =>
  new Promise<string>((resolve) => {
    begun.push(Date.now())
    setTimeout(() => resolve('in'), time)
  })

it('lets everybody of a large class in: four at once, and the last ones wait more than 15 seconds', async () => {
  const [start, begun] = [Date.now(), [] as number[]]
  const all = Promise.all(Array.from({ length: 640 }, () => inLoginQueue(login(100, begun))))
  await vi.advanceTimersByTimeAsync(16_000)
  expect(new Set(await all)).toEqual(new Set(['in']))
  expect(begun.filter((time) => time === start)).toHaveLength(4)
  expect(begun.at(-1)! - start).toBeGreaterThan(15_000)
})

it('gives up after 20 seconds, also gives the place on after an error, and has all four places again', async () => {
  const stuck = Array.from({ length: 4 }, () => inLoginQueue(login(25_000)))
  const late = inLoginQueue(login(1))
  await vi.advanceTimersByTimeAsync(20_000)
  expect(await late).toBeNull()
  await vi.advanceTimersByTimeAsync(5_000)
  await Promise.all(stuck)

  const broken = Array.from({ length: 8 }, () => inLoginQueue(() => Promise.reject(new Error('x'))).catch(() => 'error'))
  expect(await Promise.all(broken)).toEqual(Array(8).fill('error'))
  const begun: number[] = []
  const now = Date.now()
  void Promise.all(Array.from({ length: 5 }, () => inLoginQueue(login(10, begun))))
  await vi.advanceTimersByTimeAsync(20)
  expect(begun.filter((time) => time === now)).toHaveLength(4)
})
