import { toColumn } from '@/lib/academics/calendar'
import { fail, recordChange, runChange, type Change, type ChangeContext, type Outcome } from '@/lib/academics/change'
import type { OpenExamInfo } from '@/lib/db/queries/own-exams'
import { closingExams, practiceState, practiceSubjects } from '@/lib/db/queries/practice-exams'
import { pickForPractice } from '@/lib/db/queries/practice-questions'
import { countCorrect } from '@/lib/db/queries/practice-results'
import { formatDate, formatTime, messages } from '@/lib/i18n'
import { cleanText, isBlank, lengthOf } from '@/lib/question-bank/text'
import { MAX_REPORT, MIN_QUESTIONS, REPORTS_PER_DAY, timeIsOver } from './rules'

// Lock order: the practice exams of this student, the row of the student. Nothing of the bank or of an exam is locked.
// The first lock puts all requests of one student in a row, so the limits, "one unfinished" and "submitted once" need nothing else.
// runChange() reads `c.now` after both locks. This time decides whether an exam is open, and it is the time that is saved (7.8).

const byStudent = <T>(ctx: ChangeContext, work: (c: Change, studentId: string) => Promise<Outcome<T>>) =>
  runChange<T>(ctx, async (c) => c.role === 'STUDENT' ? work(c, c.actorId!) : fail('auth.actionForbidden'),
    ctx.actor === 'automatic' ? null : `practice:${ctx.actor.id}`)

export const examName = (e: Pick<OpenExamInfo, 'type' | 'name'>): string => e.name ?? messages.exams.type[e.type]
/** 2.5 */
const closedBy = (e: OpenExamInfo) =>
  ({ ...fail('practice.openExam'), params: { exam: examName(e), date: formatDate(e.endsAt), time: formatTime(e.endsAt) } })

// ---------------------------------------------------------------- Creating (Requirement 1)

export type Created = { id: string } | { ask: 'FEWER'; count: number } | { ask: 'UNFINISHED'; unfinishedId: string }

/**
 * `id` comes from the form, so sending it twice creates one. An `ask` saves nothing: the student confirms FEWER by sending this count,
 * and UNFINISHED by sending the ID of the practice exam that ends.
 */
export const createPractice = (ctx: ChangeContext, limit: number, input: { id: string; subjectId: string; count: number; ends: string | null }) =>
  byStudent<Created>(ctx, async (c, studentId) => {
    if ((await practiceSubjects(c.tx, studentId, input.subjectId)).length === 0) return fail('auth.actionForbidden')
    const [exam] = await closingExams(c.tx, studentId, c.now, input.subjectId)
    if (exam) return closedBy(exam)
    const same = await c.tx.practiceExam.findUnique({ where: { id: input.id }, select: { studentId: true } })
    if (same) return same.studentId === studentId ? { success: true, data: { id: input.id } } : fail('auth.actionForbidden')

    const day = toColumn(c.today)
    const { _max } = await c.tx.practiceExam.aggregate({ where: { studentId, day }, _max: { dayNumber: true } })
    const before = _max.dayNumber ?? 0
    if (before >= limit) return { ...fail('practice.dayLimit'), params: { count: String(limit) } }

    const picked = await pickForPractice(c.tx, input.subjectId, input.count)
    if (picked.length < MIN_QUESTIONS) return fail('practice.notEnough')
    if (picked.length < input.count) return { success: true, data: { ask: 'FEWER', count: picked.length } }

    const old = await c.tx.practiceExam.findFirst({
      where: { studentId, subjectId: input.subjectId, submittedAt: null, replacedAt: null },
      select: { id: true, createdAt: true },
    })
    if (old) {
      if (!timeIsOver(old.createdAt, c.now) && old.id !== input.ends) return { success: true, data: { ask: 'UNFINISHED', unfinishedId: old.id } }
      await c.tx.practiceExam.update({ where: { id: old.id }, data: { replacedAt: c.now } })
    }
    await c.tx.practiceExam.create({ data: {
      id: input.id, studentId, subjectId: input.subjectId, day, dayNumber: before + 1, questionCount: picked.length, createdAt: c.now,
    } })
    await c.tx.practiceQuestion.createMany({ data: picked.map((q, i) => ({ practiceExamId: input.id, place: i + 1, questionId: q.id, version: q.version })) })
    return { success: true, data: { id: input.id } }
  })

// ---------------------------------------------------------------- Answering and submitting (Requirement 3)

/** [place, option key] */
export type PracticeAnswer = [place: number, optionKey: number]
export type Saved = { state: 'OPEN' | 'SUBMITTED' }

/**
 * A save never reads the correct answers, and no answer says whether something is right (7.5).
 * `submit` saves the choices of the page and ends the practice exam in one change. The score is on the result page.
 */
