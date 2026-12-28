import { afterAll, beforeAll } from 'vitest'
import { db } from '@/lib/db'
import { startDatabaseProxy } from '../setup/database-proxy'
import { ownerDb } from '../setup/owner-db'
import { siteDatabaseUrl } from '../setup/test-db'

// The connection to the database ends at one query of a change, after PostgreSQL got it: its answer is lost, also the one of a COMMIT

let proxy: Awaited<ReturnType<typeof startDatabaseProxy>>
/** `db` connects through the proxy, because it reads the address with its first query */
export function connectThroughProxy() {
  beforeAll(async () => {
    proxy = await startDatabaseProxy()
    process.env.DATABASE_URL = proxy.through(siteDatabaseUrl())
  })
  afterAll(async () => {
    await proxy.stop()
    await db.$disconnect()
  })
}

/** A sign of every row, not through the proxy */
async function everyRow(): Promise<string> {
  const tables = await ownerDb.$queryRaw<{ name: string }[]>`SELECT tablename::text AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`
  const hashes = tables.map(({ name }) => `SELECT md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS hash FROM "${name}" t`)
  return JSON.stringify(await ownerDb.$queryRawUnsafe(hashes.join(' UNION ALL ')))
}

type Round<T> = {
  /** The connection ended at this query. False: the change needed fewer */
  cut: boolean
  /** Null: the site got an error, and says "try again" */
  answer: T | null
  /** The change saved something */
  saved: boolean
}
export async function cutAt<T>(query: number, change: () => Promise<T>): Promise<Round<T>> {
  const before = await everyRow()
  let answer: T | null = null
  const cut = await proxy.cutAt(query, async () => { answer = await change().catch(() => null) })
  return { cut, answer, saved: (await everyRow()) !== before }
}
