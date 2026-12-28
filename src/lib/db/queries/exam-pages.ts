import { Prisma } from '@/generated/prisma/client'
import type { ExamType, IntroType, MakeupDecision, Semester } from '@/generated/prisma/enums'
import { hebronDay } from '@/lib/academics/calendar'
import { isId } from '@/lib/academics/input'
import { yearName } from '@/lib/academics/rules'
import { currentSemester, type ExamFilter } from '@/lib/exams/filter'
import { missingFor, type ExamState, type Missing } from '@/lib/exams/rules'
import type { Difficulty } from '@/lib/question-bank/content'
import { findYears } from './academic-lists'
import { startedStudents } from './exam-attempts'
import { examReleases, stateOf } from './exam-release'
import { classNames, mayOpen, PAGE_SIZE, usesOf, withYear, type ExamUse, type RawYear, type Viewer } from './question-bank'

// What admin and teachers see of exams. The rights of a teacher are part of each query (14.3).
// This file reads answer_keys. No file for students may import it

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
  /** 9.4: the start or the end is outside the dates of the semester, which can change after the exam was planned */
  outside: boolean
  questionCount: number
  /** What a draft needs before it can be published */
  missing: Missing[]
}
export type ExamPage = { rows: ExamRow[]; total: number; page: number; pages: number }

const and = (conditions: Prisma.Sql[]) => Prisma.join(conditions, ' AND ')
/** After the last page comes the last page */
function pageOf(page: number, total: number) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const shown = Math.min(page, pages)
  return { page: shown, pages, limit: Prisma.sql`LIMIT ${PAGE_SIZE} OFFSET ${(shown - 1) * PAGE_SIZE}` }
}

const EXAMS = Prisma.sql`exams e JOIN offerings o ON o.id = e.offering_id
  JOIN subjects s ON s.id = o.subject_id JOIN academic_years y ON y.id = o.academic_year_id`

/** The moments at which the semester of an exam starts and is over */
const semesterStart = Prisma.sql`(CASE o.semester WHEN 'FIRST' THEN y.semester1_start ELSE y.semester2_start END::timestamp AT TIME ZONE 'Asia/Hebron')`
const semesterOver = Prisma.sql`((CASE o.semester WHEN 'FIRST' THEN y.semester1_end ELSE y.semester2_end END + 1)::timestamp AT TIME ZONE 'Asia/Hebron')`
/** As outsideDays(): an end at midnight belongs to the day before. False without a date. A draft can have only one of them */
const isOutside = Prisma.sql`COALESCE(e.starts_at < ${semesterStart} OR e.starts_at >= ${semesterOver}
  OR e.ends_at <= ${semesterStart} OR e.ends_at > ${semesterOver}, false)`

const studentsOf = (condition: Prisma.Sql) => Prisma.sql`EXISTS (
  SELECT 1 FROM enrollments n JOIN class_memberships cm ON cm.id = n.membership_id
  WHERE n.offering_id = o.id AND n.ended_on IS NULL AND cm.mistake_action_id IS NULL AND ${condition})`
/**
 * Every student of the offering has a final grade. False without students. They are those of the release page (grades 6.3).
 * It stops at the first student without one, and never reads the releases of all years for each exam
 */
const allReleased = Prisma.sql`(${studentsOf(Prisma.sql`true`)} AND NOT ${studentsOf(Prisma.sql`
  NOT EXISTS (SELECT 1 FROM grade_releases r WHERE r.enrollment_id = n.id AND r.ended_at IS NULL)`)})`

const WEEK = 7 * 24 * 60 * 60_000
/** 13.2. The draft of an exam on paper stays a draft for ever, so it is done when all students have their final grade */
const needsFollowUp = (now: Date) => Prisma.sql`(
  e.type <> 'DEMO' AND e.published_at IS NULL AND e.cancelled_at IS NULL
  AND (e.starts_at IS NULL OR e.starts_at <= ${new Date(now.getTime() + WEEK)}::timestamptz)
  AND NOT ${allReleased})`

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
      ${classNames} AS classes,
      o.semester::text, y.start_date::text AS "startDate", y.end_date::text AS "endDate", ${stateOf(now)} AS state,
      e.starts_at AS "startsAt", e.ends_at AS "endsAt", e.duration_minutes AS "durationMinutes",
      ${isOutside} AS outside,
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
 * 13.1 to 13.6: the latest semester first, in it the exams without a date and then by their start.
 * The IDs of the filter are UUIDs (readExamsView()).
 */
