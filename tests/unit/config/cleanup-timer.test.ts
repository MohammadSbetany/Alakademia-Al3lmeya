import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { startCleanup } from '@/instrumentation-node'

const deleteOldPreviews = vi.hoisted(() => vi.fn())
const removeExpiredUploads = vi.hoisted(() => vi.fn())
const cleanLoginRecords = vi.hoisted(() => vi.fn())
vi.mock('@/lib/question-import', () => ({ deleteOldPreviews }))
vi.mock('@/lib/books', () => ({ removeExpiredUploads }))
vi.mock('@/lib/operations', () => ({ cleanLoginRecords }))

const MINUTE = 60_000

beforeEach(() => {
  vi.useFakeTimers()
  deleteOldPreviews.mockReset()
  removeExpiredUploads.mockReset()
  cleanLoginRecords.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it.each([
  ['cleanup of import previews', deleteOldPreviews, removeExpiredUploads],
  ['cleanup of book uploads', removeExpiredUploads, cleanLoginRecords],
  ['end of the cleanup of login records', cleanLoginRecords, deleteOldPreviews],
])('runs the %s 5 minutes after the start and then every hour, and only logs a failure', async (name, job, other) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  job.mockRejectedValueOnce(new Error('with a secret'))
  startCleanup()
  await vi.advanceTimersByTimeAsync(4 * MINUTE)
  expect(job).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(2 * MINUTE)
  expect(job).toHaveBeenCalledTimes(1)
  expect(other).toHaveBeenCalledTimes(1) // Also when the other job failed
  expect(log).toHaveBeenCalledTimes(1)
  expect(log.mock.calls.join()).toContain(`The ${name} failed: Error`)
  expect(log.mock.calls.join()).not.toContain('secret')
  await vi.advanceTimersByTimeAsync(180 * MINUTE)
  expect(job).toHaveBeenCalledTimes(4)
  expect(job).toHaveBeenLastCalledWith(expect.any(Date))
  expect(log).toHaveBeenCalledTimes(1)
})
