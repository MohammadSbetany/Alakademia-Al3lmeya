import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'

/** Waits until this many queries of the test database wait for a lock of another transaction */
export async function waitingForLocks(count: number): Promise<void> {
  for (let tries = 0; tries < 200; tries++) {
    const [{ waiting }] = await db.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`
    if (waiting === count) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`There were never ${count} queries that wait for a lock`)
}

/**
 * `hold` takes a lock in a transaction that is rolled back later, so `run` waits for it. `meanwhile` is saved during the wait.
 * Returns the answer of `run`
 */
export async function duringTheWait<T>(
  hold: (tx: Prisma.TransactionClient) => Promise<unknown>, run: () => Promise<T>, meanwhile: () => Promise<unknown>
): Promise<T> {
  const back = new Error('rolled back')
  let answer: Promise<T> | undefined
  await db.$transaction(async (tx) => {
    await hold(tx)
    answer = run()
    await waitingForLocks(1)
    await meanwhile()
    throw back
  }).catch((error) => {
    if (error !== back) throw error
  })
  return answer!
}
