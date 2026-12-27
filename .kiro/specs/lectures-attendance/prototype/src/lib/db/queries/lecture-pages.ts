import { Prisma } from '@/generated/prisma/client'
import type { AttendanceStatus, LectureStatus, Semester } from '@/generated/prisma/enums'
import type { Now } from '@/lib/lectures/time'
import { existingLectures, withAttendanceList } from './attendance-list'
import { LECTURE, type LectureRow } from './lectures'

type Tx = Prisma.TransactionClient
export const PAGE = 20

/** The table of 8.2 */
export type LectureState = 'CANCELLED' | 'MISTAKE' | 'NOT_STARTED' | 'NO_STUDENTS' | 'NOT_RECORDED' | 'PARTLY' | 'RECORDED'

export const started = (now: Now) => Prisma.sql`(l.day, l.start_time) <= (${now.day}::date, ${now.time}::time)`
export const ended = (now: Now) => Prisma.sql`(l.day, l.end_time) <= (${now.day}::date, ${now.time}::time)`
/** 9.1, 9.6, 11.4, 11.5: lectures that this teacher may see */
export const taughtBy = (teacherId: string) => Prisma.sql`l.status <> 'MISTAKE' AND EXISTS (
  SELECT 1 FROM teacher_assignments a
  WHERE a.offering_id = l.offering_id AND a.teacher_id = ${teacherId}::uuid AND a.ended_on IS NULL)`
export const all = (parts: (Prisma.Sql | false | undefined | '')[]) => {
  const used = parts.filter((p) => p instanceof Prisma.Sql)
  return used.length > 0 ? Prisma.join(used, ' AND ') : Prisma.sql`true`
}

export type LectureItem = LectureRow & {
  subject: string; semester: Semester; classes: string[]; teachers: string[]
  state: LectureState
  /** 4.11 */
  outside: boolean
}

/**
 * One page of lectures with their state. Without `states` the page is chosen first,
 * and only its 20 lists are counted. With `states` every matching lecture is counted.
 */
export async function lecturePage(
  tx: Tx, input: { where: Prisma.Sql; states?: LectureState[]; order: 'ASC' | 'DESC'; page: number }, now: Now
): Promise<{ total: number; items: LectureItem[] }> {
  const direction = input.order === 'ASC' ? Prisma.sql`ASC` : Prisma.sql`DESC`
  const order = Prisma.sql`ORDER BY l.day ${direction}, l.start_time ${direction}, l.id`
  const range = Prisma.sql`${order} LIMIT ${PAGE} OFFSET ${(input.page - 1) * PAGE}`
  const byState = input.states !== undefined
  const items = await tx.$queryRaw<(LectureItem & { total: number })[]>`
    ${withAttendanceList(Prisma.sql`${existingLectures(input.where)} ${byState ? Prisma.empty : range}`)},
    counts AS (
      SELECT lecture_id, count(*) AS listed, count(status) AS recorded FROM attendance_list GROUP BY lecture_id
    ),
    states AS (
      SELECT l.id, CASE
        WHEN l.status = 'CANCELLED' THEN 'CANCELLED'
        WHEN l.status = 'MISTAKE' THEN 'MISTAKE'
        WHEN NOT ${started(now)} THEN 'NOT_STARTED'
        WHEN c.listed IS NULL THEN 'NO_STUDENTS'
        WHEN c.recorded = 0 THEN 'NOT_RECORDED'
        WHEN c.recorded < c.listed THEN 'PARTLY'
        ELSE 'RECORDED' END AS state
      FROM wanted w JOIN lectures l ON l.id = w.lecture_id LEFT JOIN counts c ON c.lecture_id = l.id
    )
    SELECT ${LECTURE}, st.state, s.name AS subject, o.semester::text AS semester, count(*) OVER ()::int AS total,
      l.day NOT BETWEEN CASE o.semester WHEN 'FIRST' THEN y.semester1_start ELSE y.semester2_start END
        AND CASE o.semester WHEN 'FIRST' THEN y.semester1_end ELSE y.semester2_end END AS outside,
      ARRAY(SELECT c.name FROM class_subjects cs JOIN classes c ON c.id = cs.class_id
        WHERE cs.offering_id = o.id AND cs.removed_at IS NULL ORDER BY c.name) AS classes,
      ARRAY(SELECT u.full_name FROM teacher_assignments a JOIN users u ON u.id = a.teacher_id
        WHERE a.offering_id = o.id AND a.ended_on IS NULL ORDER BY u.full_name) AS teachers
    FROM states st JOIN lectures l ON l.id = st.id JOIN offerings o ON o.id = l.offering_id
    JOIN subjects s ON s.id = o.subject_id JOIN academic_years y ON y.id = o.academic_year_id
    ${byState ? Prisma.sql`WHERE st.state = ANY(${input.states})` : Prisma.empty}
    ${byState ? range : order}`
  if (byState) return { total: items[0]?.total ?? 0, items: items.map(({ total: _, ...item }) => item) }
  const [{ total }] = await tx.$queryRaw<{ total: number }[]>`
    SELECT count(*)::int AS total FROM lectures l WHERE ${input.where}`
  return { total, items: items.map(({ total: _, ...item }) => item) }
}

