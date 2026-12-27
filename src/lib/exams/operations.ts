import type { Prisma } from '@/generated/prisma/client'
import { taughtOffering } from '@/lib/academics/access'
import {
  DONE, fail, runChange, type Change, type Confirmed, type Op, type Outcome,
} from '@/lib/academics/change'
import { groupWarnings, type Warning } from '@/lib/academics/warnings'
import { moveDeadlines } from '@/lib/db/queries/exam-attempts'
import {
  countQuestions, findExam, findSubjectOf, insertExam, nameIsTaken, saveExam, semesterOf,
} from '@/lib/db/queries/exam-changes'
import { messages, type MessageKey } from '@/lib/i18n'
import { lockBank } from '@/lib/question-bank/locks'
import { normalizeName } from '@/lib/security'
import { contentWarnings, logExam, openExam, stopFor } from './access'
import { checkDates, mergeSettings, missingFor, outsideDays, validShare, type Missing, type Settings } from './rules'

// Exams: creating, settings and states. Their questions are in questions.ts

type NewExam = { id: string; offeringId: string; name: string; type: 'ADDITIONAL' | 'DEMO'; percentage: string | null }

/** 7.2 and 7.3 */
export const createExam: Op<NewExam, { id: string }> = (ctx, { id, offeringId, type, ...input }) =>
  runChange(ctx, async (c) => {
    // Also for a wrong ID, so a teacher learns nothing about other offerings (14.2)
    const allowed = c.role === 'ADMIN'
      || (c.role === 'TEACHER' && type === 'DEMO' && (await taughtOffering(c.tx, c.actorId!, offeringId)) !== null)
    if (!allowed) return fail('auth.actionForbidden')
    const subjectId = await findSubjectOf(c.tx, offeringId)
    if (subjectId === null) return fail('academics.staleData')
    await lockBank(c, subjectId)

    const name = normalizeName(input.name)
    const percentage = type === 'DEMO' ? '0' : (input.percentage ?? '')
    const before = await findExam(c.tx, id)
    if (before) {
      // AS 20.9: sent twice. With other values it is not the same request, and "saved" would be wrong
      const same = before.offeringId === offeringId && before.createdById === c.actorId && before.type === type
        && before.name === name && validShareOrDemo(type, percentage) && before.percentage.equals(percentage)
      return same ? { success: true, data: { id } } : fail('academics.staleData')
    }
    const wrong = await nameError(c, offeringId, name, null)
    if (wrong) return fail(wrong, 'name')
    if (!validShareOrDemo(type, percentage)) return fail('exams.percentageInvalid', 'percentage')
    await insertExam(c.tx, { id, offeringId, type, name, percentage, createdAt: c.now, createdById: c.actorId })
    await logExam(c, 'exam_created', { id, offeringId }, { type, percentage })
    return { success: true, data: { id } }
  }, null)

const validShareOrDemo = (type: NewExam['type'], percentage: string) => type === 'DEMO' || validShare(percentage)

/** 7.5. The midterm and the final have the name of their type */
async function nameError(c: Change, offeringId: string, name: string, ownId: string | null): Promise<MessageKey | null> {
  if (!/[\p{L}\p{N}]/u.test(name)) return 'exams.nameRequired' // Also one that nobody could read
  const { MIDTERM, FINAL } = messages.exams.type
  if (name === MIDTERM || name === FINAL) return 'exams.nameTaken'
  return (await nameIsTaken(c.tx, offeringId, name, ownId)) ? 'exams.nameTaken' : null
}

