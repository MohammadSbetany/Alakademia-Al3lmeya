// explained(tx): every raw query first prints its plan. FULL=1 for the whole plan
import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
export const explained = (tx: any = db) => new Proxy(tx, {
  get(target, name) {
    if (name !== '$queryRaw') return Reflect.get(target, name)
    return async (first: any, ...values: any[]) => {
      const sql = first instanceof Prisma.Sql || 'strings' in first ? first : Prisma.sql(first, ...values)
      const rows = await target.$queryRaw(Prisma.sql`EXPLAIN (ANALYZE, BUFFERS) ${sql}`)
      const plan = rows.map((r: any) => r['QUERY PLAN'])
      console.log((process.env.FULL ? plan : plan.filter((l: string) => /Execution|Planning Time|^ *(Limit|Sort|Aggr)|Buffers/.test(l)).slice(-4)).join('\n'))
      const t = performance.now(); const out = await target.$queryRaw(sql); console.log(`rows ${out.length}, ${Math.round(performance.now() - t)} ms`)
      return out
    }
  },
})