/** 8.3: the number for the dashboard. The page itself uses lecturePage() with the same condition */
export const missingWhere = (now: Now) => Prisma.sql`l.status = 'SCHEDULED' AND ${ended(now)}`
export async function countMissing(tx: Tx, now: Now): Promise<number> {
  const [{ count }] = await tx.$queryRaw<{ count: number }[]>`
    ${withAttendanceList(existingLectures(missingWhere(now)))}
    SELECT count(*)::int AS count FROM (
      SELECT 1 FROM attendance_list GROUP BY lecture_id HAVING count(status) < count(*)) AS missing`
  return count
}

export type StudentCounts = { studentId: string; present: number; absent: number; notRecorded: number }

/** 8.5, 9.5: only lectures that have started and take place (4.7) */
export const countsByStudent = (tx: Tx, offeringId: string, studentIds: string[], now: Now) => tx.$queryRaw<StudentCounts[]>`
  ${withAttendanceList(existingLectures(Prisma.sql`
    l.offering_id = ${offeringId}::uuid AND l.status = 'SCHEDULED' AND ${started(now)}`))}
  SELECT student_id::text AS "studentId", count(*) FILTER (WHERE status = 'PRESENT')::int AS present,
    count(*) FILTER (WHERE status = 'ABSENT')::int AS absent, count(*) FILTER (WHERE status IS NULL)::int AS "notRecorded"
  FROM attendance_list WHERE student_id = ANY(${studentIds}::uuid[]) GROUP BY student_id`

export type StudentLecture = {
  id: string; day: string; start: string; end: string; cancelled: boolean
  /** Null while cancelled (4.7) */
  attendance: AttendanceStatus | null
  offeringId: string; subject: string; semester: Semester; classId: string; className: string; year: string
  /** 10.4, of the whole subject and class, not only of this page */
  present: number; absent: number; total: number
}

/** 10.6: a student whose enrollment ended sees only what was added to the site until the last day */
const VISIBLE = Prisma.sql`l.status <> 'MISTAKE' AND (
  a.status IS NOT NULL OR a.until = 'infinity' OR (l.created_at AT TIME ZONE 'Asia/Hebron')::date <= a.until)`

/** Requirement 10. `part`: the lectures that have not ended, or the ended ones grouped by class and subject */
export const studentLectures = (
  tx: Tx, studentId: string,
  input: { part: 'NEXT' | 'ENDED'; page: number; classId?: string; offeringId?: string }, now: Now
) => tx.$queryRaw<StudentLecture[]>`
  ${withAttendanceList(existingLectures(Prisma.sql`
    l.offering_id IN (SELECT e.offering_id FROM enrollments e WHERE e.student_id = ${studentId}::uuid)
    ${input.offeringId ? Prisma.sql`AND l.offering_id = ${input.offeringId}::uuid` : Prisma.empty}
    AND ${input.part === 'NEXT' ? Prisma.sql`NOT ${ended(now)}` : ended(now)}`), studentId)},
  visible AS (
    SELECT l.id, l.day, l.start_time, l.end_time, l.status = 'CANCELLED' AS cancelled, l.offering_id, m.class_id,
      CASE WHEN l.status = 'SCHEDULED' THEN a.status END AS attendance
    FROM attendance_list a JOIN lectures l ON l.id = a.lecture_id JOIN class_memberships m ON m.id = a.membership_id
    WHERE ${VISIBLE} ${input.classId ? Prisma.sql`AND m.class_id = ${input.classId}::uuid` : Prisma.empty}
  )
  SELECT v.id::text AS id, v.day::text AS day, to_char(v.start_time, 'HH24:MI') AS start, to_char(v.end_time, 'HH24:MI') AS end,
    v.cancelled, v.attendance::text AS attendance, v.offering_id::text AS "offeringId", s.name AS subject,
    o.semester::text AS semester, c.id::text AS "classId", c.name AS "className",
    extract(year FROM y.start_date)::text || '-' || extract(year FROM y.end_date)::text AS year,
    (count(*) FILTER (WHERE v.attendance = 'PRESENT') OVER one)::int AS present,
    (count(*) FILTER (WHERE v.attendance = 'ABSENT') OVER one)::int AS absent, (count(*) OVER ())::int AS total
  FROM visible v JOIN offerings o ON o.id = v.offering_id JOIN subjects s ON s.id = o.subject_id
  JOIN classes c ON c.id = v.class_id JOIN academic_years y ON y.id = c.academic_year_id
  WINDOW one AS (PARTITION BY v.class_id, v.offering_id)
  ORDER BY ${input.part === 'NEXT'
    ? Prisma.sql`v.day, v.start_time, v.id`
    : Prisma.sql`y.start_date DESC, c.name, c.id, o.semester DESC, s.name, o.id, v.day DESC, v.start_time DESC, v.id`}
  LIMIT ${PAGE} OFFSET ${(input.page - 1) * PAGE}`

