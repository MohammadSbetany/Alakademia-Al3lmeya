import type { Prisma } from '@/generated/prisma/client'
import { taughtOffering } from '@/lib/academics/access'
import { DONE, fail, runChange, type Change, type Confirmed, type Op, type Outcome } from '@/lib/academics/change'
import type { WarningGroup } from '@/lib/academics/warnings'
import { findExamPlace, saveExam } from '@/lib/db/queries/exam-changes'
import {
  bankVersions, examRows, insertRows, rowsToCopy, savePoints, saveRow, type NewRow,
} from '@/lib/db/queries/exam-questions'
import { contentWarnings, logExam, openExam, stopFor, type OpenExam } from './access'
import { cannotPublish } from './operations'
import { validShare } from './rules'

// The questions of an exam (Requirement 8). None of these operations changes the bank

export const MAX_QUESTIONS = 200

/** 15.1: preparation before the first start, a correction afterwards */
export async function logContent(c: Change, x: OpenExam, details: Prisma.InputJsonObject, groups: WarningGroup[]): Promise<void> {
  if (x.started) await saveExam(c.tx, x.exam.id, { correctedAt: c.now })
  await logExam(c, x.started ? 'exam_corrected' : 'exam_questions_changed', x.exam, details, groups)
}

type Added = { added: number }
const NONE = { success: true as const, data: { added: 0 } }

/**
 * For every operation that adds questions: the rows that are not in the exam yet, with the version that the bank has
 * now, behind the others. All or none (8.11). The operation confirms the warnings and then calls insertRows().
 */
export async function newRows(
  c: Change,
  { exam, subjectId }: OpenExam,
  wanted: { questionId: string; points: string }[]
): Promise<Outcome<NewRow[]>> {
  const rows = await examRows(c.tx, exam.id)
  const states = new Map(rows.map(({ questionId, state }) => [questionId, state]))
  // One that was removed after the first start comes back only with "undo" (10.5)
  const fresh = wanted.filter(({ questionId }) => (states.get(questionId) ?? 'DROPPED') === 'DROPPED')
  if (fresh.length === 0) return { success: true, data: [] }
  if (rows.filter(({ state }) => state === 'IN').length + fresh.length > MAX_QUESTIONS) return fail('exams.tooManyQuestions')
  const versions = await bankVersions(c.tx, subjectId, fresh.map(({ questionId }) => questionId))
  if (versions.size < fresh.length) return fail('academics.staleData') // Hidden meanwhile, or of another subject
  const last = Math.max(0, ...rows.map(({ position }) => position))
  return {
    success: true,
    data: fresh.map(({ questionId, points }, i) => ({
      questionId, points, version: versions.get(questionId)!, position: last + 1 + i, dropped: states.has(questionId),
    })),
  }
}

export const idsOf = (rows: { questionId: string }[]): string[] => rows.map(({ questionId }) => questionId)

/** 8.1 and 8.2: also the random questions arrive as IDs, because the user saw them first. 1 point each (8.7) */
export const addQuestions: Op<{ examId: string; questionIds: string[] } & Confirmed, Added> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, input.examId)
    if (opened.stop) return opened.stop
    const rows = await newRows(c, opened.x, [...new Set(input.questionIds)].map((questionId) => ({ questionId, points: '1' })))
    if (!rows.success) return rows
    if (rows.data.length === 0) return NONE
    const groups = contentWarnings(opened.x)
    const stop = stopFor(c, groups, input.confirmed)
    if (stop) return stop
    await insertRows(c.tx, input.examId, rows.data, c.now)
    await logContent(c, opened.x, { added: idsOf(rows.data) }, groups)
    return { success: true, data: { added: rows.data.length } }
  }, null)

/** 8.6: from another exam of the subject that the user may open, with its points */
export const copyQuestions: Op<{ examId: string; fromExamId: string } & Confirmed, Added> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, input.examId)
    if (opened.stop) return opened.stop
    const from = await findExamPlace(c.tx, input.fromExamId)
    const mayOpen = c.role === 'ADMIN' || (from && (await taughtOffering(c.tx, c.actorId!, from.offeringId)))
    if (!mayOpen) return fail('auth.actionForbidden') // Also for a wrong ID (14.2)
    if (from?.subjectId !== opened.x.subjectId) return fail('academics.staleData')
    const rows = await newRows(c, opened.x, await rowsToCopy(c.tx, input.fromExamId))
    if (!rows.success) return rows
    if (rows.data.length === 0) return NONE
    const groups = contentWarnings(opened.x)
    const stop = stopFor(c, groups, input.confirmed)
    if (stop) return stop
    await insertRows(c.tx, input.examId, rows.data, c.now)
    await logContent(c, opened.x, { added: idsOf(rows.data) }, groups)
    return { success: true, data: { added: rows.data.length } }
  }, null)

