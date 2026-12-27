import { Prisma } from '@/generated/prisma/client'
import type { ExamType } from '@/lib/exams/rules'
import { isReleased, isVisibleTo } from './exam-release'

type Tx = Prisma.TransactionClient

/**
 * When this student was in which offering, without what was "added by mistake" (1.3). The same rule as offeringAccess()
 * of academic-structure: the time with an earlier class counts even if the later class was a mistake.
 */
const periods = (studentId: string) => Prisma.sql`
  SELECT en.id, en.offering_id, en.started_on, COALESCE(en.ended_on, cm.ended_on) AS ended_on
  FROM enrollments en JOIN class_memberships cm ON cm.id = en.membership_id
  WHERE en.student_id = ${studentId}::uuid AND cm.mistake_action_id IS NULL
  UNION ALL
  SELECT en.id, en.offering_id, en.started_on, mv.moved_on
  FROM enrollment_moves mv JOIN enrollments en ON en.id = mv.enrollment_id JOIN class_memberships fm ON fm.id = mv.from_membership_id
  WHERE en.student_id = ${studentId}::uuid AND fm.mistake_action_id IS NULL`

/** 8.9: false when the only enrollment in this offering was "added by mistake" */
export const inOffering = (studentId: string, offeringId: Prisma.Sql) => Prisma.sql`EXISTS (
  SELECT 1 FROM (${periods(studentId)}) p WHERE p.offering_id = ${offeringId})`

/** The one definition of "own exam" (1.2, 1.3), its own period, and the attempts of the student */
const ownExams = (studentId: string, now: Date, only: Prisma.Sql) => Prisma.sql`
  SELECT e.id, e.offering_id, e.type, e.name, e.duration_minutes, m.id AS makeup_id, m.id IS NOT NULL AS is_makeup,
    COALESCE(m.starts_at, e.starts_at) AS starts_at, COALESCE(m.ends_at, e.ends_at) AS ends_at,
    r.id AS running_id, r.ends_at AS running_ends_at, here.id AS here_id, here.id IS NOT NULL AS has_here,
    last.id AS last_id, last.ends_at AS last_ends_at, last.end_kind AS last_end_kind,
    en.id AS enrollment_id, en.ended_on IS NULL AS enrolled,
    ${isReleased(now)} AS released, ${isVisibleTo(studentId, now)} AS visible
  FROM exams e
  LEFT JOIN LATERAL (SELECT x.* FROM exam_makeups x WHERE x.exam_id = e.id AND x.student_id = ${studentId}::uuid
    AND x.withdrawn_at IS NULL ORDER BY x.created_at DESC, x.id LIMIT 1) m ON true
  LEFT JOIN LATERAL (SELECT a.* FROM exam_attempts a WHERE a.exam_id = e.id AND a.student_id = ${studentId}::uuid
    AND a.end_kind IS NULL AND a.ends_at > ${now}::timestamptz ORDER BY a.started_at DESC LIMIT 1) r ON true
  LEFT JOIN exam_attempts here ON here.exam_id = e.id AND here.student_id = ${studentId}::uuid AND here.makeup_id IS NOT DISTINCT FROM m.id
  LEFT JOIN LATERAL (SELECT a.* FROM exam_attempts a LEFT JOIN exam_makeups w ON w.id = a.makeup_id
    WHERE a.exam_id = e.id AND a.student_id = ${studentId}::uuid AND w.withdrawn_at IS NULL ORDER BY a.started_at DESC LIMIT 1) last ON true
  JOIN LATERAL (SELECT p.* FROM (${periods(studentId)}) p WHERE p.offering_id = e.offering_id
    ORDER BY p.ended_on IS NULL DESC, p.started_on DESC LIMIT 1) en ON true
  WHERE ${only} AND e.published_at IS NOT NULL AND e.cancelled_at IS NULL AND (
    m.id IS NOT NULL OR EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = e.id AND a.student_id = ${studentId}::uuid)
    OR EXISTS (SELECT 1 FROM (${periods(studentId)}) p WHERE p.offering_id = e.offering_id
      AND p.started_on <= (e.ends_at AT TIME ZONE 'Asia/Hebron')::date
      AND COALESCE(p.ended_on >= (e.ends_at AT TIME ZONE 'Asia/Hebron')::date, true)))`

/** 2.1. The operation that starts an attempt asks exactly the same */
const canStart = (now: Date) => Prisma.sql`(o.starts_at <= ${now}::timestamptz AND o.ends_at > ${now}::timestamptz
  AND NOT o.has_here AND (o.is_makeup OR (o.enrolled AND NOT o.released)))`

const state = (now: Date) => Prisma.sql`CASE
  WHEN o.running_id IS NOT NULL THEN 'RUNNING' WHEN o.starts_at > ${now}::timestamptz THEN 'NOT_YET' WHEN ${canStart(now)} THEN 'OPEN'
  WHEN o.visible THEN 'VISIBLE' WHEN o.last_id IS NOT NULL THEN 'ENDED' ELSE 'MISSED' END`

