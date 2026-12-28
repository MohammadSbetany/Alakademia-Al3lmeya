import { Prisma } from '@/generated/prisma/client'
import type { ExamType } from '@/generated/prisma/client'
import { isReleased, isVisibleTo } from './exam-release'
import { range, toPage, type Page } from './pages'

// The one definition of "own exam" (exam-taking 1.2, 1.3): lists, exam page, start, dashboard and practice exams ask it.
// It never reads a question or a correct answer.

type Tx = Prisma.TransactionClient

/**
 * When this student was in which offering, without what was "added by mistake" (1.3). The same rule as offeringAccess()
 * of academic-structure: the time with an earlier class counts, also when the later class was a mistake.
 */
const periods = (studentId: string) => Prisma.sql`
  SELECT en.id, en.offering_id, en.started_on, COALESCE(en.ended_on, cm.ended_on) AS ended_on
  FROM enrollments en JOIN class_memberships cm ON cm.id = en.membership_id
  WHERE en.student_id = ${studentId}::uuid AND cm.mistake_action_id IS NULL
  UNION ALL
  SELECT en.id, en.offering_id, en.started_on, mv.moved_on
  FROM enrollment_moves mv
  JOIN enrollments en ON en.id = mv.enrollment_id
  JOIN class_memberships fm ON fm.id = mv.from_membership_id
  WHERE en.student_id = ${studentId}::uuid AND fm.mistake_action_id IS NULL`

/** The same as hebronEndDay(): an exam that ends at 00:00 ends on the day before */
const END_DAY = Prisma.sql`((e.ends_at - interval '1 millisecond') AT TIME ZONE 'Asia/Hebron')::date`

/** 8.9: false when the only enrollment in this offering was "added by mistake" */
export const inOffering = (studentId: string, offeringId: Prisma.Sql) => Prisma.sql`EXISTS (
  SELECT 1 FROM (${periods(studentId)}) p WHERE p.offering_id = ${offeringId}
)`

/** All exams of the offerings in which the student is or was */
const everywhere = (studentId: string) =>
  Prisma.sql`e.offering_id IN (SELECT p.offering_id FROM (${periods(studentId)}) p)`

/**
 * The own exams among `only`, with the own period (m: the valid makeup exam), the running attempt (r), the attempt in
 * the own period (here), the one that counts (last), and the enrollment of 10.7 (en). Without cancelled exams, except
 * for openExams().
 */
const ownExams = (studentId: string, now: Date, only: Prisma.Sql, { orCancelled = false } = {}) => Prisma.sql`
  SELECT e.id, e.offering_id, e.type, e.name, e.duration_minutes, e.cancelled_at IS NOT NULL AS cancelled,
    m.id AS makeup_id, m.id IS NOT NULL AS is_makeup,
    COALESCE(m.starts_at, e.starts_at) AS starts_at, COALESCE(m.ends_at, e.ends_at) AS ends_at,
    e.ends_at AS exam_ends_at,
    r.id AS running_id, r.ends_at AS running_ends_at, here.id AS here_id,
    last.id AS last_id, last.ends_at AS last_ends_at, last.end_kind AS last_end_kind,
    en.id AS enrollment_id, en.ended_on IS NULL AS enrolled,
    ${isReleased(now)} AS released, ${isVisibleTo(studentId, now)} AS visible
  FROM exams e
  LEFT JOIN LATERAL (
    SELECT x.* FROM exam_makeups x
    WHERE x.exam_id = e.id AND x.student_id = ${studentId}::uuid AND x.withdrawn_at IS NULL
    ORDER BY x.created_at DESC, x.id LIMIT 1
  ) m ON true
  LEFT JOIN LATERAL (
    SELECT a.* FROM exam_attempts a
    WHERE a.exam_id = e.id AND a.student_id = ${studentId}::uuid AND a.end_kind IS NULL AND a.ends_at > ${now}::timestamptz
    ORDER BY a.started_at DESC LIMIT 1
  ) r ON true
  LEFT JOIN exam_attempts here
    ON here.exam_id = e.id AND here.student_id = ${studentId}::uuid AND here.makeup_id IS NOT DISTINCT FROM m.id
  LEFT JOIN LATERAL (
    SELECT a.* FROM exam_attempts a LEFT JOIN exam_makeups w ON w.id = a.makeup_id
    WHERE a.exam_id = e.id AND a.student_id = ${studentId}::uuid AND w.withdrawn_at IS NULL
    ORDER BY a.started_at DESC, a.makeup_id NULLS LAST LIMIT 1
  ) last ON true
  JOIN LATERAL (
    SELECT p.* FROM (${periods(studentId)}) p WHERE p.offering_id = e.offering_id
    ORDER BY p.ended_on DESC NULLS FIRST, p.started_on DESC, p.id LIMIT 1
  ) en ON true
  WHERE ${only} AND e.published_at IS NOT NULL AND (${orCancelled} OR e.cancelled_at IS NULL) AND (
    m.id IS NOT NULL
    OR EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = e.id AND a.student_id = ${studentId}::uuid)
    OR EXISTS (
      SELECT 1 FROM (${periods(studentId)}) p
      WHERE p.offering_id = e.offering_id AND p.started_on <= ${END_DAY}
        AND (p.ended_on IS NULL OR p.ended_on >= ${END_DAY})
    )
  )`

