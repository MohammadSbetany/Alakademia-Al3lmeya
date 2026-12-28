import { Prisma } from '@/generated/prisma/client'
import type { ExamType, Semester } from '@/generated/prisma/enums'
import { yearName } from '@/lib/academics/rules'
import type { Difficulty } from '@/lib/question-bank/content'
import type { BankFilter } from '@/lib/question-bank/filter'
import { searchWords } from '@/lib/question-bank/text'
import { isReleased } from './exam-release'

// What admin and teachers see of the question banks. The rights of a teacher are part of each query (14.3).
// This file reads answer_keys. No file for students may import it

type Tx = Prisma.TransactionClient
export const PAGE_SIZE = 20
/** From the session, never from the input */
export type Viewer = { id: string; role: 'ADMIN' | 'TEACHER' }

export type ExamUse = {
  examId: string
  type: ExamType
  name: string | null
  /** They tell apart the same exam of two offerings */
  classes: string[]
  semester: Semester
  /** For example "2026-2027" */
  year: string
  /** The version in this exam. Another one than in the bank: the exam did not change (4.4) */
  version: number
}
export type BankRow = {
  id: string
  version: number
  text: string
  options: string[]
  optionKeys: number[]
  correctKey: number
  difficulty: Difficulty
  hidden: boolean
  /** Added by the viewer. A teacher does not see who added the others */
  mine: boolean
  /** 8.1: already in the exam that the viewer fills */
  inExam: boolean
  /** 2.7: the exams that the viewer may open */
  uses: ExamUse[]
  /** 2.7: in an exam of another teacher that is released, without details */
  usedElsewhere: boolean
}

/** 2.3: admin, or an open assignment in the subject */
const mayUse = (v: Viewer, subjectId: Prisma.Sql) =>
  v.role === 'ADMIN'
    ? Prisma.sql`TRUE`
    : Prisma.sql`EXISTS (
        SELECT 1 FROM teacher_assignments ta JOIN offerings oo ON oo.id = ta.offering_id
        WHERE oo.subject_id = ${subjectId} AND ta.teacher_id = ${v.id}::uuid AND ta.ended_on IS NULL)`

/** The exam `e`: admin, or an open assignment to its offering */
export const mayOpen = (v: Viewer) =>
  v.role === 'ADMIN'
    ? Prisma.sql`TRUE`
    : Prisma.sql`EXISTS (
        SELECT 1 FROM teacher_assignments ta
        WHERE ta.offering_id = e.offering_id AND ta.teacher_id = ${v.id}::uuid AND ta.ended_on IS NULL)`

/** The exams of the question `f`. A question that was taken out before the first start was never in the exam */
const examsOf = (question: Prisma.Sql) =>
  Prisma.sql`exam_questions eq JOIN exams e ON e.id = eq.exam_id AND eq.question_id = ${question} AND eq.state <> 'DROPPED'`

export type Bank = { id: string; name: string; stopped: boolean } & Record<Difficulty, number>

/** 2.2 and 2.3: with the number of questions that are not hidden. `subjectId`: only this one, or an empty list */
export async function findBanks(tx: Tx, v: Viewer, subjectId?: string): Promise<Bank[]> {
  return tx.$queryRaw<Bank[]>`
    SELECT s.id, s.name, s.stopped_at IS NOT NULL AS stopped,
      (count(*) FILTER (WHERE k.difficulty = 'EASY'))::int AS "EASY",
      (count(*) FILTER (WHERE k.difficulty = 'MEDIUM'))::int AS "MEDIUM",
      (count(*) FILTER (WHERE k.difficulty = 'HARD'))::int AS "HARD"
    FROM subjects s
    LEFT JOIN questions q ON q.subject_id = s.id AND q.hidden_at IS NULL
    LEFT JOIN answer_keys k ON k.question_id = q.id AND k.number = q.version
    WHERE ${mayUse(v, Prisma.sql`s.id`)} AND ${subjectId ? Prisma.sql`s.id = ${subjectId}::uuid` : Prisma.sql`TRUE`}
    GROUP BY s.id ORDER BY s.name, s.id`
}

