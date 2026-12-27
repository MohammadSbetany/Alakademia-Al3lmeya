import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startCleanup } from '@/instrumentation-node'

const deleteOldPreviews = vi.hoisted(() => vi.fn())
vi.mock('@/lib/question-import', () => ({ deleteOldPreviews }))

const MINUTE = 60_000

beforeEach(() => {
  vi.useFakeTimers()
  deleteOldPreviews.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('deletes old previews 5 minutes after the start and then every hour, and only logs a failure (6.12)', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  deleteOldPreviews.mockRejectedValueOnce(new Error('with a secret'))
  startCleanup()
  await vi.advanceTimersByTimeAsync(4 * MINUTE)
  expect(deleteOldPreviews).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(2 * MINUTE)
  expect(deleteOldPreviews).toHaveBeenCalledTimes(1)
  expect(log).toHaveBeenCalledTimes(1)
  expect(log.mock.calls.join()).toContain('The cleanup of import previews failed: Error')
  expect(log.mock.calls.join()).not.toContain('secret')
  await vi.advanceTimersByTimeAsync(180 * MINUTE)
  expect(deleteOldPreviews).toHaveBeenCalledTimes(4)
  expect(deleteOldPreviews).toHaveBeenLastCalledWith(expect.any(Date))
  expect(log).toHaveBeenCalledTimes(1)
})
