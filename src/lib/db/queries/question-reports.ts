import { Prisma } from '@/generated/prisma/client'
import type { Difficulty } from '@/generated/prisma/enums'
import { range, toPage, type Page } from './pages'

type Tx = Prisma.TransactionClient

// The lists are only for admin: names of students and the correct answers

/** `correct` is the place of the right option, from 0 */
export type SeenQuestion = { text: string; options: string[]; correct: number }
export type ReportView = {
  id: string
  text: string
  student: string
  createdAt: Date
  closedAt: Date | null
  closedBy: string | null
  /** 6.3: the version that the student saw, when it is not the present one */
  seen: SeenQuestion | null
}
export type ReportEntry = SeenQuestion & {
  questionId: string
  subjectId: string
  subject: string
  difficulty: Difficulty
  hidden: boolean
  /** How many open reports, also in the list of the closed ones */
  open: number
  reports: ReportView[]
}

/** 6.1: how many questions have open reports */
export async function openReportCount(tx: Tx): Promise<number> {
  const [{ count }] = await tx.$queryRaw<{ count: number }[]>`
    SELECT count(DISTINCT question_id)::int AS count FROM question_reports WHERE closed_at IS NULL`
  return count
}

const version = { select: { text: true, options: true, optionKeys: true, answerKey: { select: { correctKey: true, difficulty: true } } } }
type Version = Prisma.QuestionVersionGetPayload<typeof version>
function shown({ text, options, optionKeys, answerKey }: Version): SeenQuestion {
  if (!answerKey) throw new Error('A version has a correct answer')
  return { text, options, correct: optionKeys.indexOf(answerKey.correctKey) }
}

/** 6.1 to 6.6: one entry for each question. Open: the oldest open report first. Closed: the one closed last first */
export async function reportPage(
  tx: Tx,
  { subjectId = null, closed }: { subjectId?: string | null; closed: boolean },
  page: number
): Promise<Page<ReportEntry>> {
  const order = closed ? Prisma.sql`max(r.closed_at) DESC` : Prisma.sql`min(r.created_at)`
  const groups = Prisma.sql`
    SELECT r.question_id AS id, row_number() OVER (ORDER BY ${order}, r.question_id) AS place, (count(*) OVER ())::int AS total
    FROM question_reports r JOIN questions q ON q.id = r.question_id
    WHERE (r.closed_at IS NOT NULL) = ${closed} AND (${subjectId}::uuid IS NULL OR q.subject_id = ${subjectId}::uuid)
    GROUP BY r.question_id`
  const rows = await tx.$queryRaw<{ id: string; total: number }[]>`
    WITH g AS (${groups}) SELECT id, total FROM g ORDER BY place ${range(page, Prisma.sql`SELECT count(*) FROM g`)}`
  const found = toPage(rows, page)
  return { ...found, items: await loadEntries(tx, found.items.map(({ id }) => id), closed) }
}

async function loadEntries(tx: Tx, ids: string[], closed: boolean): Promise<ReportEntry[]> {
  const questions = await tx.question.findMany({
    where: { id: { in: ids } },
    select: { id: true, version: true, hiddenAt: true, subject: { select: { id: true, name: true } }, currentVersion: version },
  })
  const reports = await tx.questionReport.findMany({
    where: { questionId: { in: ids } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { student: { select: { fullName: true } }, closedBy: { select: { fullName: true } }, questionVersion: version },
  })
  return ids.flatMap((id) => {
    const question = questions.find((q) => q.id === id)
    if (!question?.currentVersion.answerKey) return []
    const own = reports.filter((r) => r.questionId === id)
    return [{
      questionId: id,
      subjectId: question.subject.id,
      subject: question.subject.name,
      ...shown(question.currentVersion),
      difficulty: question.currentVersion.answerKey.difficulty,
      hidden: question.hiddenAt !== null,
      open: own.filter((r) => !r.closedAt).length,
      reports: own.filter((r) => (r.closedAt !== null) === closed).map((r) => ({
        id: r.id, text: r.text, student: r.student.fullName, createdAt: r.createdAt,
        closedAt: r.closedAt, closedBy: r.closedBy?.fullName ?? null,
        seen: r.version === question.version ? null : shown(r.questionVersion),
      })),
    }]
  })
}

// ---------------------------------------------------------------- The reads and writes of the operations

export const findReported = (tx: Tx, practiceExamId: string, place: number) =>
  tx.practiceQuestion.findUnique({
    where: { practiceExamId_place: { practiceExamId, place } }, select: { questionId: true, version: true },
  })

/** 5.4: in whatever practice exam */
export const hasReported = async (tx: Tx, studentId: string, question: { questionId: string; version: number }): Promise<boolean> =>
  (await tx.questionReport.count({ where: { studentId, ...question } })) > 0

export const countReports = (tx: Tx, studentId: string, day: Date): Promise<number> =>
  tx.questionReport.count({ where: { studentId, day } })

export const insertReport = async (tx: Tx, data: Prisma.QuestionReportUncheckedCreateInput): Promise<string> =>
  (await tx.questionReport.create({ data, select: { id: true } })).id

/** Those that belong to this question, locked, so two admins do not write two audit entries. The IDs are as the database writes them */
export const lockReports = (tx: Tx, questionId: string, ids: string[]) =>
  tx.$queryRaw<{ id: string; closed: boolean; questionId: string; subjectId: string }[]>`
    SELECT r.id, r.closed_at IS NOT NULL AS closed, r.question_id AS "questionId", q.subject_id AS "subjectId"
    FROM question_reports r JOIN questions q ON q.id = r.question_id
    WHERE r.question_id = ${questionId}::uuid AND r.id = ANY(${ids}::uuid[]) ORDER BY r.id FOR NO KEY UPDATE OF r`

/** `closed` null: opens them again */
export async function closeReports(tx: Tx, ids: string[], closed: { at: Date; byId: string } | null): Promise<void> {
  await tx.questionReport.updateMany({
    where: { id: { in: ids } }, data: { closedAt: closed?.at ?? null, closedById: closed?.byId ?? null },
  })
}