/** The own period has started and not ended */
const isOpen = (now: Date) => Prisma.sql`(o.starts_at <= ${now}::timestamptz AND o.ends_at > ${now}::timestamptz)`

/** 2.1. The operation that starts an attempt asks exactly the same */
const canStart = (now: Date) => Prisma.sql`(
  ${isOpen(now)} AND o.here_id IS NULL AND (o.is_makeup OR (o.enrolled AND NOT o.released))
)`

/** The table of 1.4, in its order */
const state = (now: Date) => Prisma.sql`CASE
  WHEN o.running_id IS NOT NULL THEN 'RUNNING'
  WHEN o.starts_at > ${now}::timestamptz THEN 'NOT_YET'
  WHEN ${canStart(now)} THEN 'OPEN'
  WHEN o.visible THEN 'VISIBLE'
  WHEN o.last_id IS NOT NULL THEN 'ENDED'
  ELSE 'MISSED' END`

export type OwnState = 'RUNNING' | 'NOT_YET' | 'OPEN' | 'VISIBLE' | 'ENDED' | 'MISSED'
export type OwnExam = {
  id: string
  offeringId: string
  type: ExamType
  /** Null for the midterm and the final: their name is their type */
  name: string | null
  subject: string
  durationMinutes: number
  /** The own period: of the latest makeup exam that was not withdrawn, or of the exam */
  startsAt: Date
  endsAt: Date
  /** The end of the exam itself, for the request of a makeup exam */
  examEndsAt: Date
  makeupId: string | null
  state: OwnState
  released: boolean
  /** Also true beside a running attempt in the exam itself, when a makeup exam is open (9.3) */
  canStart: boolean
  /** The attempt in the own period */
  hereId: string | null
  runningId: string | null
  runningEndsAt: Date | null
  /** The attempt that counts (9.4) */
  lastId: string | null
  lastEndsAt: Date | null
  lastEndKind: 'SUBMITTED' | 'REPLACED' | 'WITHDRAWN' | null
  /** The enrollment to which a new attempt belongs (10.7) */
  enrollmentId: string
  enrolled: boolean
}

const own = (studentId: string, now: Date, only: Prisma.Sql) => Prisma.sql`
  SELECT o.id, o.offering_id AS "offeringId", o.type, o.name, s.name AS subject, o.duration_minutes AS "durationMinutes",
    o.starts_at AS "startsAt", o.ends_at AS "endsAt", o.exam_ends_at AS "examEndsAt",
    o.makeup_id AS "makeupId",
    ${state(now)} AS state, o.released, ${canStart(now)} AS "canStart",
    o.here_id AS "hereId", o.running_id AS "runningId", o.running_ends_at AS "runningEndsAt",
    o.last_id AS "lastId", o.last_ends_at AS "lastEndsAt", o.last_end_kind AS "lastEndKind",
    o.enrollment_id AS "enrollmentId", o.enrolled
  FROM (${ownExams(studentId, now, only)}) o
  JOIN offerings f ON f.id = o.offering_id JOIN subjects s ON s.id = f.subject_id`

/** Null: not an own exam, a draft, cancelled, or an ID that does not exist. All look the same (14.3) */
export async function ownExam(tx: Tx, studentId: string, examId: string, now: Date): Promise<OwnExam | null> {
  const [exam] = await tx.$queryRaw<OwnExam[]>`${own(studentId, now, Prisma.sql`e.id = ${examId}::uuid`)}`
  return exam ?? null
}

/** 1.6: the exams that the student takes now. Almost always none or one */
export function runningExams(tx: Tx, studentId: string, now: Date): Promise<OwnExam[]> {
  const only = Prisma.sql`e.id IN (
    SELECT a.exam_id FROM exam_attempts a
    WHERE a.student_id = ${studentId}::uuid AND a.end_kind IS NULL AND a.ends_at > ${now}::timestamptz
  )`
  return tx.$queryRaw<OwnExam[]>`${own(studentId, now, only)} ORDER BY o.running_ends_at, o.id`
}

export type CurrentExams = {
  /** As runningExams() */
  running: OwnExam[]
  /** The student can start these now. Demo exams last, then by their end */
  open: OwnExam[]
  /** The nearest one that starts later. A demo exam only when there is no other */
  next: OwnExam | null
}