/** 8.12: saves only what the user changed. `seen`: the values that the page showed */
export const updateExam: Op<{ examId: string; seen: Settings; wanted: Settings } & Confirmed> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, input.examId)
    if (opened.stop) return opened.stop
    const { exam, started, released } = opened.x
    const wanted = { ...input.wanted, name: input.wanted.name && normalizeName(input.wanted.name) }
    const changes = mergeSettings(exam, input.seen, wanted)
    if (!changes) return fail('academics.staleData')
    const fields = Object.keys(changes) as (keyof Settings)[]
    if (fields.length === 0) return DONE
    const datesChange = 'startsAt' in changes || 'endsAt' in changes
    if (datesChange && c.role !== 'ADMIN' && exam.type !== 'DEMO') return fail('auth.actionForbidden') // 9.2

    if ('name' in changes) {
      if (exam.name === null) return fail('academics.staleData') // 7.6
      const wrong = await nameError(c, exam.offeringId, changes.name ?? '', exam.id)
      if (wrong) return fail(wrong, 'name')
    }
    const next = { ...exam, ...changes }
    const wrong = checkDates(next, 'endsAt' in changes, c.now)
    if (wrong) return fail(wrong, wrong.startsWith('exams.duration') ? 'duration' : 'end')
    const missing = missingFor(next, 1) // This change never takes the questions away
    if (exam.publishedAt && missing.length > 0) return cannotPublish(missing)
    if (started && 'startsAt' in changes && next.startsAt! > c.now) return fail('exams.startInFuture', 'start') // 10.7

    const warnings: Warning[] = []
    if ('shuffleQuestions' in changes || 'shuffleOptions' in changes) {
      warnings.push(...contentWarnings(opened.x).flatMap((group) => group.warnings))
    }
    for (const date of outsideDays([changes.startsAt, changes.endsAt], semesterOf(exam))) {
      warnings.push({ code: 'W27', params: { date } })
    }
    if (started && (datesChange || 'durationMinutes' in changes)) warnings.push({ code: 'W29', params: {} })
    if (released && datesChange) warnings.push({ code: 'W30', params: {} })
    const groups = groupWarnings(null, warnings)
    const stop = stopFor(c, groups, input.confirmed)
    if (stop) return stop

    await saveExam(c.tx, exam.id, changes)
    if ('endsAt' in changes || 'durationMinutes' in changes) await moveDeadlines(c.tx, exam.id, c.now)
    const values = (from: Settings): Prisma.InputJsonObject =>
      Object.fromEntries(fields.map((field) => [field, from[field] instanceof Date ? from[field].toISOString() : from[field]]))
    await logExam(c, 'exam_updated', exam, { old: values(exam), new: values(next) }, groups)
    return DONE
  }, null)

/** 9.6, with the list of what is missing */
export const cannotPublish = (missing: Missing[]): Outcome<never> => ({
  ...fail('exams.cannotPublish'),
  params: { list: missing.map((part) => messages.examsNew.missing[part]).join(messages.ui.listSeparator) },
})

export const publishExam: Op<{ examId: string }> = (ctx, { examId }) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, examId)
    if (opened.stop) return opened.stop
    const { exam } = opened.x
    if (exam.publishedAt) return DONE
    const missing = missingFor(exam, await countQuestions(c.tx, exam.id))
    if (missing.length > 0) return cannotPublish(missing)
    if (exam.endsAt! <= c.now) return fail('exams.endPassed')
    await saveExam(c.tx, exam.id, { publishedAt: c.now })
    await logExam(c, 'exam_published', exam)
    return DONE
  }, null)

/** 9.8. The release starts again too: new students must not see the answers of the first time (12.1) */
export const unpublishExam: Op<{ examId: string }> = (ctx, { examId }) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, examId)
    if (opened.stop) return opened.stop
    const { exam, started } = opened.x
    if (!exam.publishedAt) return DONE
    if (started) return fail('exams.cannotUnpublish')
    await saveExam(c.tx, exam.id, { publishedAt: null, releasedAt: null })
    await logExam(c, 'exam_unpublished', exam)
    return DONE
  }, null)

/** 10.8. A teacher only a demo exam, and only before the first start */
export const cancelExam: Op<{ examId: string } & Confirmed> = (ctx, { examId, confirmed }) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, examId)
    if (opened.stop) return opened.stop
    const { exam, started } = opened.x
    if (c.role !== 'ADMIN' && exam.type !== 'DEMO') return fail('auth.actionForbidden')
    const groups = groupWarnings(null, started ? [{ code: 'W31', params: {} }] : [])
    const stop = stopFor(c, groups, confirmed)
    if (stop) return stop
    await saveExam(c.tx, exam.id, { cancelledAt: c.now })
    await logExam(c, 'exam_cancelled', exam, {}, groups)
    return DONE
  }, null)

/** 10.10: as published when a student had started it. A draft forgets its release, as in unpublishExam() */
export const restoreExam: Op<{ examId: string }> = (ctx, { examId }) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, examId, { adminOnly: true, cancelled: true })
    if (opened.stop) return opened.stop
    const { exam, started } = opened.x
    const wrong = exam.name !== null && (await nameError(c, exam.offeringId, exam.name, exam.id))
    if (wrong) return fail(wrong)
    await saveExam(c.tx, exam.id, {
      cancelledAt: null, ...(started ? { publishedAt: c.now } : { publishedAt: null, releasedAt: null }),
    })
    await logExam(c, 'exam_restored', exam, { published: started })
    return DONE
  }, null)