export const savePractice = (ctx: ChangeContext, input: { id: string; answers: PracticeAnswer[]; submit: boolean }) =>
  byStudent<Saved>(ctx, async (c, studentId) => {
    const found = await practiceState(c.tx, studentId, input.id, c.now)
    if (!found) return fail('auth.actionForbidden')
    if (found.state === 'CLOSED') return closedBy(found.exam) // 4.6: also the second sending of a submission
    if (found.state === 'SUBMITTED') return input.submit ? { success: true, data: { state: 'SUBMITTED' } } : fail('academics.staleData') // 3.5
    if (found.state === 'OVER') return fail('practice.over')

    if (input.answers.length > 0) {
      const changed = await c.tx.$executeRaw`
        UPDATE practice_questions p SET option_key = n.option_key
        FROM unnest(${input.answers.map((a) => a[0])}::smallint[], ${input.answers.map((a) => a[1])}::smallint[]) n (place, option_key)
        WHERE p.practice_exam_id = ${input.id}::uuid AND p.place = n.place`
      if (changed !== input.answers.length) return fail('auth.actionForbidden')
    }
    if (!input.submit) return { success: true, data: { state: 'OPEN' } }
    await c.tx.practiceExam.update({ where: { id: input.id }, data: { submittedAt: c.now, correct: await countCorrect(c.tx, input.id) } })
    return { success: true, data: { state: 'SUBMITTED' } }
  })

// ---------------------------------------------------------------- Reports (Requirements 5 and 6)

export const reportQuestion = (ctx: ChangeContext, input: { practiceExamId: string; place: number; text: string }) =>
  byStudent(ctx, async (c, studentId) => {
    const found = await practiceState(c.tx, studentId, input.practiceExamId, c.now)
    if (found?.state === 'CLOSED') return closedBy(found.exam)
    if (found?.state !== 'SUBMITTED') return fail('auth.actionForbidden')
    if (!found.details) return fail('practice.detailsGone')
    const question = await c.tx.practiceQuestion.findUnique({
      where: { practiceExamId_place: { practiceExamId: input.practiceExamId, place: input.place } }, select: { questionId: true, version: true },
    })
    if (!question) return fail('auth.actionForbidden')

    const text = cleanText(input.text)
    if (isBlank(text)) return fail('questionReports.textRequired', 'text')
    if (lengthOf(text) > MAX_REPORT) return fail('questionBank.tooLong', 'text')
    const { questionId, version } = question
    if (await c.tx.questionReport.findUnique({ where: { studentId_questionId_version: { studentId, questionId, version } } })) return fail('questionReports.already')
    const day = toColumn(c.today)
    if (await c.tx.questionReport.count({ where: { studentId, day } }) >= REPORTS_PER_DAY) return fail('questionReports.dayLimit')
    const { id } = await c.tx.questionReport.create({ data: { studentId, questionId, version, day, text, createdAt: c.now } })
    await recordChange(c, [{ action: 'question_reported', details: { subjectId: found.row.subjectId, questionId, reportIds: [id] } }])
    return { success: true, data: null }
  })

/** 6.5, 6.6: closes or opens exactly the reports that admin saw. One that arrived later is not in the list, so it stays open */
export const setReportsClosed = (ctx: ChangeContext, input: { questionId: string; reportIds: string[]; closed: boolean }) =>
  runChange(ctx, async (c) => {
    if (c.role !== 'ADMIN') return fail('auth.actionForbidden')
    const rows = await c.tx.$queryRaw<{ id: string; closed: boolean; subjectId: string }[]>`
      SELECT r.id, r.closed_at IS NOT NULL AS closed, q.subject_id AS "subjectId" FROM question_reports r JOIN questions q ON q.id = r.question_id
      WHERE r.question_id = ${input.questionId}::uuid AND r.id = ANY(${input.reportIds}::uuid[]) ORDER BY r.id FOR NO KEY UPDATE OF r`
    if (rows.length !== input.reportIds.length) return fail('academics.staleData')
    const ids = rows.filter((r) => r.closed !== input.closed).map((r) => r.id)
    if (ids.length === 0) return { success: true, data: null } // Sent twice, or another admin was faster
    await c.tx.questionReport.updateMany({ where: { id: { in: ids } }, data: input.closed ? { closedAt: c.now, closedById: c.actorId } : { closedAt: null, closedById: null } })
    await recordChange(c, [{ action: input.closed ? 'question_reports_closed' : 'question_reports_reopened',
      details: { subjectId: rows[0].subjectId, questionId: input.questionId, reportIds: ids } }])
    return { success: true, data: null }
  }, null)
