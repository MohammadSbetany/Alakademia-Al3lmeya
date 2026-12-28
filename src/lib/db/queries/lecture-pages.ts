import { Prisma, type PrismaClient } from '@/generated/prisma/client'
import type { AttendanceStatus, Semester } from '@/generated/prisma/enums'
import type { Day, Now, Slot } from '@/lib/academics/calendar'
import { existingLectures, withAttendanceList, withOpenLists } from './attendance-list'
import { LECTURE, SLOT, type LectureRow } from './lectures'
import { range, toPage, type Page } from './pages'

// What the pages about lectures show. Every query for a teacher or a student has the permission in its conditions

export type { Page }
type Tx = Prisma.TransactionClient

// ---- Conditions ----

const started = (now: Now) => Prisma.sql`(l.day, l.start_time) <= (${now.day}::date, ${now.time}::time)`
const ended = (now: Now) => Prisma.sql`(l.day, l.end_time) <= (${now.day}::date, ${now.time}::time)`

export const allOf = (conditions: Prisma.Sql[]): Prisma.Sql =>
  conditions.length > 0 ? Prisma.join(conditions, ' AND ') : Prisma.sql`true`

/** 9.1, 9.6, 11.4, 11.5: the lectures that this teacher may see */
export const taughtBy = (teacherId: string) => Prisma.sql`l.status <> 'MISTAKE' AND EXISTS (
  SELECT 1 FROM teacher_assignments a
  WHERE a.offering_id = l.offering_id AND a.teacher_id = ${teacherId}::uuid AND a.ended_on IS NULL)`

/** An open assignment to this offering, or without it to any offering */
export const teaches = async (tx: Tx, teacherId: string, offeringId?: string): Promise<boolean> =>
  (await tx.teacherAssignment.findFirst({ where: { teacherId, offeringId, endedOn: null }, select: { id: true } })) !== null

export type LectureFilter = {
  id?: string
  offeringId?: string
  /** First and last day */
  from?: Day
  to?: Day
  classId?: string
  subjectId?: string
  teacherId?: string
}

/** 8.1. Classes and teachers are those that the page shows: without removed subjects and ended assignments */
export function lecturesWith({ id, offeringId, from, to, classId, subjectId, teacherId }: LectureFilter): Prisma.Sql {
  const conditions: Prisma.Sql[] = []
  if (id) conditions.push(Prisma.sql`l.id = ${id}::uuid`)
  if (offeringId) conditions.push(Prisma.sql`l.offering_id = ${offeringId}::uuid`)
  if (from) conditions.push(Prisma.sql`l.day >= ${from}::date`)
  if (to) conditions.push(Prisma.sql`l.day <= ${to}::date`)
  if (classId) conditions.push(Prisma.sql`l.offering_id IN (
    SELECT cs.offering_id FROM class_subjects cs WHERE cs.class_id = ${classId}::uuid AND cs.removed_at IS NULL)`)
  if (subjectId) conditions.push(Prisma.sql`l.offering_id IN (
    SELECT o.id FROM offerings o WHERE o.subject_id = ${subjectId}::uuid)`)
  if (teacherId) conditions.push(Prisma.sql`l.offering_id IN (
    SELECT a.offering_id FROM teacher_assignments a WHERE a.teacher_id = ${teacherId}::uuid AND a.ended_on IS NULL)`)
  return allOf(conditions)
}

/** 9.1. "Today" has also the lectures of today that have ended */
export const SECTIONS = {
  TODAY: (today: Day) => Prisma.sql`l.day = ${today}::date`,
  NEXT: (today: Day) => Prisma.sql`l.day > ${today}::date`,
  PAST: (today: Day) => Prisma.sql`l.day < ${today}::date`,
}

/** For the main pages: every lecture of today, and later ones only when they take place */
export const fromToday = (today: Day) =>
  Prisma.sql`(l.day >= ${today}::date AND (l.day = ${today}::date OR l.status = 'SCHEDULED'))`

/** 8.3, together with the states of MISSING */
export const endedLectures = (now: Now) => Prisma.sql`l.status = 'SCHEDULED' AND ${ended(now)}`

// ---- Lectures with their state ----

export const LECTURE_STATES = [
  'CANCELLED', 'MISTAKE', 'NOT_STARTED', 'NO_STUDENTS', 'NOT_RECORDED', 'PARTLY', 'RECORDED',
] as const
/** The table of 8.2 */
export type LectureState = (typeof LECTURE_STATES)[number]
export const MISSING: LectureState[] = ['NOT_RECORDED', 'PARTLY']

