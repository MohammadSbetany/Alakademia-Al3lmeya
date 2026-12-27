import { Prisma } from '@/generated/prisma/client'
import type { Now } from '@/lib/lectures/time'
import type { Warning } from './warnings'

type Tx = Prisma.TransactionClient
/** The offerings that the action gives, reopens or moves, and every other one the person has afterwards */
export type Taken = { touched: string[]; others: string[] }

type Pair = { a: string; b: string; subjectA: string; subjectB: string; count: number }

/** For each pair of these offerings: how many lectures of `a` that have not ended overlap one of `b` */
const findPairs = (tx: Tx, touched: string[], all: string[], now: Now) => tx.$queryRaw<Pair[]>`
  SELECT a.offering_id::text AS a, b.offering_id::text AS b, sa.name AS "subjectA", sb.name AS "subjectB",
    count(DISTINCT a.id)::int AS count
  FROM lectures a
  JOIN lectures b ON b.day = a.day AND b.start_time < a.end_time AND b.end_time > a.start_time
    AND b.status = 'SCHEDULED' AND b.offering_id = ANY(${all}::uuid[]) AND b.offering_id <> a.offering_id
  JOIN offerings oa ON oa.id = a.offering_id JOIN subjects sa ON sa.id = oa.subject_id
  JOIN offerings ob ON ob.id = b.offering_id JOIN subjects sb ON sb.id = ob.subject_id
  WHERE a.offering_id = ANY(${touched}::uuid[]) AND a.status = 'SCHEDULED'
    AND (a.day, a.end_time) > (${now.day}::date, ${now.time}::time)
  GROUP BY 1, 2, 3, 4 ORDER BY 3, 4, 1, 2`

/** W24 for several people with one query. The result has the same order as `people` */
export async function clashWarnings(tx: Tx, people: Taken[], now: Now): Promise<Warning[][]> {
  const touched = [...new Set(people.flatMap((p) => p.touched))]
  if (touched.length === 0) return people.map(() => [])
  const pairs = await findPairs(tx, touched, [...new Set([...touched, ...people.flatMap((p) => p.others)])], now)
  return people.map((p) => pairs
    // Two touched offerings: once, from the first one. New offerings are before moved ones
    .filter((x) => p.touched.includes(x.a)
      && (p.others.includes(x.b) || p.touched.indexOf(x.b) > p.touched.indexOf(x.a)))
    .map((x) => ({ code: 'W24', params: { subject: x.subjectA, other: x.subjectB, count: x.count } })))
}