/** 9.5: one student in the lectures of one offering that have started */
export const studentInOffering = (tx: Tx, offeringId: string, studentId: string, page: number, now: Now) => tx.$queryRaw<
  { id: string; day: string; start: string; end: string; status: LectureStatus; attendance: AttendanceStatus | null; total: number }[]>`
  ${withAttendanceList(existingLectures(Prisma.sql`
    l.offering_id = ${offeringId}::uuid AND l.status = 'SCHEDULED' AND ${started(now)}`), studentId)}
  SELECT ${LECTURE}, a.status::text AS attendance, (count(*) OVER ())::int AS total
  FROM attendance_list a JOIN lectures l ON l.id = a.lecture_id
  ORDER BY l.day DESC, l.start_time DESC, l.id LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`

export type AdminAttendance = {
  lectureId: string; day: string; start: string; end: string; status: LectureStatus; offeringId: string
  enrollmentId: string; membershipId: string; attendance: AttendanceStatus | null
  /** 5.7: recorded with a class that is marked as a mistake */
  mistake: boolean
}

/** 8.7: everything of one student, also what nobody else sees */
export const attendanceForAdmin = (tx: Tx, studentId: string, now: Now) => tx.$queryRaw<AdminAttendance[]>`
  ${withAttendanceList(existingLectures(Prisma.sql`
    l.offering_id IN (SELECT e.offering_id FROM enrollments e WHERE e.student_id = ${studentId}::uuid) AND ${started(now)}`), studentId)},
  everything AS (
    SELECT lecture_id, enrollment_id, membership_id, status, false AS mistake FROM attendance_list
    UNION ALL
    SELECT r.lecture_id, r.enrollment_id, r.membership_id, r.status, true FROM recorded r
    WHERE NOT EXISTS (SELECT 1 FROM attendance_list x WHERE x.lecture_id = r.lecture_id)
  )
  SELECT l.id::text AS "lectureId", l.day::text AS day, to_char(l.start_time, 'HH24:MI') AS start,
    to_char(l.end_time, 'HH24:MI') AS end, l.status::text AS status, l.offering_id::text AS "offeringId",
    e.enrollment_id::text AS "enrollmentId", e.membership_id::text AS "membershipId", e.status::text AS attendance, e.mistake
  FROM everything e JOIN lectures l ON l.id = e.lecture_id ORDER BY l.day DESC, l.start_time DESC, l.id`

export type SavedValue = { studentId: string; name: string; status: AttendanceStatus | null; savedBy: string; savedAt: Date; mistake: boolean }

/** 8.6 and 5.7: all values of one lecture, the last one first. Only for admin */
export const savedValues = (tx: Tx, lectureId: string) => tx.$queryRaw<SavedValue[]>`
  SELECT v.student_id::text AS "studentId", s.full_name AS name, v.status::text AS status, u.full_name AS "savedBy",
    v.saved_at AS "savedAt", m.mistake_action_id IS NOT NULL AS mistake
  FROM attendance_values v JOIN attendance r USING (lecture_id, student_id)
  JOIN class_memberships m ON m.id = r.membership_id JOIN users s ON s.id = v.student_id JOIN users u ON u.id = v.saved_by_id
  WHERE v.lecture_id = ${lectureId}::uuid ORDER BY s.full_name, v.student_id, v.saved_at DESC, v.id`
