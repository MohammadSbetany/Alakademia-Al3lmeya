import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'

type Plan = { 'Shared Hit Blocks': number; 'Shared Read Blocks': number }

/**
 * How many blocks of 8 kB the raw queries of `run` read. Unlike a time it is the same on a busy computer, so it shows
 * whether a query reads all years to show one page
 */
export async function blocksOf(run: (tx: Prisma.TransactionClient) => Promise<unknown>): Promise<number> {
  let blocks = 0
  const counted = new Proxy(db, {
    get(target, name) {
      if (name !== '$queryRaw') return Reflect.get(target, name)
      return async (strings: TemplateStringsArray | Prisma.Sql, ...values: unknown[]) => {
        const query = 'raw' in strings ? Prisma.sql(strings, ...values) : strings
        const [row] = await target.$queryRaw<{ 'QUERY PLAN': { Plan: Plan }[] }[]>`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query}`
        const plan = row['QUERY PLAN'][0].Plan
        blocks += plan['Shared Hit Blocks'] + plan['Shared Read Blocks']
        return target.$queryRaw(query)
      }
    },
  })
  await run(counted)
  return blocks
}