function conditions(subjectId: string, f: BankFilter, v: Viewer): Prisma.Sql {
  const used = Prisma.sql`EXISTS (SELECT 1 FROM ${examsOf(Prisma.sql`q.id`)} WHERE ${mayOpen(v)})`
  return Prisma.join(
    [
      Prisma.sql`q.subject_id = ${subjectId}::uuid`,
      mayUse(v, Prisma.sql`q.subject_id`),
      ...searchWords(f.search ?? '').map((word) => Prisma.sql`strpos(q.search_text, ${word}) > 0`),
      ...(f.difficulty ? [Prisma.sql`k.difficulty = ${f.difficulty}::"Difficulty"`] : []),
      ...(f.hidden === undefined ? [] : [Prisma.sql`(q.hidden_at IS NOT NULL) = ${f.hidden}`]),
      ...(f.used === undefined ? [] : [Prisma.sql`${used} = ${f.used}`]),
      ...(f.mine ? [Prisma.sql`q.added_by_id = ${v.id}::uuid`] : []),
    ],
    ' AND '
  )
}

/** The names of the classes of the offering `o` */
export const classNames = Prisma.sql`ARRAY(SELECT c.name FROM class_subjects cs JOIN classes c ON c.id = cs.class_id
        WHERE cs.offering_id = o.id AND cs.removed_at IS NULL ORDER BY c.name)`

/** 2.7, for the question `q`: `uses` and `usedElsewhere`, without the exam `examId` that the page shows */
export const usesOf = (v: Viewer, examId: string | null, now: Date) => Prisma.sql`
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('examId', e.id, 'type', e.type, 'name', e.name, 'version', eq.version, 'classes', ${classNames},
        'semester', o.semester, 'startDate', y.start_date, 'endDate', y.end_date) ORDER BY e.created_at DESC, e.id)
      FROM ${examsOf(Prisma.sql`q.id`)} JOIN offerings o ON o.id = e.offering_id JOIN academic_years y ON y.id = o.academic_year_id
      WHERE e.id IS DISTINCT FROM ${examId}::uuid AND ${mayOpen(v)}
    ), '[]') AS uses,
    EXISTS (SELECT 1 FROM ${examsOf(Prisma.sql`q.id`)} WHERE NOT ${mayOpen(v)} AND ${isReleased(now)}) AS "usedElsewhere"`

/** Everything that a card shows, for the questions of the list `found`, which gives their ID and their order */
const cards = (v: Viewer, examId: string | null, now: Date) => Prisma.sql`
  SELECT q.id, q.version, x.text, x.options, x.option_keys AS "optionKeys", k.correct_key AS "correctKey",
    k.difficulty::text, q.hidden_at IS NOT NULL AS hidden, q.added_by_id = ${v.id}::uuid AS mine,
    EXISTS (SELECT 1 FROM ${examsOf(Prisma.sql`q.id`)} WHERE e.id = ${examId}::uuid AND ${mayOpen(v)}) AS "inExam",
    ${usesOf(v, examId, now)}
  FROM found
  JOIN questions q ON q.id = found.id
  JOIN question_versions x ON x.question_id = q.id AND x.number = q.version
  JOIN answer_keys k ON k.question_id = q.id AND k.number = q.version`

/** The dates of the academic year instead of its name */
export type RawYear<T> = Omit<T, 'year'> & { startDate: string; endDate: string }
export const withYear = <T extends { startDate: string; endDate: string }>({ startDate, endDate, ...row }: T) =>
  ({ ...row, year: yearName({ startDate, endDate }) })
type RawRow = Omit<BankRow, 'uses'> & { uses: RawYear<ExamUse>[] }
const toRow = ({ uses, ...row }: RawRow): BankRow => ({ ...row, uses: uses.map(withYear) })

export type BankPage = { rows: BankRow[]; total: number; page: number; pages: number }

