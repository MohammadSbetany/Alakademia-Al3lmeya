import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { startDatabaseProxy } from '../setup/database-proxy'
import { ownerDb } from '../setup/owner-db'
import { siteDatabaseUrl } from '../setup/test-db'

// The way to the database is cut in the middle of work, and nobody tells the site: no answer, and no end of the connection.
// `db` connects through the proxy, because it reads the address with its first query

let proxy: Awaited<ReturnType<typeof startDatabaseProxy>>
beforeAll(async () => {
  proxy = await startDatabaseProxy()
  process.env.DATABASE_URL = proxy.through(siteDatabaseUrl())
})
afterAll(async () => {
  await proxy.stop() // First, so that a lost connection cannot hold up the end
  await db.$disconnect()
})

const save = (name: string, untilLost: Promise<void>) =>
  db.$transaction(async (tx) => {
    await tx.siteState.create({ data: { name, value: 'x', updatedAt: new Date() } })
    await untilLost
    await tx.siteState.create({ data: { name: `${name}, second`, value: 'x', updatedAt: new Date() } })
  })

/** What the ten connections of the site do at the moment */
const connections = () => ownerDb.$queryRaw<{ state: string }[]>`
  SELECT state FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle' ORDER BY state`

it('ends every query on a lost connection, saves no half change, and the site works again without a restart', async () => {
  let lose = () => {}
  const lost = new Promise<void>((resolve) => { lose = resolve })
  const answers = Promise.allSettled(
    Array.from({ length: 5 }, (_, i) => [save(`change ${i}`, lost), db.$queryRaw`SELECT pg_sleep(20)::text`]).flat()
  )
  await vi.waitFor(async () => {
    const states = (await connections()).map(({ state }) => state)
    expect(states).toEqual([...Array(5).fill('active'), ...Array(5).fill('idle in transaction')])
  }, 9_000)
  proxy.loseConnections()
  lose()

  expect((await answers).map(({ status }) => status)).toEqual(Array(10).fill('rejected'))
  // Ten at once, so a dead connection in the pool would be used too
  const again = await Promise.all(Array.from({ length: 10 }, () => db.$queryRaw`SELECT 1 AS one, pg_sleep(0.2)::text AS slept`))
  expect(again).toEqual(Array(10).fill([{ one: 1, slept: '' }]))
  expect(await ownerDb.siteState.findMany({ where: { name: { startsWith: 'change' } } })).toEqual([])
}, 60_000)
