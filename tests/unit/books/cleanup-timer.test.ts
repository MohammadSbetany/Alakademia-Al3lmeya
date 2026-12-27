import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startCleanup } from '@/instrumentation-node'

const removeExpiredUploads = vi.hoisted(() => vi.fn())
vi.mock('@/lib/books', () => ({ removeExpiredUploads }))

const MINUTE = 60_000

beforeEach(() => {
  vi.useFakeTimers()
  removeExpiredUploads.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('runs 5 minutes after the start, and then every hour, also after a failure', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  removeExpiredUploads.mockRejectedValueOnce(new Error('with a secret'))
  startCleanup()
  await vi.advanceTimersByTimeAsync(4 * MINUTE)
  expect(removeExpiredUploads).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(2 * MINUTE)
  expect(removeExpiredUploads).toHaveBeenCalledTimes(1)
  expect(log).toHaveBeenCalledTimes(1)
  expect(log.mock.calls.join()).not.toContain('secret')
  await vi.advanceTimersByTimeAsync(60 * MINUTE)
  expect(removeExpiredUploads).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(180 * MINUTE)
  expect(removeExpiredUploads).toHaveBeenCalledTimes(5)
})