export type OwnState = 'RUNNING' | 'NOT_YET' | 'OPEN' | 'VISIBLE' | 'ENDED' | 'MISSED'
export type OwnExam = {
  id: string; offeringId: string; type: ExamType; name: string | null; subject: string; durationMinutes: number
  /** The own period: of the latest makeup exam that was not withdrawn, or of the exam */
  startsAt: Date; endsAt: Date; makeupId: string | null
  state: OwnState; released: boolean
  /** Also true beside a running attempt in the exam itself, when a makeup exam is open (9.3) */
  canStart: boolean
  /** The attempt in the own period, the running one, and the one that counts */
  hereId: string | null; runningId: string | null; runningEndsAt: Date | null
  lastId: string | null; lastEndsAt: Date | null; lastEndKind: 'SUBMITTED' | 'REPLACED' | 'WITHDRAWN' | null
  enrollmentId: string; enrolled: boolean
}
const columns = (now: Date) => Prisma.sql`o.id, o.offering_id AS "offeringId", o.type, o.name, s.name AS subject, o.duration_minutes AS "durationMinutes",
  o.starts_at AS "startsAt", o.ends_at AS "endsAt", o.makeup_id AS "makeupId", ${state(now)} AS state, ${canStart(now)} AS "canStart", o.released,
  o.here_id AS "hereId", o.running_id AS "runningId", o.running_ends_at AS "runningEndsAt",
  o.last_id AS "lastId", o.last_ends_at AS "lastEndsAt", o.last_end_kind AS "lastEndKind", o.enrollment_id AS "enrollmentId", o.enrolled`

/** Null: not an own exam, a draft, cancelled, or an ID that does not exist. All look the same (14.3) */
export async function ownExam(tx: Tx, studentId: string, examId: string, now: Date): Promise<OwnExam | null> {
  const [row] = await tx.$queryRaw<OwnExam[]>`
    SELECT ${columns(now)} FROM (${ownExams(studentId, now, Prisma.sql`e.id = ${examId}::uuid`)}) o
    JOIN offerings f ON f.id = o.offering_id JOIN subjects s ON s.id = f.subject_id`
  return row ?? null
}

export type ExamGroup = 'NOW' | 'NEXT' | 'PAST'
const PAGE = 20

/** 1.1. "Now": running, or the student can start. A submitted exam is in "PAST", also before its period ends */
export async function ownExamPage(tx: Tx, studentId: string, group: ExamGroup, page: number, now: Date) {
  const order = group === 'PAST' ? Prisma.sql`t."endsAt" DESC, t.id` : group === 'NEXT' ? Prisma.sql`t."startsAt", t.id` : Prisma.sql`t."endsAt", t.id`
  const states = { NOW: ['RUNNING', 'OPEN'], NEXT: ['NOT_YET'], PAST: ['VISIBLE', 'ENDED', 'MISSED'] }[group]
  const rows = await tx.$queryRaw<(OwnExam & { total: number })[]>`
    SELECT t.*, (count(*) OVER ())::int AS total FROM (
      SELECT ${columns(now)} FROM (${ownExams(studentId, now, Prisma.sql`e.offering_id IN (SELECT p.offering_id FROM (${periods(studentId)}) p)`)}) o
      JOIN offerings f ON f.id = o.offering_id JOIN subjects s ON s.id = f.subject_id) t
    WHERE t.state = ANY(${states}) ORDER BY ${order} LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`
  return { exams: rows.map(({ total: _, ...exam }) => exam), total: rows[0]?.total ?? 0 }
}

/** The number of questions and their points: the only thing about the content before the start (13.6) */
export async function examSize(tx: Tx, examId: string): Promise<{ questions: number; points: string }> {
  const [row] = await tx.$queryRaw<{ questions: number; points: string }[]>`
    SELECT count(*)::int AS questions, trim_scale(COALESCE(sum(points), 0))::text AS points FROM exam_questions WHERE exam_id = ${examId}::uuid AND state = 'IN'`
  return row
}

/** `name`: null for the midterm and the final, their name is their type. `endsAt`: the later end of the own period and of a running attempt */
export type OpenExamInfo = { examId: string; type: ExamType; name: string | null; subjectId: string; endsAt: Date }
/** 10.8: the one check for "open exam in this subject". For spec 10. Without `subjectId`: in every subject. The latest end first */
export async function openExams(tx: Tx, studentId: string, now: Date, subjectId?: string): Promise<OpenExamInfo[]> {
  return tx.$queryRaw<OpenExamInfo[]>`
    SELECT o.id AS "examId", o.type, o.name, f.subject_id AS "subjectId",
      GREATEST(o.running_ends_at, CASE WHEN o.starts_at <= ${now}::timestamptz AND (o.is_makeup OR NOT o.released) THEN o.ends_at END) AS "endsAt"
    FROM (${ownExams(studentId, now, Prisma.sql`e.offering_id IN (SELECT p.offering_id FROM (${periods(studentId)}) p)`)}) o
    JOIN offerings f ON f.id = o.offering_id
    WHERE (${subjectId ?? null}::uuid IS NULL OR f.subject_id = ${subjectId ?? null}::uuid) AND (o.running_id IS NOT NULL
      OR (o.starts_at <= ${now}::timestamptz AND o.ends_at > ${now}::timestamptz AND (o.is_makeup OR NOT o.released)))
    ORDER BY "endsAt" DESC, o.id`
}