/** For the main page: "now" and the first of "next" of ownExamPage(), in one query that leaves out the exams of the past */
export async function currentExams(tx: Tx, studentId: string, now: Date): Promise<CurrentExams> {
  const notOver = Prisma.sql`(
    (e.ends_at > ${now}::timestamptz AND ${everywhere(studentId)})
    OR e.id IN (
      SELECT x.exam_id FROM exam_makeups x
      WHERE x.student_id = ${studentId}::uuid AND x.withdrawn_at IS NULL AND x.ends_at > ${now}::timestamptz
    )
    OR e.id IN (
      SELECT a.exam_id FROM exam_attempts a
      WHERE a.student_id = ${studentId}::uuid AND a.end_kind IS NULL AND a.ends_at > ${now}::timestamptz
    )
  )`
  const rows = await tx.$queryRaw<OwnExam[]>`
    SELECT x.* FROM (${own(studentId, now, notOver)}) x WHERE x.state IN ('RUNNING', 'OPEN', 'NOT_YET')
    ORDER BY x.type = 'DEMO', CASE x.state WHEN 'RUNNING' THEN x."runningEndsAt" WHEN 'OPEN' THEN x."endsAt" ELSE x."startsAt" END, x.id`
  const of = (state: OwnState) => rows.filter((exam) => exam.state === state)
  return { running: of('RUNNING'), open: of('OPEN'), next: of('NOT_YET')[0] ?? null }
}

export type ExamGroup = 'NOW' | 'NEXT' | 'PAST'

const GROUPS: Record<ExamGroup, { states: OwnState[]; order: Prisma.Sql }> = {
  NOW: { states: ['RUNNING', 'OPEN'], order: Prisma.sql`t."endsAt", t.id` },
  NEXT: { states: ['NOT_YET'], order: Prisma.sql`t."startsAt", t.id` },
  PAST: { states: ['VISIBLE', 'ENDED', 'MISSED'], order: Prisma.sql`t."endsAt" DESC, t.id` },
}

/** 1.1. "Now": running, or the student can start. A submitted exam is in "PAST", also before its period ends */
export async function ownExamPage(
  tx: Tx,
  studentId: string,
  group: ExamGroup,
  page: number,
  now: Date
): Promise<Page<OwnExam>> {
  const { states, order } = GROUPS[group]
  const rows = await tx.$queryRaw<(OwnExam & { total: number })[]>`
    WITH t AS MATERIALIZED (
      SELECT x.* FROM (${own(studentId, now, everywhere(studentId))}) x WHERE x.state = ANY(${states})
    )
    SELECT t.*, (count(*) OVER ())::int AS total FROM t ORDER BY ${order} ${range(page, Prisma.sql`SELECT count(*) FROM t`)}`
  return toPage(rows, page)
}

/** The number of questions and their points: the only thing about the content before the start (13.6) */
export async function examSize(tx: Tx, examId: string): Promise<{ questions: number; points: string }> {
  const [size] = await tx.$queryRaw<{ questions: number; points: string }[]>`
    SELECT count(*)::int AS questions, trim_scale(COALESCE(sum(points), 0))::text AS points
    FROM exam_questions WHERE exam_id = ${examId}::uuid AND state = 'IN'`
  return size
}

export type OpenExamInfo = {
  examId: string
  type: ExamType
  /** Null for the midterm and the final: their name is their type */
  name: string | null
  subjectId: string
  /** The later end of the own period and of a running attempt */
  endsAt: Date
}

/**
 * 10.8: the one check for "this student has an open exam in this subject", for practice exams (spec 10).
 * Also an exam that the student has submitted, while its period goes on. Without `subjectId`: in every subject.
 * A cancelled exam counts while an attempt is running in it: admin can restore it, and the student goes on (8.7).
 * The latest end first.
 */
export function openExams(tx: Tx, studentId: string, now: Date, subjectId?: string): Promise<OpenExamInfo[]> {
  const only = subjectId ? Prisma.sql`f.subject_id = ${subjectId}::uuid` : Prisma.sql`true`
  // After the release, only a makeup exam or a running attempt counts
  const open = Prisma.sql`(NOT o.cancelled AND ${isOpen(now)} AND (o.is_makeup OR NOT o.released))`
  return tx.$queryRaw<OpenExamInfo[]>`
    SELECT o.id AS "examId", o.type, o.name, f.subject_id AS "subjectId",
      GREATEST(o.running_ends_at, CASE WHEN ${open} THEN o.ends_at END) AS "endsAt"
    FROM (${ownExams(studentId, now, everywhere(studentId), { orCancelled: true })}) o JOIN offerings f ON f.id = o.offering_id
    WHERE ${only} AND (o.running_id IS NOT NULL OR ${open})
    ORDER BY "endsAt" DESC, o.id`
}
