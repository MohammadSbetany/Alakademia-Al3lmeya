// Time passes: everything that is saved moves back by so many hours, every date of every table alike (as tests/e2e/journey-site.ts)
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../src/generated/prisma/client'
const hours = Number(process.argv[2])
if (!hours || !process.env.DATABASE_URL?.includes('alakademia_test_lane_guide_walk')) throw new Error('hours, and only my own database')
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, options: '-c TimeZone=UTC' }) })
const columns = await db.$queryRaw<{ table: string; column: string; type: string }[]>`
  SELECT c.table_name AS "table", c.column_name AS "column", c.data_type AS "type"
  FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
  WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.table_name <> '_prisma_migrations'
    AND c.data_type IN ('date', 'timestamp with time zone')`
// Whole days for the date columns, so a lecture keeps its hour
const days = Math.round(hours / 24)
const tables = Map.groupBy(columns, (row) => row.table)
const FAR = 365_000
const move = (table: string, far: number, back: boolean) =>
  `UPDATE "${table}" SET ${tables.get(table)!.map(({ column, type }) => `"${column}" = "${column}" + interval '${type === 'date' ? `${far - (back ? days : 0)} days` : `${far * 24 - (back ? hours : 0)} hours`}'`).join(', ')}`
const all = [...tables.keys()]
const rules = (state: 'DISABLE' | 'ENABLE') => all.map((table) => `ALTER TABLE "${table}" ${state} TRIGGER USER`)
const statements = [...rules('DISABLE'), ...all.flatMap((table) => [move(table, FAR, false), move(table, -FAR, true)]), 'SET CONSTRAINTS ALL IMMEDIATE', ...rules('ENABLE')]
await db.$executeRawUnsafe(`DO $move$ BEGIN ${statements.join('; ')}; END $move$`)
await db.$disconnect()
console.log(`moved back ${hours} hours (${days} days for dates)`)
