import { Prisma } from '@/generated/prisma/client'
import type { Difficulty } from '@/generated/prisma/enums'

type Tx = Prisma.TransactionClient
// Only for admin: names of students and the correct answers

export type ReportView = {
  id: string; text: string; student: string; createdAt: Date; closedAt: Date | null; closedBy: string | null
  /** 6.3: the version that the student saw, when it is not the present one */
  seen: { text: string; options: string[] } | null
}
export type ReportEntry = {
  questionId: string; subjectId: string; subject: string; text: string; options: string[]; correct: number; difficulty: Difficulty; hidden: boolean
  open: number; reports: ReportView[]
}
const PAGE = 20

/** 6.1: how many questions have open reports */
export async function openReportCount(tx: Tx): Promise<number> {
  const [{ count }] = await tx.$queryRaw<{ count: number }[]>`SELECT count(DISTINCT question_id)::int AS count FROM question_reports WHERE closed_at IS NULL`
  return count
}

/** 6.1 to 6.6. Open: the oldest open report first. Closed: the one closed last first */
export async function reportPage(tx: Tx, f: { subjectId?: string; closed: boolean }, page: number): Promise<{ entries: ReportEntry[]; total: number }> {
  const state = f.closed ? Prisma.sql`r.closed_at IS NOT NULL` : Prisma.sql`r.closed_at IS NULL`
  const order = f.closed ? Prisma.sql`max(r.closed_at) DESC` : Prisma.sql`min(r.created_at)`
  const found = await tx.$queryRaw<{ id: string; total: number }[]>`
    SELECT r.question_id AS id, (count(*) OVER ())::int AS total FROM question_reports r JOIN questions q ON q.id = r.question_id
    WHERE ${state} AND (${f.subjectId ?? null}::uuid IS NULL OR q.subject_id = ${f.subjectId ?? null}::uuid)
    GROUP BY r.question_id ORDER BY ${order}, r.question_id LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`
  const ids = found.map((x) => x.id)
  const questions = new Map((await tx.question.findMany({
    where: { id: { in: ids } },
    select: { id: true, version: true, hiddenAt: true, subject: { select: { id: true, name: true } }, currentVersion: { include: { answerKey: true } } },
  })).map((q) => [q.id, q]))
  const reports = await tx.questionReport.findMany({
    where: { questionId: { in: ids } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { student: { select: { fullName: true } }, closedBy: { select: { fullName: true } }, questionVersion: { select: { text: true, options: true } } },
  })
  const entries = ids.map((id): ReportEntry => {
    const q = questions.get(id)!, v = q.currentVersion, all = reports.filter((r) => r.questionId === id)
    return {
      questionId: id, subjectId: q.subject.id, subject: q.subject.name, text: v.text, options: v.options, hidden: q.hiddenAt !== null,
      correct: v.optionKeys.indexOf(v.answerKey!.correctKey), difficulty: v.answerKey!.difficulty, open: all.filter((r) => !r.closedAt).length,
      reports: all.filter((r) => (r.closedAt !== null) === f.closed).map((r) => ({
        id: r.id, text: r.text, student: r.student.fullName, createdAt: r.createdAt, closedAt: r.closedAt, closedBy: r.closedBy?.fullName ?? null,
        seen: r.version === q.version ? null : r.questionVersion,
      })),
    }
  })
  return { entries, total: found[0]?.total ?? 0 }
}
