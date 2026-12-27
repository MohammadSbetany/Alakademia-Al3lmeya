import { Prisma } from '@/generated/prisma/client'
import type { ExamType, Semester } from '@/generated/prisma/enums'
import { hebronDay } from '@/lib/academics/calendar'
import { yearName } from '@/lib/academics/rules'
import { currentSemester, type ExamFilter } from '@/lib/exams/filter'
import { missingFor, type ExamState, type Missing } from '@/lib/exams/rules'
import { findYears } from './academic-lists'
import { stateOf } from './exam-release'
import { mayOpen, PAGE_SIZE, withYear, type RawYear, type Viewer } from './question-bank'

// What admin and teachers see of exams. The rights of a teacher are part of each query (14.3).
// No file for students may import this one

type Tx = Prisma.TransactionClient

/** 13.4. The midterm and the final have no name: their type is their name (7.4) */
export type ExamRow = {
  id: string
  type: ExamType
  name: string | null
  offeringId: string
  subjectId: string
  subject: string
  classes: string[]
  semester: Semester
  /** For example "2026-2027" */
  year: string
  state: ExamState
  startsAt: Date | null
  endsAt: Date | null
  durationMinutes: number | null
  questionCount: number
  /** What a draft needs before it can be published */
  missing: Missing[]
}
export type ExamPage = { rows: ExamRow[]; total: number; page: number; pages: number }

const and = (conditions: Prisma.Sql[]) => Prisma.join(conditions, ' AND ')
const EXAMS = Prisma.sql`exams e JOIN offerings o ON o.id = e.offering_id
  JOIN subjects s ON s.id = o.subject_id JOIN academic_years y ON y.id = o.academic_year_id`

const WEEK = 7 * 24 * 60 * 60_000
/** 13.2 */
const needsFollowUp = (now: Date) => Prisma.sql`(
  e.type <> 'DEMO' AND e.published_at IS NULL AND e.cancelled_at IS NULL
  AND (e.starts_at IS NULL OR e.starts_at <= ${new Date(now.getTime() + WEEK)}::timestamptz))`

function conditions(v: Viewer, f: ExamFilter, now: Date): Prisma.Sql {
  const found = [mayOpen(v)]
  if (f.offeringId) found.push(Prisma.sql`o.id = ${f.offeringId}::uuid`)
  if (f.year) found.push(Prisma.sql`y.id = ${f.year}::uuid`)
  if (f.semester) found.push(Prisma.sql`o.semester = ${f.semester}::"Semester"`)
  if (f.class) {
    found.push(Prisma.sql`EXISTS (SELECT 1 FROM class_subjects cs
      WHERE cs.offering_id = o.id AND cs.class_id = ${f.class}::uuid AND cs.removed_at IS NULL)`)
  }
  if (f.subject) found.push(Prisma.sql`s.id = ${f.subject}::uuid`)
  if (f.type) found.push(Prisma.sql`e.type = ${f.type}::"ExamType"`)
  if (f.state) found.push(Prisma.sql`${stateOf(now)} = ${f.state}`)
  if (f.followUp) found.push(needsFollowUp(now))
  return and(found)
}

async function findRows(tx: Tx, where: Prisma.Sql, now: Date, limit = Prisma.empty): Promise<ExamRow[]> {
  const rows = await tx.$queryRaw<RawYear<Omit<ExamRow, 'missing'>>[]>`
    SELECT e.id, e.type::text, e.name, o.id AS "offeringId", s.id AS "subjectId", s.name AS subject,
      ARRAY(SELECT c.name FROM class_subjects cs JOIN classes c ON c.id = cs.class_id
        WHERE cs.offering_id = o.id AND cs.removed_at IS NULL ORDER BY c.name) AS classes,
      o.semester::text, y.start_date::text AS "startDate", y.end_date::text AS "endDate", ${stateOf(now)} AS state,
      e.starts_at AS "startsAt", e.ends_at AS "endsAt", e.duration_minutes AS "durationMinutes",
      (SELECT count(*)::int FROM exam_questions eq WHERE eq.exam_id = e.id AND eq.state = 'IN') AS "questionCount"
    FROM ${EXAMS} WHERE ${where}
    ORDER BY y.start_date DESC, o.semester DESC, e.cancelled_at IS NOT NULL, e.starts_at NULLS FIRST,
      s.name, o.id, e.type, e.created_at, e.id
    ${limit}`
  return rows.map((row) => ({
    ...withYear(row), missing: row.state === 'DRAFT' ? missingFor(row, row.questionCount) : [],
  }))
}

/**
 * 13.1 to 13.6: the latest semester first, in it the exams without a date and then by their start. After the last
 * page comes the last page. The IDs of the filter are UUIDs (readExamsView()).
 */
export async function findExams(
  tx: Tx, v: Viewer, filter: ExamFilter, { page, now }: { page: number; now: Date }
): Promise<ExamPage> {
  const where = conditions(v, filter, now)
  const [{ total }] = await tx.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM ${EXAMS} WHERE ${where}`
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const shown = Math.min(page, pages)
  const limit = Prisma.sql`LIMIT ${PAGE_SIZE} OFFSET ${(shown - 1) * PAGE_SIZE}`
  return { rows: await findRows(tx, where, now, limit), total, page: shown, pages }
}

/**
 * The filter of the admin page, with the current semester when the address has neither a year nor a semester (13.1).
 * "Needs follow-up" is about all semesters, so that its list has as many exams as the number on the dashboard says.
 */
export async function withCurrentSemester(tx: Tx, filter: ExamFilter, now: Date): Promise<ExamFilter> {
  if (filter.year || (filter.followUp && !filter.semester)) return filter
  const current = currentSemester(await findYears(tx), hebronDay(now))
  return { ...filter, year: current?.year, semester: filter.semester ?? current?.semester }
}

/** 13.2: the number for the dashboard of admin */
export async function countFollowUp(tx: Tx, v: Viewer, now: Date): Promise<number> {
  const where = conditions(v, { followUp: true }, now)
  const [{ total }] = await tx.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM ${EXAMS} WHERE ${where}`
  return total
}

type Choice = { id: string; name: string }

/** What the filters offer. Teachers get only their subjects. The classes are those of the academic year `year` */
export async function examChoices(
  tx: Tx, v: Viewer, year?: string
): Promise<{ years: Choice[]; classes: Choice[]; subjects: Choice[] }> {
  const subjects = await tx.$queryRaw<Choice[]>`
    SELECT s.id, s.name FROM subjects s
    WHERE EXISTS (SELECT 1 FROM exams e JOIN offerings o ON o.id = e.offering_id WHERE o.subject_id = s.id AND ${mayOpen(v)})
    ORDER BY s.name, s.id`
  if (v.role !== 'ADMIN') return { years: [], classes: [], subjects }
  return {
    years: (await findYears(tx)).map((row) => ({ id: row.id, name: yearName(row) })),
    classes: year === undefined ? [] : await tx.class.findMany({
      where: { academicYearId: year }, select: { id: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
    }),
    subjects,
  }
}