export type LectureItem = LectureRow & {
  subject: string
  semester: Semester
  classes: string[]
  teachers: string[]
  state: LectureState
  /** 4.11 */
  outside: boolean
}

/** Only the lectures that can have one of these states, so that not all years are looked at for every state */
function withStates(where: Prisma.Sql, states: LectureState[], now: Now): Prisma.Sql {
  const possible = states.map((state) => {
    if (state === 'CANCELLED' || state === 'MISTAKE') return Prisma.sql`l.status = ${state}::"LectureStatus"`
    return Prisma.sql`l.status = 'SCHEDULED' AND ${state === 'NOT_STARTED' ? Prisma.sql`NOT ` : Prisma.empty}${started(now)}`
  })
  return allOf([where, Prisma.sql`(${Prisma.join(possible, ' OR ')})`])
}

/**
 * One page of lectures with their state. Without `states` the page is chosen first, and only its 20 lists
 * are counted. With `states` every lecture that can have one of them is looked at, most of them without their list.
 */
export async function lecturePage(
  tx: Tx,
  { where, states, order, page }: { where: Prisma.Sql; states?: LectureState[]; order: 'ASC' | 'DESC'; page: number },
  now: Now
): Promise<Page<LectureItem>> {
  const direction = order === 'ASC' ? Prisma.sql`ASC` : Prisma.sql`DESC`
  const sorted = Prisma.sql`ORDER BY l.day ${direction}, l.start_time ${direction}, l.id`
  const total = states
    ? Prisma.sql`SELECT count(*) FROM shown`
    : Prisma.sql`SELECT count(*) FROM lectures l WHERE ${where}`
  const lists = states
    ? withOpenLists(withStates(where, states, now))
    : withAttendanceList(Prisma.sql`${existingLectures(where)} ${sorted} ${range(page, total)}`)
  const rows = await tx.$queryRaw<(LectureItem & { total: number })[]>`
    ${lists},
    counts AS (
      SELECT w.lecture_id, count(a.lecture_id) AS listed, count(a.status) AS recorded
      FROM wanted w LEFT JOIN attendance_list a USING (lecture_id) GROUP BY w.lecture_id
      ${states ? Prisma.sql`UNION ALL SELECT lecture_id, recorded, recorded FROM settled` : Prisma.empty}
    ),
    states AS (
      SELECT l.id, CASE
        WHEN l.status = 'CANCELLED' THEN 'CANCELLED'
        WHEN l.status = 'MISTAKE' THEN 'MISTAKE'
        WHEN NOT ${started(now)} THEN 'NOT_STARTED'
        WHEN c.listed = 0 THEN 'NO_STUDENTS'
        WHEN c.recorded = 0 THEN 'NOT_RECORDED'
        WHEN c.recorded < c.listed THEN 'PARTLY'
        ELSE 'RECORDED' END AS state
      FROM counts c JOIN lectures l ON l.id = c.lecture_id
    ),
    shown AS (SELECT * FROM states ${states ? Prisma.sql`WHERE state = ANY(${states})` : Prisma.empty}),
    -- Before the names, or a late page would look them up for every lecture that it skips
    cut AS (SELECT l.id, shown.state FROM shown JOIN lectures l USING (id) ${sorted} ${states ? range(page, total) : Prisma.empty})
    SELECT ${LECTURE}, cut.state, s.name AS subject, o.semester::text AS semester, (${total})::int AS total,
      l.day NOT BETWEEN CASE o.semester WHEN 'FIRST' THEN y.semester1_start ELSE y.semester2_start END
        AND CASE o.semester WHEN 'FIRST' THEN y.semester1_end ELSE y.semester2_end END AS outside,
      ARRAY(SELECT c.name FROM class_subjects cs JOIN classes c ON c.id = cs.class_id
        WHERE cs.offering_id = o.id AND cs.removed_at IS NULL ORDER BY c.name) AS classes,
      ARRAY(SELECT u.full_name FROM teacher_assignments a JOIN users u ON u.id = a.teacher_id
        WHERE a.offering_id = o.id AND a.ended_on IS NULL ORDER BY u.full_name) AS teachers
    FROM cut
    JOIN lectures l ON l.id = cut.id
    JOIN offerings o ON o.id = l.offering_id
    JOIN subjects s ON s.id = o.subject_id
    JOIN academic_years y ON y.id = o.academic_year_id
    ${sorted}`
  return toPage(rows, page)
}

