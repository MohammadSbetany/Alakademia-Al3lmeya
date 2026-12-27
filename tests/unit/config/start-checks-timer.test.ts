import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checkDatabaseOrExit, startAlarmChecks } from '@/instrumentation-node'

const checkDatabase = vi.hoisted(() => vi.fn())
const currentAlarms = vi.hoisted(() => vi.fn())
vi.mock('@/lib/operations', () => ({ checkDatabase, currentAlarms }))

const MINUTE = 60_000
let exit: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubEnv('NODE_ENV', 'production')
  checkDatabase.mockReset().mockResolvedValue(null)
  currentAlarms.mockReset().mockResolvedValue([])
  exit = vi.spyOn(process, 'exit').mockImplementation((() => {}) as never)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it('checks a good database once', async () => {
  await checkDatabaseOrExit()
  await vi.advanceTimersByTimeAsync(10 * MINUTE)
  expect(checkDatabase).toHaveBeenCalledTimes(1)
  expect(exit).not.toHaveBeenCalled()
  expect(console.error).not.toHaveBeenCalled()
})

it('stops with the reason', async () => {
  checkDatabase.mockResolvedValue('The reason')
  await checkDatabaseOrExit()
  expect(exit).toHaveBeenCalledExactlyOnceWith(1)
  expect(console.error).toHaveBeenCalledExactlyOnceWith('The reason')
})

it('starts without a database, and asks every minute until it answers, with one line in the log', async () => {
  checkDatabase.mockRejectedValue(new Error('with a secret'))
  await checkDatabaseOrExit()
  await vi.advanceTimersByTimeAsync(3 * MINUTE)
  expect(checkDatabase).toHaveBeenCalledTimes(4)
  expect(exit).not.toHaveBeenCalled()
  expect(vi.mocked(console.error).mock.calls).toEqual([[expect.stringContaining('The database could not be checked')]])
  expect(vi.mocked(console.error).mock.calls.join()).not.toContain('secret')

  checkDatabase.mockResolvedValue(null)
  await vi.advanceTimersByTimeAsync(5 * MINUTE)
  expect(checkDatabase).toHaveBeenCalledTimes(5)
  expect(console.log).toHaveBeenCalledTimes(1)
})

it('starts after 10 seconds when the database says nothing, and still stops for a late answer', async () => {
  let answer = (_: string) => {}
  checkDatabase.mockReturnValue(new Promise((resolve) => { answer = resolve }))
  let started = false
  void checkDatabaseOrExit().then(() => { started = true })
  await vi.advanceTimersByTimeAsync(9_999)
  expect(started).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect(started).toBe(true)
  expect(exit).not.toHaveBeenCalled()
  answer('The reason')
  await vi.advanceTimersByTimeAsync(0)
  expect(exit).toHaveBeenCalledExactlyOnceWith(1)
})

it('looks at the alarms every 5 minutes', async () => {
  startAlarmChecks()
  await vi.advanceTimersByTimeAsync(5 * MINUTE - 1)
  expect(currentAlarms).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(10 * MINUTE + 1)
  expect(currentAlarms).toHaveBeenCalledTimes(3)
})

it('does nothing of this on the computer of a developer', async () => {
  vi.stubEnv('NODE_ENV', 'development')
  await checkDatabaseOrExit()
  startAlarmChecks()
  await vi.advanceTimersByTimeAsync(10 * MINUTE)
  expect(checkDatabase).not.toHaveBeenCalled()
  expect(currentAlarms).not.toHaveBeenCalled()
})
