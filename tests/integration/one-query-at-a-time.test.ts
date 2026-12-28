import { setTimeout as wait } from 'node:timers/promises'
import { PrismaPg } from '@prisma/adapter-pg'
import { expect, it } from 'vitest'
import { PrismaClient } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { OneByOnePg } from '@/lib/db/one-by-one'
import { queryFaults } from './setup/one-query-at-a-time'
import { testDatabase } from './setup/test-db'

const RELATIONS = { auditLogs: true, memberships: true, attendance: true, practiceExams: true } as const

async function person() {
  await db.user.create({ data: { fullName: 'طالب', phoneNumber: '0599000001', idNumberHmac: crypto.randomUUID(), idNumberLast4: '0000', role: 'STUDENT' } })
}

/** The warning comes a moment later */
async function faultsAfter(work: Promise<unknown>) {
  await work
  await wait(50)
  return queryFaults()
}

it('loads many relations in a transaction without two queries at once', async () => {
  await person()
  expect(await faultsAfter(db.$transaction((tx) => tx.user.findMany({ include: RELATIONS })))).toEqual([])
})

it('keeps the order of the queries that wait, also after one that fails', async () => {
  const connection = await new OneByOnePg({ connectionString: testDatabase().url }).connect()
  try {
    const tx = await connection.startTransaction()
    const statements = ['SELECT pg_sleep(0.2)', 'SELECT 1 / 0', 'SELECT 1', 'ROLLBACK', 'SELECT 1']
    const answers = await Promise.allSettled(statements.map((sql) => tx.executeRaw({ sql, args: [], argTypes: [] })))
    await tx.rollback()
    // PostgreSQL refuses everything between the failure and ROLLBACK, and nothing after it
    expect(answers.map(({ status }) => status)).toEqual(['fulfilled', 'rejected', 'rejected', 'fulfilled', 'fulfilled'])
  } finally {
    await connection.dispose()
  }
  expect(await faultsAfter(Promise.resolve())).toEqual([])
})

// Last, because `pg` warns only once in a process
it('is noticed by the tests when it goes wrong', async () => {
  expect(await faultsAfter(db.$transaction((tx) => Promise.all([tx.user.count(), tx.subject.count()]))))
    .toEqual(['subject.count was sent while user.count still ran in the same transaction'])
  expect(await faultsAfter(Promise.all([db.user.count(), db.subject.count()]))).toEqual([])

  const plain = new PrismaClient({ adapter: new PrismaPg({ connectionString: testDatabase().url }) })
  try {
    const faults = await faultsAfter(plain.$transaction((tx) => tx.user.findMany({ include: RELATIONS })))
    expect(faults).toEqual([expect.stringContaining('already executing a query')])
  } finally {
    await plain.$disconnect()
  }
})