/** 8.3: the number for the dashboard. The list itself comes from lecturePage() with the same condition */
export async function countMissing(tx: Tx, now: Now): Promise<number> {
  const [{ count }] = await tx.$queryRaw<{ count: number }[]>`
    ${withOpenLists(endedLectures(now))}
    SELECT count(*)::int AS count FROM (
      SELECT 1 FROM attendance_list GROUP BY lecture_id HAVING count(status) < count(*)
    ) AS missing`
  return count
}

// ---- One student ----

export type Counts = { present: number; late: number; absent: number; notRecorded: number }

const COUNTS = Prisma.sql`count(*) FILTER (WHERE status = 'PRESENT')::int AS present,
  count(*) FILTER (WHERE status = 'LATE')::int AS late, count(*) FILTER (WHERE status = 'ABSENT')::int AS absent, count(*) FILTER (WHERE status IS NULL)::int AS "notRecorded"`

/** Lectures that count in totals: they have started and take place (4.7) */
const counted = (now: Now) => Prisma.sql`l.status = 'SCHEDULED' AND ${started(now)}`

/**
 * 8.5, 9.5: a student without such a lecture is not in the result. `teacherId` is null for admin,
 * and a teacher without an open assignment gets nothing.
 */
export const countsByStudent = (
  tx: Tx,
  { offeringId, studentIds, teacherId }: { offeringId: string; studentIds: string[]; teacherId: string | null },
  now: Now
) => tx.$queryRaw<(Counts & { studentId: string })[]>`
  ${withAttendanceList(existingLectures(allOf([
    lecturesWith({ offeringId }), counted(now), ...(teacherId === null ? [] : [taughtBy(teacherId)]),
  ])))}
  SELECT student_id::text AS "studentId", ${COUNTS}
  FROM attendance_list WHERE student_id = ANY(${studentIds}::uuid[]) GROUP BY student_id`

/** 9.5: null, unless the teacher has an open assignment and the offering page shows this student (AS 19.3) */
export async function findTaughtStudent(
  tx: Tx,
  { offeringId, studentId, teacherId }: { offeringId: string; studentId: string; teacherId: string }
) {
  const enrollment = await tx.enrollment.findFirst({
    where: { offeringId, studentId, endedOn: null, offering: { assignments: { some: { teacherId, endedOn: null } } } },
    select: {
      membership: { select: { student: { select: { fullName: true } }, class: { select: { name: true } } } },
      offering: { select: { semester: true, subject: { select: { name: true } } } },
    },
  })
  if (!enrollment) return null
  const { membership, offering } = enrollment
  return {
    name: membership.student.fullName,
    className: membership.class.name,
    subject: offering.subject.name,
    semester: offering.semester,
  }
}

export type TaughtLecture = Slot & { attendance: AttendanceStatus | null }

/** 9.5: one student in the lectures of one offering that have started. The conditions are those of findTaughtStudent() */
export async function studentInOffering(
  tx: Tx,
  { offeringId, studentId, teacherId, page }: { offeringId: string; studentId: string; teacherId: string; page: number },
  now: Now
): Promise<Page<TaughtLecture>> {
  const where = allOf([
    lecturesWith({ offeringId }), counted(now), taughtBy(teacherId),
    Prisma.sql`EXISTS (SELECT 1 FROM enrollments e
      WHERE e.offering_id = l.offering_id AND e.student_id = ${studentId}::uuid AND e.ended_on IS NULL)`,
  ])
  const rows = await tx.$queryRaw<(TaughtLecture & { total: number })[]>`
    ${withAttendanceList(existingLectures(where), studentId)}
    SELECT ${SLOT}, a.status::text AS attendance, (count(*) OVER ())::int AS total
    FROM attendance_list a JOIN lectures l ON l.id = a.lecture_id
    ORDER BY l.day DESC, l.start_time DESC, l.id ${range(page, Prisma.sql`SELECT count(*) FROM attendance_list`)}`
  return toPage(rows, page)
}

export type StudentLecture = Slot & {
  cancelled: boolean
  /** Null while cancelled (4.7) */
  attendance: AttendanceStatus | null
  offeringId: string
  subject: string
  semester: Semester
  classId: string
  className: string
  /** First and last day of the academic year */
  startDate: Day
  endDate: Day
  /** 10.4: of the whole subject in this class, not only of this page */
  present: number
  late: number
  absent: number
}

