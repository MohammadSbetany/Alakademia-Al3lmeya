import { db } from '@/lib/db'
import { waitingResults, readyEnrollments, waitingForResult } from '@/lib/db/queries/grade-lists'
import { explained } from './explain'
const now = new Date('2026-12-28T10:00:00Z')
for (const [name, run] of Object.entries({ waitingResults, readyEnrollments, waitingForResult })) {
  const t = performance.now()
  const found: any[] = await (run as any)(db, now)
  console.log(name, found.length, Math.round(performance.now() - t), 'ms')
}
const first = await db.$queryRawUnsafe(`
 WITH last AS (SELECT DISTINCT ON (enrollment_id, exam_id) enrollment_id, exam_id, value FROM entered_grades WHERE exam_id IS NOT NULL ORDER BY enrollment_id, exam_id, number DESC)
 SELECT x.type::text, e.transferred_from_id IS NOT NULL AS moved, l.value IS NOT NULL AS admin, y.start_date::text, count(*)::int, count(DISTINCT e.id)::int AS enr,
  count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM exam_result_decisions d WHERE d.enrollment_id=e.id AND d.exam_id=x.id))::int AS none
 FROM enrollments e JOIN offerings o ON o.id=e.offering_id JOIN academic_years y ON y.id=o.academic_year_id JOIN exams x ON x.offering_id=e.offering_id AND x.type<>'DEMO' LEFT JOIN last l ON l.enrollment_id=e.id AND l.exam_id=x.id
 WHERE e.ended_on IS NULL AND EXISTS (SELECT 1 FROM grade_releases r WHERE r.enrollment_id=e.id AND r.ended_at IS NULL) GROUP BY 1,2,3,4 ORDER BY 4,1,2,3`)
console.table(first)
await db.$disconnect()
