import { Prisma } from '@/generated/prisma/client'
import type { Difficulty } from '@/lib/question-bank/content'
import { searchWords } from '@/lib/question-bank/text'
import { isReleased } from './exam-release'

// Only for admin and teachers: this file reads answer_keys. No file for students may import it

type Tx = Prisma.TransactionClient
export const PAGE_SIZE = 20
export type Viewer = { id: string; role: 'ADMIN' | 'TEACHER' }
export type BankFilter = {
  search?: string; difficulty?: Difficulty; hidden?: boolean; used?: boolean; mine?: boolean
  /** 8.1: marks questions of this exam. 8.2 and 8.3: leaves them out */
  examId?: string
}
export type BankRow = {
  id: string; version: number; text: string; options: string[]; optionKeys: number[]; correctKey: number; difficulty: Difficulty
  hidden: boolean; mine: boolean; inExam: boolean
  /** 2.7: exams that the viewer may open */
  uses: { examId: string; type: string; name: string | null; semester: string; year: Date }[]
  /** 2.7: in an exam of another teacher, already released */
  usedElsewhere: boolean
}

/** The exams that this person may open: all, or those with an open assignment */
const mayOpen = (v: Viewer) => v.role === 'ADMIN' ? Prisma.sql`TRUE` : Prisma.sql`EXISTS (
  SELECT 1 FROM teacher_assignments a WHERE a.offering_id = e.offering_id AND a.teacher_id = ${v.id}::uuid AND a.ended_on IS NULL)`

const where = (subjectId: string, f: BankFilter, v: Viewer) => Prisma.join([
  Prisma.sql`q.subject_id = ${subjectId}::uuid`,
  ...searchWords(f.search ?? '').map((w) => Prisma.sql`strpos(q.search_text, ${w}) > 0`),
  ...(f.difficulty ? [Prisma.sql`k.difficulty = ${f.difficulty}::"Difficulty"`] : []),
  ...(f.hidden === undefined ? [] : [f.hidden ? Prisma.sql`q.hidden_at IS NOT NULL` : Prisma.sql`q.hidden_at IS NULL`]),
  ...(f.mine ? [Prisma.sql`q.added_by_id = ${v.id}::uuid`] : []),
  ...(f.used === undefined ? [] : [Prisma.sql`${f.used ? Prisma.empty : Prisma.sql`NOT`} EXISTS (
    SELECT 1 FROM exam_questions eq JOIN exams e ON e.id = eq.exam_id WHERE eq.question_id = q.id AND eq.state <> 'DROPPED' AND ${mayOpen(v)})`]),
], ' AND ')

export async function bankPage(tx: Tx, subjectId: string, f: BankFilter, v: Viewer, page: number, now: Date) {
  const rows = await tx.$queryRaw<(BankRow & { total: number })[]>`
    WITH found AS (
      SELECT q.id, q.version, q.hidden_at, q.added_by_id, q.created_at, q.import_number, count(*) OVER ()::int AS total
      FROM questions q JOIN answer_keys k ON k.question_id = q.id AND k.number = q.version
      WHERE ${where(subjectId, f, v)}
      ORDER BY q.created_at DESC, q.import_number, q.id LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}
    )
    SELECT f.id, f.version, x.text, x.options, x.option_keys AS "optionKeys", k.correct_key AS "correctKey", k.difficulty::text,
      f.hidden_at IS NOT NULL AS hidden, f.added_by_id = ${v.id}::uuid AS mine, f.total,
      EXISTS (SELECT 1 FROM exam_questions eq WHERE eq.question_id = f.id AND eq.exam_id = ${f.examId ?? null}::uuid AND eq.state <> 'DROPPED') AS "inExam",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('examId', e.id, 'type', e.type, 'name', e.name, 'semester', o.semester, 'year', y.start_date) ORDER BY e.created_at DESC)
        FROM exam_questions eq JOIN exams e ON e.id = eq.exam_id JOIN offerings o ON o.id = e.offering_id JOIN academic_years y ON y.id = o.academic_year_id
        WHERE eq.question_id = f.id AND eq.state <> 'DROPPED' AND e.id IS DISTINCT FROM ${f.examId ?? null}::uuid AND ${mayOpen(v)}), '[]') AS uses,
      EXISTS (SELECT 1 FROM exam_questions eq JOIN exams e ON e.id = eq.exam_id
        WHERE eq.question_id = f.id AND eq.state <> 'DROPPED' AND NOT ${mayOpen(v)} AND ${isReleased(now)}) AS "usedElsewhere"
    FROM found f
    JOIN question_versions x ON x.question_id = f.id AND x.number = f.version
    JOIN answer_keys k ON k.question_id = f.id AND k.number = f.version
    ORDER BY f.created_at DESC, f.import_number, f.id`
  return { total: rows[0]?.total ?? 0, rows: rows.map(({ total: _, ...r }) => r) }
}

/** 8.2 to 8.4: the random proposal, or how many there are */
export async function randomQuestions(tx: Tx, input: {
  subjectId: string; examId: string; offeringId: string; includeUsed: boolean; counts: Record<Difficulty, number>
}): Promise<{ ids: string[] } | { available: Record<Difficulty, number> }> {
  const rows = await tx.$queryRaw<{ id: string; difficulty: Difficulty }[]>`
    SELECT q.id, k.difficulty::text FROM questions q JOIN answer_keys k ON k.question_id = q.id AND k.number = q.version
    WHERE q.subject_id = ${input.subjectId}::uuid AND q.hidden_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM exam_questions eq JOIN exams e ON e.id = eq.exam_id
        WHERE eq.question_id = q.id AND eq.state <> 'DROPPED' AND e.cancelled_at IS NULL
          AND (e.id = ${input.examId}::uuid OR (${!input.includeUsed} AND e.offering_id = ${input.offeringId}::uuid)))
    ORDER BY random()`
  const of = (d: Difficulty) => rows.filter((r) => r.difficulty === d)
  const levels = ['EASY', 'MEDIUM', 'HARD'] as const
  if (levels.some((d) => of(d).length < input.counts[d])) {
    return { available: { EASY: of('EASY').length, MEDIUM: of('MEDIUM').length, HARD: of('HARD').length } }
  }
  return { ids: levels.flatMap((d) => of(d).slice(0, input.counts[d]).map((r) => r.id)) }
}