/**
 * Requirement 10. `part`: the lectures that have not ended, from the nearest, or the ended ones by class and subject.
 * 'SOON' is 'NEXT' with fromToday(), for the main page.
 * A student whose enrollment ended sees only what was added to the site until the last day, and what was recorded (10.6).
 */
export async function studentLectures(
  tx: Tx,
  studentId: string,
  { part, page, classId, offeringId }: { part: 'NEXT' | 'SOON' | 'ENDED'; page: number; classId?: string; offeringId?: string },
  now: Now
): Promise<Page<StudentLecture>> {
  const where = allOf([
    Prisma.sql`l.status <> 'MISTAKE'`,
    Prisma.sql`l.offering_id IN (SELECT e.offering_id FROM enrollments e WHERE e.student_id = ${studentId}::uuid)`,
    lecturesWith({ offeringId }),
    part === 'ENDED' ? ended(now) : Prisma.sql`NOT ${ended(now)}`,
    ...(part === 'SOON' ? [fromToday(now.day)] : []),
  ])
  const order = part === 'ENDED'
    ? Prisma.sql`y.start_date DESC, c.name, c.id, o.semester DESC, s.name, o.id, v.day DESC, v.start_time DESC, v.id`
    : Prisma.sql`v.day, v.start_time, v.id`
  const rows = await tx.$queryRaw<(StudentLecture & { total: number })[]>`
    ${withAttendanceList(existingLectures(where), studentId)},
    visible AS (
      SELECT l.*, m.class_id, CASE WHEN l.status = 'SCHEDULED' THEN a.status END AS attendance
      FROM attendance_list a
      JOIN lectures l ON l.id = a.lecture_id
      JOIN class_memberships m ON m.id = a.membership_id
      WHERE (a.status IS NOT NULL OR (l.created_at AT TIME ZONE 'Asia/Hebron')::date <= a.until)
        ${classId ? Prisma.sql`AND m.class_id = ${classId}::uuid` : Prisma.empty}
    )
    SELECT v.day::text AS day, to_char(v.start_time, 'HH24:MI') AS start, to_char(v.end_time, 'HH24:MI') AS end,
      v.status = 'CANCELLED' AS cancelled, v.attendance::text AS attendance, v.offering_id::text AS "offeringId",
      s.name AS subject, o.semester::text AS semester, c.id::text AS "classId", c.name AS "className",
      y.start_date::text AS "startDate", y.end_date::text AS "endDate",
      (count(*) FILTER (WHERE v.attendance = 'PRESENT') OVER one)::int AS present,
      (count(*) FILTER (WHERE v.attendance = 'LATE') OVER one)::int AS late,
      (count(*) FILTER (WHERE v.attendance = 'ABSENT') OVER one)::int AS absent, (count(*) OVER ())::int AS total
    FROM visible v
    JOIN offerings o ON o.id = v.offering_id
    JOIN subjects s ON s.id = o.subject_id
    JOIN classes c ON c.id = v.class_id
    JOIN academic_years y ON y.id = c.academic_year_id
    WINDOW one AS (PARTITION BY v.class_id, v.offering_id)
    ORDER BY ${order} ${range(page, Prisma.sql`SELECT count(*) FROM visible`)}`
  return toPage(rows, page)
}

// ---- Only for admin ----

/**
 * 8.7: all attendance of one student, in `everything`. `mistake`: recorded with a class that is marked as a mistake,
 * so nobody else sees it (5.7). A lecture that is a mistake itself is there only with a recorded status.
 */
const everythingOf = (studentId: string, now: Now) => Prisma.sql`
  ${withAttendanceList(existingLectures(allOf([
    started(now),
    Prisma.sql`l.offering_id IN (SELECT e.offering_id FROM enrollments e WHERE e.student_id = ${studentId}::uuid)`,
  ])), studentId)},
  everything AS (
    SELECT a.lecture_id, a.enrollment_id, a.membership_id, a.status, false AS mistake
    FROM attendance_list a JOIN lectures l ON l.id = a.lecture_id
    WHERE l.status <> 'MISTAKE' OR a.status IS NOT NULL
    UNION ALL
    SELECT r.lecture_id, r.enrollment_id, r.membership_id, r.status, true
    FROM recorded r WHERE NOT EXISTS (SELECT 1 FROM attendance_list a WHERE a.lecture_id = r.lecture_id)
  )`

