import { Prisma } from '@/generated/prisma/client'
import type { AttendanceStatus } from '@/generated/prisma/enums'
import { existingLectures, withAttendanceList } from './attendance-list'
import { LECTURE, type LectureRow } from './lectures'

type Tx = Prisma.TransactionClient

/** Null for a wrong ID. With a teacher also without an open assignment, and for a lecture marked as a mistake */
export async function lockForRecording(tx: Tx, id: string, teacherId: string | null): Promise<LectureRow | null> {
  const allowed = teacherId === null ? Prisma.empty : Prisma.sql`AND l.status <> 'MISTAKE' AND EXISTS (
    SELECT 1 FROM teacher_assignments a
    WHERE a.offering_id = l.offering_id AND a.teacher_id = ${teacherId}::uuid AND a.ended_on IS NULL)`
  const lock = () => tx.$queryRaw<LectureRow[]>`
    SELECT ${LECTURE} FROM lectures l WHERE l.id = ${id}::uuid ${allowed} FOR NO KEY UPDATE`
  let [row] = await lock()
  // A query that waits still sees the assignments from before the wait. Now it has the lock, so this one does not wait
  if (row && teacherId !== null) [row] = await lock()
  return row ?? null
}

export type Recordable = {
  studentId: string
  name: string
  enrollmentId: string
  membershipId: string
  classId: string
  className: string
  status: AttendanceStatus | null
  /** On the list by the dates of the enrollment. Only for admin, because false tells that a student left (9.4) */
  listed: boolean
  /** On the list, also only because of recorded attendance (5.4). False: one of the other students of 5.10 */
  shown: boolean
}

/** The list of one lecture by name (7.1), for admin also the other students of the offering (5.10) */
export const loadRecordable = (tx: Tx, lectureId: string, withOthers: boolean) => tx.$queryRaw<Recordable[]>`
  ${withAttendanceList(existingLectures(Prisma.sql`l.id = ${lectureId}::uuid`))},
  everyone AS (
    SELECT student_id, enrollment_id, membership_id, status, listed, true AS shown FROM attendance_list
    ${withOthers ? Prisma.sql`UNION ALL (
      -- With the class that is nearest to the lecture day
      SELECT DISTINCT ON (a.student_id) a.student_id, a.enrollment_id, a.membership_id, NULL, false, false
      FROM attended a CROSS JOIN wanted w
      WHERE NOT EXISTS (SELECT 1 FROM attendance_list x WHERE x.student_id = a.student_id)
        AND NOT EXISTS (SELECT 1 FROM recorded r WHERE r.student_id = a.student_id) -- Those of 5.7
      -- to_day can be infinite, and no number of days comes from that
      ORDER BY a.student_id, CASE WHEN w.day < a.from_day THEN a.from_day - w.day ELSE w.day - LEAST(a.to_day, w.day) END,
        a.created_at DESC
    )` : Prisma.empty}
  )
  SELECT e.student_id::text AS "studentId", u.full_name AS name, e.enrollment_id::text AS "enrollmentId",
    e.membership_id::text AS "membershipId", c.id::text AS "classId", c.name AS "className", e.status::text AS status,
    e.listed, e.shown
  FROM everyone e
  JOIN users u ON u.id = e.student_id
  JOIN class_memberships m ON m.id = e.membership_id
  JOIN classes c ON c.id = m.class_id
  ORDER BY u.full_name, u.id`

export type ValueToSave = Pick<Recordable, 'studentId' | 'enrollmentId' | 'membershipId' | 'status'>

/** Two statements for any number of students. The history gets the same values */
export async function saveValues(
  tx: Tx, lectureId: string, values: ValueToSave[], savedById: string, now: Date
): Promise<void> {
  const of = <K extends keyof ValueToSave>(key: K) => values.map((value) => value[key])
  await tx.$executeRaw`
    INSERT INTO attendance (lecture_id, student_id, enrollment_id, membership_id, status, created_at, updated_at)
    SELECT ${lectureId}::uuid, v.*, ${now}, ${now} FROM unnest(
      ${of('studentId')}::uuid[], ${of('enrollmentId')}::uuid[], ${of('membershipId')}::uuid[],
      ${of('status')}::"AttendanceStatus"[]
    ) AS v
    ON CONFLICT (lecture_id, student_id) DO UPDATE SET status = EXCLUDED.status, updated_at = EXCLUDED.updated_at,
      enrollment_id = EXCLUDED.enrollment_id, membership_id = EXCLUDED.membership_id`
  await tx.attendanceValue.createMany({
    data: values.map(({ studentId, status }) => ({ lectureId, studentId, status, savedById, savedAt: now })),
  })
}