export async function findExams(
  tx: Tx, v: Viewer, filter: ExamFilter, { page, now }: { page: number; now: Date }
): Promise<ExamPage> {
  const where = conditions(v, filter, now)
  const [{ total }] = await tx.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM ${EXAMS} WHERE ${where}`
  const { limit, ...shown } = pageOf(page, total)
  return { rows: await findRows(tx, where, now, limit), total, ...shown }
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

export type TeacherWork = { offeringId: string; type: ExamType; name: string | null; subject: string; classes: string[] } & (
  /** An exam with a date that needs follow-up (13.2): the teacher adds the questions and publishes it */
  | { kind: 'EXAM'; examId: string; startsAt: Date }
  /** The final exam or the semester is over, and so many students have neither an activities grade nor a final grade */
  | { kind: 'ACTIVITIES'; students: number }
)

/** What waits for a teacher, for the main page: only in offerings with an open assignment. A draft without a date waits for admin */
export function teacherWork(tx: Tx, teacherId: string, now: Date): Promise<TeacherWork[]> {
  const mine = mayOpen({ id: teacherId, role: 'TEACHER' })
  return tx.$queryRaw<TeacherWork[]>`
    SELECT 'EXAM' AS kind, e.id AS "examId", o.id AS "offeringId", e.type::text, e.name, s.name AS subject, ${classNames} AS classes,
      e.starts_at AS "startsAt", NULL::int AS students
    FROM ${EXAMS} WHERE ${mine} AND e.starts_at IS NOT NULL AND ${needsFollowUp(now)}
    UNION ALL
    SELECT 'ACTIVITIES', NULL, o.id, e.type::text, NULL, s.name, ${classNames}, NULL, without.students
    FROM ${EXAMS}
    CROSS JOIN LATERAL (
      SELECT count(*)::int AS students FROM enrollments n JOIN class_memberships cm ON cm.id = n.membership_id
      WHERE n.offering_id = o.id AND n.ended_on IS NULL AND cm.mistake_action_id IS NULL AND n.transferred_from_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM grade_releases r WHERE r.enrollment_id = n.id AND r.ended_at IS NULL)
        AND (
          SELECT g.value FROM entered_grades g WHERE g.enrollment_id = n.id AND g.exam_id IS NULL ORDER BY g.number DESC LIMIT 1
        ) IS NULL
    ) without
    WHERE ${mine} AND e.type = 'FINAL' AND o.activities_percentage > 0 AND without.students > 0
      AND (e.ends_at <= ${now}::timestamptz OR ${semesterOver} <= ${now}::timestamptz)
    ORDER BY "startsAt" NULLS LAST, subject, "offeringId"`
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

// ---- One exam ----

/** For the pages below an exam. Null: a wrong ID, or an exam that this teacher may not open, which looks the same */
export async function findExam(tx: Tx, v: Viewer, id: string, now: Date): Promise<ExamRow | null> {
  if (!isId(id)) return null
  const [exam] = await findRows(tx, and([mayOpen(v), Prisma.sql`e.id = ${id}::uuid`]), now)
  return exam ?? null
}

export type ExamPageQuestion = {
  /** The question in this exam. `questionId` is the one in the bank */
  id: string
  questionId: string
  version: number
  /** 8.9: the newer version in the bank. Null: there is none, or a student has started */
  newerVersion: number | null
  points: string
  text: string
  options: string[]
  optionKeys: number[]
  correctKey: number
  difficulty: Difficulty
  /** 4.6 */
  hidden: boolean
  /** 10.5: taken out by a correction. It does not count, and only admin gets it */
  removed: boolean
  /** 2.7: other exams that the viewer may open */
  uses: ExamUse[]
  /** 2.7: in a released exam of another teacher, without details */
  usedElsewhere: boolean
}

async function questionsOf(tx: Tx, v: Viewer, examId: string, started: boolean, now: Date): Promise<ExamPageQuestion[]> {
  const rows = await tx.$queryRaw<(Omit<ExamPageQuestion, 'uses'> & { uses: RawYear<ExamUse>[] })[]>`
    SELECT i.id, i.question_id AS "questionId", i.version,
      CASE WHEN q.version > i.version AND NOT ${started} THEN q.version END AS "newerVersion",
      trim_scale(i.points)::text AS points, x.text, x.options, x.option_keys AS "optionKeys",
      k.correct_key AS "correctKey", k.difficulty::text, q.hidden_at IS NOT NULL AS hidden, i.state = 'REMOVED' AS removed,
      ${usesOf(v, examId, now)}
    FROM exam_questions i
    JOIN exams e ON e.id = i.exam_id
    JOIN questions q ON q.id = i.question_id
    JOIN question_versions x ON x.question_id = i.question_id AND x.number = i.version
    JOIN answer_keys k ON k.question_id = i.question_id AND k.number = i.version
    WHERE i.exam_id = ${examId}::uuid AND ${mayOpen(v)}
      AND ${v.role === 'ADMIN' ? Prisma.sql`i.state <> 'DROPPED'` : Prisma.sql`i.state = 'IN'`}
    ORDER BY i.position, i.id`
  return rows.map(({ uses, ...row }) => ({ ...row, uses: uses.map(withYear) }))
}

/**
 * 7.7: where the student `student` takes the offering `offering`, from the saved enrollment: the class now, or the
 * last one. The same times as offeringAccess(), so nothing for a student who was only there by mistake.
 */
const placeOf = (student: Prisma.Sql, offering: Prisma.Sql) => Prisma.sql`LATERAL (
  SELECT c.name AS class_name, COALESCE(t.ended_on, m.ended_on) AS ended_on
  FROM (
    SELECT n.membership_id, n.ended_on, n.created_at FROM enrollments n
    WHERE n.student_id = ${student} AND n.offering_id = ${offering}
    UNION ALL
    SELECT v.from_membership_id, v.moved_on, v.created_at FROM enrollment_moves v JOIN enrollments n ON n.id = v.enrollment_id
    WHERE n.student_id = ${student} AND n.offering_id = ${offering}
  ) t
  JOIN class_memberships m ON m.id = t.membership_id AND m.mistake_action_id IS NULL
  JOIN classes c ON c.id = m.class_id
  ORDER BY COALESCE(t.ended_on, m.ended_on) DESC NULLS FIRST, t.created_at DESC, m.id LIMIT 1
) place`

/** 11.11: what the teachers of the offering see. `className` is null when the enrollment was a mistake after all */
type MakeupDates = { name: string; className: string | null; startsAt: Date; endsAt: Date }
export type ExamPageMakeup = MakeupDates & {
  /** Null for a teacher */
  admin: { id: string; studentId: string; withdrawnAt: Date | null; started: boolean } | null
}

async function makeupsOf(tx: Tx, v: Viewer, examId: string, started: Set<string | null>): Promise<ExamPageMakeup[]> {
  const isAdmin = v.role === 'ADMIN'
  const rows = await tx.$queryRaw<(MakeupDates & { id: string; studentId: string; withdrawnAt: Date | null })[]>`
    SELECT m.id, m.student_id AS "studentId", u.full_name AS name, place.class_name AS "className",
      m.starts_at AS "startsAt", m.ends_at AS "endsAt", m.withdrawn_at AS "withdrawnAt"
    FROM exam_makeups m
    JOIN exams e ON e.id = m.exam_id
    JOIN users u ON u.id = m.student_id
    LEFT JOIN ${placeOf(Prisma.sql`m.student_id`, Prisma.sql`e.offering_id`)} ON true
    WHERE m.exam_id = ${examId}::uuid AND ${mayOpen(v)} ${isAdmin ? Prisma.empty : Prisma.sql`AND m.withdrawn_at IS NULL`}
    ORDER BY m.starts_at, u.full_name, m.id`
  return rows.map(({ id, studentId, withdrawnAt, name, className, startsAt, endsAt }) => ({
    name, className, startsAt, endsAt,
    admin: isAdmin ? { id, studentId, withdrawnAt, started: started.has(id) } : null,
  }))
}

export type ExamIntro = { id: string; type: IntroType; text: string; boxes: string[]; required: boolean }

export type ExamDetails = ExamRow & {
  percentage: string
  shuffleQuestions: boolean
  shuffleOptions: boolean
  /** A student started the exam or a makeup exam of it (10.12) */
  started: boolean
  questions: ExamPageQuestion[]
  /** Without the removed questions */
  totalPoints: string
  /** 12.4. Null: a draft, cancelled, or released already */
  release: { at: Date; undecided: number } | null
  makeups: ExamPageMakeup[]
  /** Empty for a teacher (11.11) */
  requests: MakeupRequestRow[]
  /** The questions before the exam (16.1) */
  intro: ExamIntro[]
}

/** The page of an exam. Null as in findExam() */
export async function findExamPage(tx: Tx, v: Viewer, id: string, now: Date): Promise<ExamDetails | null> {
  const exam = await findExam(tx, v, id, now)
  if (!exam) return null
  const { percentage, shuffleQuestions, shuffleOptions } = await tx.exam.findUniqueOrThrow({
    where: { id }, select: { percentage: true, shuffleQuestions: true, shuffleOptions: true },
  })
  const attempts = await startedStudents(tx, id)
  const started = attempts.length > 0
  const questions = await questionsOf(tx, v, id, started, now)
  const release = (await examReleases(tx, [id], now)).get(id)
  const waits = exam.state === 'PUBLISHED' || exam.state === 'RUNNING' || exam.state === 'ENDED'
  return {
    ...exam,
    percentage: percentage.toString(), shuffleQuestions, shuffleOptions, started, questions,
    totalPoints: questions.reduce((sum, q) => (q.removed ? sum : sum.add(q.points)), new Prisma.Decimal(0)).toString(),
    release: waits && release?.at ? { at: release.at, undecided: release.undecided } : null,
    makeups: await makeupsOf(tx, v, id, new Set(attempts.map((attempt) => attempt.makeupId))),
    requests: await findRequests(tx, v, Prisma.sql`r.exam_id = ${id}::uuid`),
    intro: await tx.examIntroQuestion.findMany({
      where: { examId: id, retiredAt: null },
      select: { id: true, type: true, text: true, boxes: true, required: true },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    }),
  }
}

/** For the preview. The caller has found the exam with findExam() */
export const findShuffling = (tx: Tx, id: string) =>
  tx.exam.findUniqueOrThrow({ where: { id }, select: { shuffleQuestions: true, shuffleOptions: true } })

export type CopySource = {
  id: string
  type: ExamType
  name: string | null
  classes: string[]
  semester: Semester
  year: string
  /** How many questions copyQuestions() would add: without hidden ones and those of this exam, also removed ones */
  available: number
  questionCount: number
}

/** 8.6: the other exams of the same subject that have questions and that the viewer may open, newest first */
export async function copySources(tx: Tx, v: Viewer, examId: string): Promise<CopySource[]> {
  if (!isId(examId)) return []
  const rows = await tx.$queryRaw<RawYear<CopySource>[]>`
    WITH target AS (
      SELECT e.id, o.subject_id FROM exams e JOIN offerings o ON o.id = e.offering_id WHERE e.id = ${examId}::uuid AND ${mayOpen(v)}
    )
    SELECT e.id, e.type::text, e.name, ${classNames} AS classes, o.semester::text,
      y.start_date::text AS "startDate", y.end_date::text AS "endDate", count(*)::int AS "questionCount",
      (count(*) FILTER (WHERE q.hidden_at IS NULL AND NOT EXISTS (
        SELECT 1 FROM exam_questions mine WHERE mine.exam_id = target.id AND mine.question_id = q.id AND mine.state <> 'DROPPED'
      )))::int AS available
    FROM target
    JOIN offerings o ON o.subject_id = target.subject_id
    JOIN academic_years y ON y.id = o.academic_year_id
    JOIN exams e ON e.offering_id = o.id AND e.id <> target.id
    JOIN exam_questions i ON i.exam_id = e.id AND i.state = 'IN'
    JOIN questions q ON q.id = i.question_id
    WHERE ${mayOpen(v)}
    GROUP BY e.id, o.id, y.id, target.id
    ORDER BY y.start_date DESC, o.semester DESC, e.created_at DESC, e.id`
  return rows.map(withYear)
}

// ---- Makeup exams: only for admin ----

export type MakeupStudent = {
  id: string
  name: string
  className: string
  /** The enrollment ended early (W34) */
  left: boolean
  /** W9 */
  deactivated: boolean
  /** Has a makeup exam of this exam that has not ended, so another one is refused (11.5) */
  waiting: boolean
  /** Only when another student of the list has the same name */
  idLast4: string | null
}

/** 11.2: everyone who was ever in the offering, except by mistake. By class and name */
export async function makeupStudents(tx: Tx, v: Viewer, examId: string, now: Date): Promise<MakeupStudent[]> {
  if (v.role !== 'ADMIN' || !isId(examId)) return []
  return tx.$queryRaw<MakeupStudent[]>`
    SELECT u.id, u.full_name AS name, place.class_name AS "className", place.ended_on IS NOT NULL AS left,
      u.deactivated_at IS NOT NULL AS deactivated,
      EXISTS (SELECT 1 FROM exam_makeups m WHERE m.exam_id = e.id AND m.student_id = u.id
        AND m.withdrawn_at IS NULL AND m.ends_at > ${now}::timestamptz) AS waiting,
      CASE WHEN count(*) OVER (PARTITION BY u.full_name) > 1 THEN u.id_number_last4 END AS "idLast4"
    FROM exams e
    JOIN (SELECT DISTINCT n.offering_id, n.student_id FROM enrollments n) taking ON taking.offering_id = e.offering_id
    JOIN users u ON u.id = taking.student_id
    JOIN ${placeOf(Prisma.sql`u.id`, Prisma.sql`e.offering_id`)} ON true
    WHERE e.id = ${examId}::uuid
    ORDER BY place.class_name, u.full_name, u.id`
}

/** 11.9 */
export type MakeupRequestRow = {
  id: string
  examId: string
  type: ExamType
  examName: string | null
  subject: string
  semester: Semester
  year: string
  studentId: string
  name: string
  className: string | null
  reason: string
  sentAt: Date
  /** The student started the exam, or a makeup exam of it */
  started: boolean
  /** Null: undecided */
  decision: MakeupDecision | null
  note: string | null
  /** The makeup exam of an accepted request */
  makeup: { startsAt: Date; endsAt: Date; withdrawn: boolean } | null
}

/** 10.9: a cancelled exam asks for no decision */
const OPEN_REQUESTS = Prisma.sql`r.decision IS NULL AND e.cancelled_at IS NULL`
const REQUESTS = Prisma.sql`makeup_requests r JOIN exams e ON e.id = r.exam_id`

/** Undecided ones first, the oldest of them first, then the one that was decided last. Nothing for a teacher */
async function findRequests(tx: Tx, v: Viewer, where: Prisma.Sql, limit = Prisma.empty): Promise<MakeupRequestRow[]> {
  if (v.role !== 'ADMIN') return []
  type Raw = RawYear<Omit<MakeupRequestRow, 'makeup'>> & {
    startsAt: Date | null; endsAt: Date | null; withdrawn: boolean
  }
  const sorted = Prisma.sql`ORDER BY r.decided_at DESC NULLS FIRST, r.created_at, r.id`
  // The page is chosen first, so the class is looked up only for its rows
  const rows = await tx.$queryRaw<Raw[]>`
    WITH shown AS MATERIALIZED (SELECT r.id FROM ${REQUESTS} WHERE ${where} ${sorted} ${limit})
    SELECT r.id, e.id AS "examId", e.type::text, e.name AS "examName", s.name AS subject, o.semester::text,
      y.start_date::text AS "startDate", y.end_date::text AS "endDate", r.student_id AS "studentId", u.full_name AS name,
      place.class_name AS "className", r.reason, r.created_at AS "sentAt", r.decision::text, r.note,
      m.starts_at AS "startsAt", m.ends_at AS "endsAt", m.withdrawn_at IS NOT NULL AS withdrawn,
      EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = r.exam_id AND a.student_id = r.student_id) AS started
    FROM shown JOIN makeup_requests r ON r.id = shown.id
    JOIN exams e ON e.id = r.exam_id
    JOIN offerings o ON o.id = e.offering_id
    JOIN subjects s ON s.id = o.subject_id
    JOIN academic_years y ON y.id = o.academic_year_id
    JOIN users u ON u.id = r.student_id
    LEFT JOIN exam_makeups m ON m.id = r.makeup_id
    LEFT JOIN ${placeOf(Prisma.sql`r.student_id`, Prisma.sql`e.offering_id`)} ON true
    ${sorted}`
  return rows.map(({ startsAt, endsAt, withdrawn, ...row }) => ({
    ...withYear(row),
    makeup: startsAt && endsAt && { startsAt, endsAt, withdrawn },
  }))
}

export type RequestPage = { rows: MakeupRequestRow[]; total: number; page: number; pages: number }

/** 11.9: the requests of all exams that are not cancelled */
export async function makeupRequests(tx: Tx, v: Viewer, page: number): Promise<RequestPage> {
  if (v.role !== 'ADMIN') return { rows: [], total: 0, page: 1, pages: 1 }
  const where = Prisma.sql`e.cancelled_at IS NULL`
  const [{ total }] = await tx.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM ${REQUESTS} WHERE ${where}`
  const { limit, ...shown } = pageOf(page, total)
  return { rows: await findRequests(tx, v, where, limit), total, ...shown }
}

/** 11.9: the number for the dashboard of admin */
export async function countRequests(tx: Tx, v: Viewer): Promise<number> {
  if (v.role !== 'ADMIN') return 0
  const [{ total }] = await tx.$queryRaw<{ total: number }[]>`
    SELECT count(*)::int AS total FROM ${REQUESTS} WHERE ${OPEN_REQUESTS}`
  return total
}
