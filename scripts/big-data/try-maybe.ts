import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { clock } from '@/lib/lectures/views'
import { endedLectures, countMissing } from '@/lib/db/queries/lecture-pages'
import { maybeIncomplete, existingLectures, withAttendanceList } from '@/lib/db/queries/attendance-list'
import { explained } from './explain.ts'
const now = clock(), x = explained()
const rows = await x.$queryRaw(Prisma.sql`SELECT l.id FROM lectures l WHERE ${maybeIncomplete(endedLectures(now))}`)
console.log('candidates', rows.length)
const [r] = await x.$queryRaw(Prisma.sql`${withAttendanceList(existingLectures(maybeIncomplete(endedLectures(now))))}
    SELECT count(*)::int AS count FROM (
      SELECT 1 FROM attendance_list GROUP BY lecture_id HAVING count(status) < count(*)
    ) AS missing`)
console.log(r)
await db.$disconnect()
