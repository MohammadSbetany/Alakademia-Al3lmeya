import { expect, it } from 'vitest'
import { startOfDay } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { readDayStarts } from '@/lib/db/queries/operations'
import { clockFinding } from '@/lib/operations/check-deployment'

it('starts every day from 2024 to 2035 at the same moment as PostgreSQL', async () => {
  const days = await db.$queryRaw<{ day: string; start: Date }[]>`
    SELECT to_char(d, 'YYYY-MM-DD') AS "day", d AT TIME ZONE 'Asia/Hebron' AS "start"
    FROM generate_series('2024-01-01'::timestamp, '2035-12-31'::timestamp, '1 day') d`
  expect(days).toHaveLength(4383)
  expect(days.filter(({ day, start }) => startOfDay(day).getTime() !== start.getTime())).toEqual([])
})

it('tells for a deployment when the clock changes, and on which day Node.js and PostgreSQL disagree', async () => {
  const days = await readDayStarts(db, '2026-12-28', 366)
  expect(days).toHaveLength(367)
  expect(clockFinding(days)).toMatchObject({ isGood: true, text: expect.stringContaining('changes on 2027-03-27 and 2027-10-30.') })
  // PostgreSQL has an old list, in which summer starts one day later
  const old = days.map(({ day, start }) => (day === '2027-03-28' ? { day, start: new Date(start.getTime() + 3_600_000) } : { day, start }))
  expect(clockFinding(old)).toMatchObject({ isGood: false, text: expect.stringContaining('do not agree about the clock in Hebron on 2027-03-27.') })
})
