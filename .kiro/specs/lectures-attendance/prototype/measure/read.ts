import { it } from 'vitest'
import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { existingLectures, withAttendanceList } from '@/lib/db/queries/attendance-list'
import { median } from './tools'
const counts = (where: Prisma.Sql) => db.$queryRaw<unknown[]>`
  ${withAttendanceList(existingLectures(where))}
  SELECT lecture_id::text AS id, count(*)::int AS listed, count(status)::int AS recorded FROM attendance_list GROUP BY lecture_id`
const missing = (where: Prisma.Sql) => db.$queryRaw<{n:number}[]>`
  ${withAttendanceList(existingLectures(where))}
  SELECT count(*)::int AS n FROM (SELECT lecture_id FROM attendance_list GROUP BY lecture_id HAVING count(status) < count(*)) x`
it('reading', async () => {
  const [l] = await db.$queryRaw<{ id: string; day: string; offering: string }[]>`SELECT id::text, day::text, offering_id::text AS offering FROM lectures ORDER BY day LIMIT 1 OFFSET 8000`
  const [s] = await db.$queryRaw<{ id: string }[]>`SELECT student_id::text AS id FROM enrollments LIMIT 1`
  console.log({
    oneLecture: await median(15, () => counts(Prisma.sql`l.id = ${l.id}::uuid`)),
    oneDay: await median(15, () => counts(Prisma.sql`l.day = ${l.day}::date`)),
    twenty: await median(15, () => counts(Prisma.sql`l.id IN (SELECT id FROM lectures ORDER BY day DESC, start_time LIMIT 20)`)),
    offering: await median(15, () => counts(Prisma.sql`l.offering_id = ${l.offering}::uuid`)),
    oneSemester: await median(5, () => counts(Prisma.sql`l.day >= '2029-02-01'`)),
    missingYear: await median(5, () => missing(Prisma.sql`l.status = 'SCHEDULED' AND l.day >= '2029-09-01'`)),
    missingAll: await median(5, () => missing(Prisma.sql`l.status = 'SCHEDULED'`)),
    n: await missing(Prisma.sql`l.status = 'SCHEDULED'`),
    student: await median(15, () => db.$queryRaw`
      ${withAttendanceList(existingLectures(Prisma.sql`l.offering_id IN (SELECT offering_id FROM enrollments WHERE student_id = ${s.id}::uuid)`), s.id)}
      SELECT * FROM attendance_list`),
  })
}, 300000)