/** 2.4 to 2.7: newest first, a file in its own order. After the last page comes the last page */
export async function bankPage(
  tx: Tx,
  subjectId: string,
  filter: BankFilter,
  v: Viewer,
  { page, now, examId = null }: { page: number; now: Date; examId?: string | null }
): Promise<BankPage> {
  const from = Prisma.sql`questions q JOIN answer_keys k ON k.question_id = q.id AND k.number = q.version
    WHERE ${conditions(subjectId, filter, v)}`
  const [{ total }] = await tx.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM ${from}`
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const shown = Math.min(page, pages)
  const rows = await tx.$queryRaw<RawRow[]>`
    WITH found AS (
      SELECT q.id FROM ${from}
      ORDER BY q.created_at DESC, q.import_number, q.id LIMIT ${PAGE_SIZE} OFFSET ${(shown - 1) * PAGE_SIZE}
    )
    ${cards(v, examId, now)}
    ORDER BY q.created_at DESC, q.import_number, q.id`
  return { rows: rows.map(toRow), total, page: shown, pages }
}

/** Hidden questions count too (2.8) */
export const countQuestions = (tx: Tx, subjectId: string): Promise<number> => tx.question.count({ where: { subjectId } })

/** The cards of these questions in this order, for the random selection that is shown before it is added (8.2) */
export async function bankRows(
  tx: Tx,
  ids: string[],
  v: Viewer,
  { examId, now }: { examId: string; now: Date }
): Promise<BankRow[]> {
  const rows = await tx.$queryRaw<RawRow[]>`
    WITH found AS (
      SELECT q.id, chosen.n FROM unnest(${ids}::uuid[]) WITH ORDINALITY chosen(id, n)
      JOIN questions q ON q.id = chosen.id WHERE ${mayUse(v, Prisma.sql`q.subject_id`)}
    )
    ${cards(v, examId, now)}
    ORDER BY found.n`
  return rows.map(toRow)
}

/** One question with its bank. Null: a wrong ID, or a bank that this teacher may not see, which looks the same */
export async function findBankQuestion(
  tx: Tx,
  id: string,
  v: Viewer,
  now: Date
): Promise<(BankRow & { subject: { id: string; name: string } }) | null> {
  const rows = await tx.$queryRaw<RawRow[]>`
    WITH found AS (SELECT q.id FROM questions q WHERE q.id = ${id}::uuid AND ${mayUse(v, Prisma.sql`q.subject_id`)})
    ${cards(v, null, now)}`
  if (rows.length === 0) return null
  const { subject } = await tx.question.findUniqueOrThrow({
    where: { id }, select: { subject: { select: { id: true, name: true } } },
  })
  return { ...toRow(rows[0]), subject }
}

/** 4.2: every version, the latest first. Only for admin, so a teacher gets an empty list */
export async function findVersions(tx: Tx, questionId: string, v: Viewer) {
  if (v.role !== 'ADMIN') return []
  const rows = await tx.questionVersion.findMany({
    where: { questionId },
    select: {
      number: true, text: true, options: true, optionKeys: true, createdAt: true, onlyForExamId: true,
      savedBy: { select: { fullName: true } },
      answerKey: { select: { correctKey: true, difficulty: true } },
    },
    orderBy: { number: 'desc' },
  })
  return rows.map(({ savedBy, answerKey, onlyForExamId, ...version }) => ({
    ...version,
    savedBy: savedBy.fullName,
    correctKey: answerKey!.correctKey, // The database refuses a version without its key
    difficulty: answerKey!.difficulty,
    onlyForExam: onlyForExamId !== null,
  }))
}

const LEVELS = ['EASY', 'MEDIUM', 'HARD'] as const

/**
 * 8.2 to 8.4: questions for this exam, or how many there are when these are not enough. Subject and offering come
 * from the exam, so a teacher without a right to it finds none.
 */
export async function randomQuestions(
  tx: Tx,
  v: Viewer,
  { examId, includeUsed, counts }: { examId: string; includeUsed: boolean; counts: Record<Difficulty, number> }
): Promise<{ ids: string[] } | { available: Record<Difficulty, number> }> {
  const rows = await tx.$queryRaw<{ id: string; difficulty: Difficulty }[]>`
    SELECT q.id, k.difficulty::text
    FROM exams e
    JOIN offerings o ON o.id = e.offering_id
    JOIN questions q ON q.subject_id = o.subject_id AND q.hidden_at IS NULL
    JOIN answer_keys k ON k.question_id = q.id AND k.number = q.version
    WHERE e.id = ${examId}::uuid AND ${mayOpen(v)} AND NOT EXISTS (
      SELECT 1 FROM exam_questions other JOIN exams oe ON oe.id = other.exam_id
      WHERE other.question_id = q.id AND other.state <> 'DROPPED' AND (
        oe.id = e.id OR (${!includeUsed} AND oe.offering_id = e.offering_id AND oe.cancelled_at IS NULL)
      )
    )
    ORDER BY random()`
  const found = Object.fromEntries(
    LEVELS.map((level) => [level, rows.filter((row) => row.difficulty === level).map((row) => row.id)])
  ) as Record<Difficulty, string[]>
  if (LEVELS.some((level) => found[level].length < counts[level])) {
    return { available: { EASY: found.EASY.length, MEDIUM: found.MEDIUM.length, HARD: found.HARD.length } }
  }
  // In the random order of all rows. The exam keeps it, so one level after the other would tell students the difficulty (12.5)
  const picked = new Set(LEVELS.flatMap((level) => found[level].slice(0, counts[level])))
  return { ids: rows.filter((row) => picked.has(row.id)).map((row) => row.id) }
}