/** 8.7: the totals of every enrollment that has started lectures. Those of a class marked as a mistake are apart */
export const countsByEnrollment = (tx: Tx, studentId: string, now: Now) =>
  tx.$queryRaw<(Counts & { enrollmentId: string; mistake: boolean })[]>`
    ${everythingOf(studentId, now)}
    SELECT e.enrollment_id::text AS "enrollmentId", e.mistake, ${COUNTS}
    FROM (
      SELECT x.* FROM everything x JOIN lectures l ON l.id = x.lecture_id WHERE l.status = 'SCHEDULED'
    ) e
    GROUP BY e.enrollment_id, e.mistake ORDER BY e.enrollment_id, e.mistake`

export type EnrollmentLecture = LectureRow & { attendance: AttendanceStatus | null; className: string; mistake: boolean }

/** 8.7: the lectures of one enrollment, newest first. Nothing for an enrollment of another student */
export async function enrollmentLectures(
  tx: Tx,
  { studentId, enrollmentId, page }: { studentId: string; enrollmentId: string; page: number },
  now: Now
): Promise<Page<EnrollmentLecture>> {
  const mine = Prisma.sql`e.enrollment_id = ${enrollmentId}::uuid`
  const rows = await tx.$queryRaw<(EnrollmentLecture & { total: number })[]>`
    ${everythingOf(studentId, now)}
    SELECT ${LECTURE}, e.status::text AS attendance, c.name AS "className", e.mistake, (count(*) OVER ())::int AS total
    FROM everything e
    JOIN lectures l ON l.id = e.lecture_id
    JOIN class_memberships m ON m.id = e.membership_id
    JOIN classes c ON c.id = m.class_id
    WHERE ${mine}
    ORDER BY l.day DESC, l.start_time DESC, l.id ${range(page, Prisma.sql`SELECT count(*) FROM everything e WHERE ${mine}`)}`
  return toPage(rows, page)
}

export type SavedValue = {
  studentId: string
  name: string
  status: AttendanceStatus | null
  savedBy: string
  savedAt: Date
  /** 5.7: only admin sees it */
  mistake: boolean
}

/** 8.6 and 5.7: every value of one lecture, by student, the last one first */
export const savedValues = (tx: Tx, lectureId: string) => tx.$queryRaw<SavedValue[]>`
  ${withAttendanceList(existingLectures(lecturesWith({ id: lectureId })))}
  SELECT v.student_id::text AS "studentId", s.full_name AS name, v.status::text AS status, u.full_name AS "savedBy",
    v.saved_at AS "savedAt", m.mistake_action_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM attendance_list a WHERE a.student_id = v.student_id) AS mistake
  FROM attendance_values v
  JOIN attendance r USING (lecture_id, student_id)
  JOIN class_memberships m ON m.id = r.membership_id
  JOIN users s ON s.id = v.student_id
  JOIN users u ON u.id = v.saved_by_id
  WHERE v.lecture_id = ${lectureId}::uuid
  ORDER BY s.full_name, v.student_id, v.saved_at DESC, v.id`

/** The title of the page of one enrollment. Null: no student with this ID. No subject: not an enrollment of theirs */
export async function findStudentEnrollment(tx: Tx, studentId: string, enrollmentId: string | null) {
  const student = await tx.user.findFirst({ where: { id: studentId, role: 'STUDENT' }, select: { fullName: true } })
  if (!student) return null
  const enrollment = enrollmentId === null ? null : await tx.enrollment.findFirst({
    where: { id: enrollmentId, studentId },
    select: { offering: { select: { semester: true, subject: { select: { name: true } } } } },
  })
  return { name: student.fullName, offering: enrollment?.offering }
}

/** The title of the pages that add lectures. Classes as in the list of lectures */
export const findLectureOffering = (tx: Tx, id: string) =>
  tx.offering.findUnique({
    where: { id },
    select: {
      id: true, semester: true, subjectId: true, subject: { select: { name: true } },
      classSubjects: { where: { removedAt: null }, select: { class: { select: { name: true } } }, orderBy: { class: { name: 'asc' } } },
    },
  })

/** What the filters of the admin list offer. Three queries at once, so never in a transaction: it has only one connection */
export const findFilterChoices = (db: PrismaClient) =>
  Promise.all([
    db.class.findMany({
      select: { id: true, name: true, academicYear: { select: { startDate: true, endDate: true } } },
      orderBy: [{ academicYear: { startDate: 'desc' } }, { name: 'asc' }],
    }),
    db.subject.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    db.user.findMany({ where: { role: 'TEACHER' }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } }),
  ])
