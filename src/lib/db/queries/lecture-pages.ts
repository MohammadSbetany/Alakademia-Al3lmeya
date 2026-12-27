import { Prisma } from '@/generated/prisma/client'
import type { Semester } from '@/generated/prisma/enums'
import type { Day, Now } from '@/lib/academics/calendar'
import { existingLectures, withAttendanceList } from './attendance-list'
import { LECTURE, type LectureRow } from './lectures'

// What the pages about lectures show. Every query for a teacher or a student has the permission in its conditions

type Tx = Prisma.TransactionClient

export const LECTURES_PER_PAGE = 20

/** A page number after the last page gives the last page */
const range = (page: number, total: Prisma.Sql) => Prisma.sql`LIMIT ${LECTURES_PER_PAGE} OFFSET LEAST(
  ${(page - 1) * LECTURES_PER_PAGE}::bigint, GREATEST((${total}) - 1, 0) / ${LECTURES_PER_PAGE} * ${LECTURES_PER_PAGE})`

export type Page<T> = { items: T[]; total: number; page: number; pages: number }

/** Every row has the number of all rows, so no row means that there is nothing at all */
function toPage<T extends { total: number }>(rows: T[], page: number): Page<Omit<T, 'total'>> {
  const total = rows[0]?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / LECTURES_PER_PAGE))
  return { items: rows.map(({ total: _, ...item }) => item), total, page: Math.min(page, pages), pages }
}

// ---- Conditions ----

const started = (now: Now) => Prisma.sql`(l.day, l.start_time) <= (${now.day}::date, ${now.time}::time)`
const ended = (now: Now) => Prisma.sql`(l.day, l.end_time) <= (${now.day}::date, ${now.time}::time)`

export const allOf = (conditions: Prisma.Sql[]): Prisma.Sql =>
  conditions.length > 0 ? Prisma.join(conditions, ' AND ') : Prisma.sql`true`

/** 9.1, 9.6, 11.4, 11.5: the lectures that this teacher may see */
export const taughtBy = (teacherId: string) => Prisma.sql`l.status <> 'MISTAKE' AND EXISTS (
  SELECT 1 FROM teacher_assignments a
  WHERE a.offering_id = l.offering_id AND a.teacher_id = ${teacherId}::uuid AND a.ended_on IS NULL)`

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

/**
 * One page of lectures with their state. Without `states` the page is chosen first, and only its 20 lists
 * are counted. With `states` every matching lecture is counted.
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
  const chosen = states
    ? existingLectures(where)
    : Prisma.sql`${existingLectures(where)} ${sorted} ${range(page, total)}`
  const rows = await tx.$queryRaw<(LectureItem & { total: number })[]>`
    ${withAttendanceList(chosen)},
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
    ),
    shown AS (SELECT * FROM states ${states ? Prisma.sql`WHERE state = ANY(${states})` : Prisma.empty})
    SELECT ${LECTURE}, shown.state, s.name AS subject, o.semester::text AS semester, (${total})::int AS total,
      l.day NOT BETWEEN CASE o.semester WHEN 'FIRST' THEN y.semester1_start ELSE y.semester2_start END
        AND CASE o.semester WHEN 'FIRST' THEN y.semester1_end ELSE y.semester2_end END AS outside,
      ARRAY(SELECT c.name FROM class_subjects cs JOIN classes c ON c.id = cs.class_id
        WHERE cs.offering_id = o.id AND cs.removed_at IS NULL ORDER BY c.name) AS classes,
      ARRAY(SELECT u.full_name FROM teacher_assignments a JOIN users u ON u.id = a.teacher_id
        WHERE a.offering_id = o.id AND a.ended_on IS NULL ORDER BY u.full_name) AS teachers
    FROM shown
    JOIN lectures l ON l.id = shown.id
    JOIN offerings o ON o.id = l.offering_id
    JOIN subjects s ON s.id = o.subject_id
    JOIN academic_years y ON y.id = o.academic_year_id
    ${sorted} ${states ? range(page, total) : Prisma.empty}`
  return toPage(rows, page)
}

/** 8.3: the number for the dashboard. The list itself comes from lecturePage() with the same condition */
export async function countMissing(tx: Tx, now: Now): Promise<number> {
  const [{ count }] = await tx.$queryRaw<{ count: number }[]>`
    ${withAttendanceList(existingLectures(endedLectures(now)))}
    SELECT count(*)::int AS count FROM (
      SELECT 1 FROM attendance_list GROUP BY lecture_id HAVING count(status) < count(*)
    ) AS missing`
  return count
}
