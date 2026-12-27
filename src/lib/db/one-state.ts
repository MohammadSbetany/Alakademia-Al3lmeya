import type { Prisma } from '@/generated/prisma/client'
import { db } from '.'

/**
 * One state of the data for all queries of a page, also while something is being changed. With a new state for each query, a
 * release from before a change and a grade from after it could stand together, and show a grade that is hidden (grades 14.5).
 * The database itself refuses a change in here
 */
export const oneState = <T>(read: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> =>
  db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`
    return read(tx)
  }, { isolationLevel: 'RepeatableRead', timeout: 20_000 })
