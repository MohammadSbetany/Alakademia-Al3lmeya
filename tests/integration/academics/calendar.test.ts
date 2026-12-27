import { expect, it } from 'vitest'
import { startOfDay } from '@/lib/academics/calendar'
import { db } from '@/lib/db'

it('starts every day from 2024 to 2035 at the same moment as PostgreSQL', async () => {
  const days = await db.$queryRaw<{ day: string; start: Date }[]>`
    SELECT to_char(d, 'YYYY-MM-DD') AS "day", d AT TIME ZONE 'Asia/Hebron' AS "start"
    FROM generate_series('2024-01-01'::timestamp, '2035-12-31'::timestamp, '1 day') d`
  expect(days).toHaveLength(4383)
  expect(days.filter(({ day, start }) => startOfDay(day).getTime() !== start.getTime())).toEqual([])
})