/**
 * 8.8 and 10.5. Before the first start the row is only dropped; afterwards it stays visible to admin with the answers
 * of the students, and `take: false` ("undo") brings it back.
 */
export const removeQuestion: Op<{ examId: string; examQuestionId: string; take: boolean } & Confirmed> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, input.examId)
    if (opened.stop) return opened.stop
    const { exam, started } = opened.x
    const rows = await examRows(c.tx, exam.id)
    const row = rows.find(({ id }) => id === input.examQuestionId)
    if (!row || (!input.take && row.state === 'DROPPED')) return fail('academics.staleData')
    if ((row.state === 'IN') !== input.take) return DONE // Sent twice
    const count = rows.filter(({ state }) => state === 'IN').length
    if (input.take && exam.publishedAt && count === 1) return cannotPublish(['questions']) // 9.6
    if (!input.take && count >= MAX_QUESTIONS) return fail('exams.tooManyQuestions')
    const groups = contentWarnings(opened.x)
    const stop = stopFor(c, groups, input.confirmed)
    if (stop) return stop
    await saveRow(c.tx, row.id, { state: !input.take ? 'IN' : started ? 'REMOVED' : 'DROPPED' })
    await logContent(c, opened.x, { [input.take ? 'removed' : 'returned']: [row.questionId] }, groups)
    return DONE
  }, null)

/** 8.8 and 8.12: `up` moves it before the neighbour that the page showed above it, otherwise behind the one below it */
export const moveQuestion: Op<{ examId: string; examQuestionId: string; neighbourId: string; up: boolean } & Confirmed> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, input.examId)
    if (opened.stop) return opened.stop
    const rows = (await examRows(c.tx, opened.x.exam.id)).filter(({ state }) => state === 'IN')
    const [place, other] = [input.examQuestionId, input.neighbourId].map((id) => rows.findIndex((row) => row.id === id))
    if (place < 0 || other < 0 || Math.abs(place - other) !== 1) return fail('academics.staleData')
    if (place < other === input.up) return DONE // Sent twice: it must not move back
    const groups = contentWarnings(opened.x)
    const stop = stopFor(c, groups, input.confirmed)
    if (stop) return stop
    const [a, b] = [rows[place], rows[other]]
    await saveRow(c.tx, a.id, { position: b.position })
    await saveRow(c.tx, b.id, { position: a.position })
    await logContent(c, opened.x, { moved: [a.questionId, b.questionId] }, groups)
    return DONE
  }, null)

/** 8.7: for one question or for all. `seen`: the points that the page showed, by the ID of the exam question */
export const setPoints: Op<{ examId: string; seen: Record<string, string>; points: string } & Confirmed> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, input.examId)
    if (opened.stop) return opened.stop
    if (!validShare(input.points)) return fail('exams.pointsInvalid', 'points')
    const seen = new Map(Object.entries(input.seen))
    const rows = (await examRows(c.tx, opened.x.exam.id)).filter(({ id, state }) => state === 'IN' && seen.has(id))
    if (rows.length < seen.size) return fail('academics.staleData')
    const other = rows.filter((row) => !row.points.equals(input.points))
    if (other.length === 0) return DONE
    // Another person changed one of them to something else (8.12)
    if (other.some(({ id, points }) => !points.equals(seen.get(id)!))) return fail('academics.staleData')
    const groups = contentWarnings(opened.x)
    const stop = stopFor(c, groups, input.confirmed)
    if (stop) return stop
    await savePoints(c.tx, other.map(({ id }) => id), input.points)
    const points = other.map((row) => ({ questionId: row.questionId, old: row.points.toString(), new: input.points }))
    await logContent(c, opened.x, { points }, groups)
    return DONE
  }, null)
