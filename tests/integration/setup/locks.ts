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
