import { Prisma } from '@/generated/prisma/client'
import { fromColumn, type Day } from '@/lib/academics/calendar'
import { taughtOffering } from '@/lib/academics/access'
import { fail, recordChange, runChange, type Change, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { groupWarnings, type Warning } from '@/lib/academics/warnings'
import type { AuditAction } from '@/lib/audit'
import { messages } from '@/lib/i18n'
import { checkContent, keepKeys, newKeys, sameContent, sameTexts, store, type ContentInput, type StoredContent } from '@/lib/question-bank/content'
import {
  changeInBank, findTwin, insertQuestion, loadVersion, nextNumber, runSave, setBankVersion, writeVersion, type SaveOutcome,
} from '@/lib/question-bank/operations'
import { contentWarnings, lockBank, openExam, stopFor, type LockedExam, type OpenExam } from './access'
import { moveDeadlines } from './deadlines'
import { checkDates, mergeSettings, missingFor, outsideDays, validShare, type Settings } from './rules'

export const MAX_QUESTIONS = 200
type Confirmed = { confirmed: string[] }
const done = { success: true as const, data: null }

type Log = { confirmed?: ReturnType<typeof contentWarnings> } & Record<string, unknown>
export async function log(c: Change, action: AuditAction, exam: { id: string; offeringId: string }, { confirmed = [], ...rest }: Log = {}) {
  const warnings = confirmed.flatMap((g) => g.warnings)
  await recordChange(c, [{ action, details: {
    examId: exam.id, offeringId: exam.offeringId, ...rest, ...(warnings.length > 0 ? { warnings } : {}),
  } as Prisma.InputJsonObject }])
}

export const countQuestions = (c: Change, examId: string) => c.tx.examQuestion.count({ where: { examId, state: 'IN' } })

// ---------------------------------------------------------------- Creating (Requirement 7)

/** Called by the one function of academic-structure that creates offerings, in its transaction (7.1) */
export async function createOfficialExams(c: Change, offeringId: string): Promise<void> {
  for (const type of ['MIDTERM', 'FINAL'] as const) {
    const exam = await c.tx.exam.create({ data: { offeringId, type, percentage: 40, createdAt: c.now, createdById: c.actorId } })
    await log(c, 'exam_created', exam, { type, percentage: '40' })
  }
}

export const createExam = (ctx: ChangeContext, input: {
  id: string; offeringId: string; name: string; type: 'ADDITIONAL' | 'DEMO'; percentage: string | null
}) => runChange<{ id: string }>(ctx, async (c) => {
  const allowed = c.role === 'ADMIN' || (c.role === 'TEACHER' && input.type === 'DEMO' && await taughtOffering(c.tx, c.actorId!, input.offeringId))
  if (!allowed) return fail('auth.actionForbidden')
  const offering = await c.tx.offering.findUnique({ where: { id: input.offeringId } })
  if (!offering || !(await lockBank(c, offering.subjectId))) return fail('academics.staleData')
  if (await c.tx.exam.findFirst({ where: { id: input.id, offeringId: offering.id } })) return { success: true, data: { id: input.id } } // Sent twice
  const name = input.name.trim().replace(/\s+/g, ' ')
  const wrong = await nameProblem(c, offering.id, name, null)
  if (wrong) return fail(wrong, 'name')
  if (input.type === 'ADDITIONAL' && !validShare(input.percentage ?? '')) return fail('exams.percentageInvalid', 'percentage')
  const percentage = input.type === 'DEMO' ? '0' : input.percentage!
  const exam = await c.tx.exam.create({ data: {
    id: input.id, offeringId: offering.id, type: input.type, name, percentage, createdAt: c.now, createdById: c.actorId,
  } })
  await log(c, 'exam_created', exam, { type: input.type, percentage })
  return { success: true, data: { id: exam.id } }
}, null)

/** 7.5. The midterm and the final have the name of their type */
async function nameProblem(c: Change, offeringId: string, name: string, ownId: string | null) {
  if (name === '') return 'exams.nameRequired' as const
  if (name === messages.exams.type.MIDTERM || name === messages.exams.type.FINAL) return 'exams.nameTaken' as const
  const same = await c.tx.exam.findFirst({ where: { offeringId, name, cancelledAt: null, ...(ownId ? { id: { not: ownId } } : {}) } })
  return same ? 'exams.nameTaken' as const : null
}

// ---------------------------------------------------------------- Settings (9.1 to 9.4, 10.7)

const semesterOf = (exam: LockedExam): { start: Day; end: Day } => {
  const y = exam.offering.academicYear
  return exam.offering.semester === 'FIRST'
    ? { start: fromColumn(y.semester1Start), end: fromColumn(y.semester1End) }
    : { start: fromColumn(y.semester2Start), end: fromColumn(y.semester2End) }
}

export const updateExam = (ctx: ChangeContext, input: { examId: string; seen: Settings; wanted: Settings } & Confirmed) =>
  runChange<null>(ctx, async (c) => {
    const { stop, x } = await open(c, input.examId)
    if (stop) return stop
    const { exam } = x
    const changes = mergeSettings(exam, input.seen, input.wanted)
    if (!changes) return fail('academics.staleData')
    if (Object.keys(changes).length === 0) return done
    const datesChange = 'startsAt' in changes || 'endsAt' in changes
    if (datesChange && c.role !== 'ADMIN' && exam.type !== 'DEMO') return fail('auth.actionForbidden') // 9.2
    if ('name' in changes) {
      if (exam.type === 'MIDTERM' || exam.type === 'FINAL') return fail('academics.staleData') // 7.6
      changes.name = (changes.name ?? '').trim().replace(/\s+/g, ' ')
      const wrong = await nameProblem(c, exam.offeringId, changes.name, exam.id)
      if (wrong) return fail(wrong, 'name')
    }
    const next = { ...exam, ...changes }
    const wrong = checkDates(next, 'endsAt' in changes, c.now)
    if (wrong) return fail(wrong)
    if (exam.publishedAt) {
      const missing = missingFor(next, 1)
      if (missing.length > 0) return cannotPublish(missing)
    }
    if (x.started && 'startsAt' in changes && next.startsAt! > c.now) return fail('exams.startInFuture')

    const warnings: Warning[] = datesChange || 'durationMinutes' in changes
      ? [
          ...outsideDays([changes.startsAt, changes.endsAt], semesterOf(exam)).map((date): Warning => ({ code: 'W27', params: { date } })),
          ...(x.started ? [{ code: 'W29', params: {} } satisfies Warning] : []),
          ...(x.released && datesChange ? [{ code: 'W30', params: {} } satisfies Warning] : []),
        ] : []
    // The shuffling belongs to the content of the exam
    const groups = groupWarnings(null, [
      ...('shuffleQuestions' in changes || 'shuffleOptions' in changes ? contentWarnings(x).flatMap((g) => g.warnings) : []), ...warnings,
    ])
    const stopped = stopFor(c, groups, input.confirmed)
    if (stopped) return stopped
    await c.tx.exam.update({ where: { id: exam.id }, data: changes })
    await moveDeadlines(c, exam.id)
    const keys = Object.keys(changes) as (keyof Settings)[]
    const pick = (from: Settings) => Object.fromEntries(keys.map((k) => [k, from[k]]))
    await log(c, 'exam_updated', exam, { old: pick(exam), new: pick(next), confirmed: groups })
    return done
  }, null)

function cannotPublish(missing: ReturnType<typeof missingFor>): Outcome<never> {
  return { ...fail('exams.cannotPublish'), params: { list: missing.map((m) => messages.examsNew.missing[m]).join('، ') } }
}

// ---------------------------------------------------------------- Questions (Requirement 8, 10.4, 10.5)

/** Narrows the result of openExam() for destructuring */
export async function open(c: Change, examId: string, options: Parameters<typeof openExam>[2] = {}) {
  const r = await openExam(c, examId, options)
  return r.stop ? { stop: r.stop, x: null as never } : { stop: null, x: r.x }
}

/** 15.1: before the first start it is preparation, afterwards a correction */
async function logContent(c: Change, x: OpenExam, groups: ReturnType<typeof contentWarnings>, details: Record<string, unknown>) {
  if (x.started) await c.tx.exam.update({ where: { id: x.exam.id }, data: { correctedAt: c.now } })
  await log(c, x.started ? 'exam_corrected' : 'exam_questions_changed', x.exam, { ...details, confirmed: groups })
}

type NewRow = { questionId: string; points: string }
/** Adds what is not in the exam yet, with the version that the bank has now */
async function addRows(c: Change, x: OpenExam, wanted: NewRow[], groups: ReturnType<typeof contentWarnings>): Promise<Outcome<{ added: number }>> {
  const rows = await c.tx.examQuestion.findMany({ where: { examId: x.exam.id } })
  const inside = new Set(rows.filter((r) => r.state !== 'DROPPED').map((r) => r.questionId))
  const fresh = wanted.filter((w) => !inside.has(w.questionId))
  if (rows.filter((r) => r.state === 'IN').length + fresh.length > MAX_QUESTIONS) return fail('exams.tooManyQuestions')
  if (fresh.length === 0) return { success: true, data: { added: 0 } }
  const versions = new Map((await c.tx.question.findMany({
    where: { id: { in: fresh.map((f) => f.questionId) }, subjectId: x.subjectId, hiddenAt: null }, select: { id: true, version: true },
  })).map((q) => [q.id, q.version]))
  if (versions.size !== fresh.length) return fail('academics.staleData') // Hidden since then, or of another subject
  let position = Math.max(0, ...rows.map((r) => r.position))
  for (const { questionId, points } of fresh) {
    const data = { version: versions.get(questionId)!, position: ++position, points, state: 'IN' as const, addedAt: c.now, textCorrectedAt: null }
    await c.tx.examQuestion.upsert({ // A row that was dropped earlier is used again
      where: { examId_questionId: { examId: x.exam.id, questionId } }, create: { examId: x.exam.id, questionId, ...data }, update: data,
    })
  }
  await logContent(c, x, groups, { added: fresh.map((f) => f.questionId) })
  return { success: true, data: { added: fresh.length } }
}

/** 8.1, 8.2 and 8.6. The random questions were shown first, so they arrive here as IDs too */
export const addQuestions = (ctx: ChangeContext, input: { examId: string; questionIds: string[] } & Confirmed) =>
  runChange<{ added: number }>(ctx, async (c) => {
    const { stop, x } = await open(c, input.examId)
    if (stop) return stop
    const groups = contentWarnings(x)
    return stopFor(c, groups, input.confirmed)
      ?? addRows(c, x, [...new Set(input.questionIds)].map((questionId) => ({ questionId, points: '1' })), groups)
  }, null)

export const copyQuestions = (ctx: ChangeContext, input: { examId: string; fromExamId: string } & Confirmed) =>
  runChange<{ added: number }>(ctx, async (c) => {
    const { stop, x } = await open(c, input.examId)
    if (stop) return stop
    const from = await c.tx.exam.findUnique({ where: { id: input.fromExamId }, include: { offering: true } })
    if (!from || from.offering.subjectId !== x.subjectId || (c.role !== 'ADMIN' && !(await taughtOffering(c.tx, c.actorId!, from.offeringId)))) {
      return fail(c.role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden')
    }
    const groups = contentWarnings(x)
    const rows = await c.tx.examQuestion.findMany({
      where: { examId: from.id, state: 'IN', questionVersion: { question: { hiddenAt: null } } }, orderBy: [{ position: 'asc' }, { id: 'asc' }],
    })
    return stopFor(c, groups, input.confirmed) ?? addRows(c, x, rows.map((r) => ({ questionId: r.questionId, points: r.points.toString() })), groups)
  }, null)

/** 8.5: one change for the bank and the exam */
export const addNewQuestion = (ctx: ChangeContext, input: { examId: string; id: string; content: ContentInput; addAnyway: boolean } & Confirmed) =>
  runSave<{ added: number }>(ctx, async (c) => {
    const { stop, x } = await open(c, input.examId)
    if (stop) return stop
    const checked = checkContent(input.content)
    if (!checked.ok) return fail(checked.error)
    const groups = contentWarnings(x)
    const stopped = stopFor(c, groups, input.confirmed)
    if (stopped) return stopped
    if (await c.tx.examQuestion.findFirst({ where: { examId: x.exam.id, questionId: input.id } })) return { success: true, data: { added: 0 } } // Sent twice
    const s = store(checked.content, newKeys())
    const twin = await findTwin(c, x.subjectId, s, null, input.addAnyway)
    if (twin) return twin
    await insertQuestion(c, x.subjectId, input.id, s)
    return addRows(c, x, [{ questionId: input.id, points: '1' }], groups)
  })

const rowOf = (c: Change, x: OpenExam, id: string) => c.tx.examQuestion.findFirst({ where: { id, examId: x.exam.id } })

/** 8.8 and 10.5. `take: false` is "تراجع" for a removed question */
export const removeQuestion = (ctx: ChangeContext, input: { examId: string; examQuestionId: string; take: boolean } & Confirmed) =>
  runChange<null>(ctx, async (c) => {
    const { stop, x } = await open(c, input.examId)
    if (stop) return stop
    const row = await rowOf(c, x, input.examQuestionId)
    if (!row || row.state !== (input.take ? 'IN' : 'REMOVED')) return fail('academics.staleData')
    const count = await countQuestions(c, x.exam.id)
    if (input.take && x.exam.publishedAt && count === 1) return cannotPublish(['questions'])
    if (!input.take && count >= MAX_QUESTIONS) return fail('exams.tooManyQuestions')
    const groups = contentWarnings(x)
    const stopped = stopFor(c, groups, input.confirmed)
    if (stopped) return stopped
    const state = input.take ? (x.started ? 'REMOVED' as const : 'DROPPED' as const) : 'IN' as const
    await c.tx.examQuestion.update({ where: { id: row.id }, data: { state } })
    await logContent(c, x, groups, { [input.take ? 'removed' : 'returned']: [row.questionId] })
    return done
  }, null)

/** 8.8 and 8.12: changes places with the neighbour that the page showed */
export const moveQuestion = (ctx: ChangeContext, input: { examId: string; examQuestionId: string; neighbourId: string } & Confirmed) =>
  runChange<null>(ctx, async (c) => {
    const { stop, x } = await open(c, input.examId)
    if (stop) return stop
    const rows = await c.tx.examQuestion.findMany({ where: { examId: x.exam.id, state: 'IN' }, orderBy: [{ position: 'asc' }, { id: 'asc' }] })
    const a = rows.findIndex((r) => r.id === input.examQuestionId), b = rows.findIndex((r) => r.id === input.neighbourId)
    if (a < 0 || b < 0 || Math.abs(a - b) !== 1) return fail('academics.staleData')
    const groups = contentWarnings(x)
    const stopped = stopFor(c, groups, input.confirmed)
    if (stopped) return stopped
    await c.tx.examQuestion.update({ where: { id: rows[a].id }, data: { position: rows[b].position } })
    await c.tx.examQuestion.update({ where: { id: rows[b].id }, data: { position: rows[a].position } })
    await logContent(c, x, groups, { moved: [rows[a].questionId, rows[b].questionId] })
    return done
  }, null)

/** 8.7: for one question or for all. `seen`: the points that the page showed */
export const setPoints = (ctx: ChangeContext, input: { examId: string; seen: Record<string, string>; points: string } & Confirmed) =>
  runChange<null>(ctx, async (c) => {
    const { stop, x } = await open(c, input.examId)
    if (stop) return stop
    if (!validShare(input.points)) return fail('exams.pointsInvalid', 'points')
    const rows = await c.tx.examQuestion.findMany({ where: { examId: x.exam.id, state: 'IN', id: { in: Object.keys(input.seen) } } })
    if (rows.length !== Object.keys(input.seen).length) return fail('academics.staleData')
    const other = rows.filter((r) => !r.points.equals(input.points))
    if (other.length === 0) return done
    if (other.some((r) => !r.points.equals(input.seen[r.id]))) return fail('academics.staleData')
    const groups = contentWarnings(x)
    const stopped = stopFor(c, groups, input.confirmed)
    if (stopped) return stopped
    await c.tx.examQuestion.updateMany({ where: { id: { in: other.map((r) => r.id) } }, data: { points: input.points } })
    await logContent(c, x, groups, { points: other.map((r) => ({ questionId: r.questionId, old: r.points.toString(), new: input.points })) })
    return done
  }, null)

/** 8.9: the version of the bank. After the first start, only a correction changes the version */
export const refreshQuestion = (ctx: ChangeContext, input: { examId: string; examQuestionId: string; seenVersion: number }) =>
  runChange<null>(ctx, async (c) => {
    const { stop, x } = await open(c, input.examId)
    if (stop) return stop
    const row = await rowOf(c, x, input.examQuestionId)
    if (!row || row.state !== 'IN' || row.version !== input.seenVersion || x.started) return fail('academics.staleData')
    const groups = contentWarnings(x)
    const stopped = stopFor(c, groups, [])
    if (stopped) return stopped
    const { version } = await c.tx.question.findUniqueOrThrow({ where: { id: row.questionId } })
    if (version === row.version) return done
    await c.tx.examQuestion.update({ where: { id: row.id }, data: { version } })
    await logContent(c, x, groups, { updated: [{ questionId: row.questionId, old: row.version, new: version }] })
    return done
  }, null)

/** 8.10 before the first start: always also in the bank. 10.4 afterwards: `alsoInBank` decides */
export const correctQuestion = (ctx: ChangeContext, input: {
  examId: string; examQuestionId: string; seenVersion: number; content: ContentInput; alsoInBank: boolean; addAnyway: boolean
} & Confirmed) => runSave<{ version: number }>(ctx, async (c): Promise<SaveOutcome<{ version: number }>> => {
  const { stop, x } = await open(c, input.examId)
  if (stop) return stop
  const row = await rowOf(c, x, input.examQuestionId)
  if (!row || row.state !== 'IN') return fail('academics.staleData')
  const checked = checkContent(input.content)
  if (!checked.ok) return fail(checked.error)
  const old = (await loadVersion(c.tx, row.questionId, row.version))!
  const optionKeys = keepKeys(old, checked.content.options)
  const s: StoredContent = store(checked.content, optionKeys)
  if (sameContent(old, s)) return { success: true, data: { version: row.version } }
  if (row.version !== input.seenVersion) return { success: false, reason: 'changed', question: old }
  const groups = contentWarnings(x)
  const stopped = stopFor(c, groups, input.confirmed)
  if (stopped) return stopped

  const bank = (await loadVersion(c.tx, row.questionId))!
  let version: number
  if (sameContent(bank, s)) version = bank.version // The bank was corrected first
  else if (!x.started || input.alsoInBank) {
    const saved = bank.version === row.version
      ? await changeInBank(c, x.subjectId, row.questionId, bank.version, s, input.addAnyway)
      : (await findTwin(c, x.subjectId, s, row.questionId, input.addAnyway))
        ?? { success: true as const, data: { version: await setBankVersion(c, x.subjectId, row.questionId, bank.version, s) } }
    if (!saved.success) return saved
    version = saved.data.version
  } else {
    version = await nextNumber(c, row.questionId)
    await writeVersion(c, row.questionId, version, s, x.exam.id)
  }
  await c.tx.examQuestion.update({ where: { id: row.id }, data: {
    version, ...(x.started && !sameTexts(old, s) ? { textCorrectedAt: c.now } : {}),
  } })
  await logContent(c, x, groups, { [x.started ? 'corrected' : 'updated']: [{ questionId: row.questionId, old: row.version, new: version }] })
  return { success: true, data: { version } }
})

// ---------------------------------------------------------------- Publishing and cancelling (9.5 to 9.8, 10.8 to 10.10)

export const publishExam = (ctx: ChangeContext, input: { examId: string }) => runChange<null>(ctx, async (c) => {
  const { stop, x } = await open(c, input.examId)
  if (stop) return stop
  if (x.exam.publishedAt) return done
  const missing = missingFor(x.exam, await countQuestions(c, x.exam.id))
  if (missing.length > 0) return cannotPublish(missing)
  if (x.exam.endsAt! <= c.now) return fail('exams.endPassed')
  await c.tx.exam.update({ where: { id: x.exam.id }, data: { publishedAt: c.now } })
  await log(c, 'exam_published', x.exam)
  return done
}, null)

export const unpublishExam = (ctx: ChangeContext, input: { examId: string }) => runChange<null>(ctx, async (c) => {
  const { stop, x } = await open(c, input.examId)
  if (stop) return stop
  if (!x.exam.publishedAt) return done
  if (x.started) return fail('exams.cannotUnpublish')
  await c.tx.exam.update({ where: { id: x.exam.id }, data: { publishedAt: null, releasedAt: null } }) // P1 of question-bank-exams
  await log(c, 'exam_unpublished', x.exam)
  return done
}, null)

export const cancelExam = (ctx: ChangeContext, input: { examId: string } & Confirmed) => runChange<null>(ctx, async (c) => {
  const { stop, x } = await open(c, input.examId)
  if (stop) return stop
  if (c.role !== 'ADMIN' && x.exam.type !== 'DEMO') return fail('auth.actionForbidden')
  const groups = groupWarnings(null, x.started ? [{ code: 'W31', params: {} }] : [])
  const stopped = stopFor(c, groups, input.confirmed)
  if (stopped) return stopped
  await c.tx.exam.update({ where: { id: x.exam.id }, data: { cancelledAt: c.now } })
  await log(c, 'exam_cancelled', x.exam, { confirmed: groups })
  return done
}, null)

export const restoreExam = (ctx: ChangeContext, input: { examId: string }) => runChange<null>(ctx, async (c) => {
  const { stop, x } = await open(c, input.examId, { adminOnly: true, cancelled: true })
  if (stop) return stop
  if (x.exam.name) {
    const wrong = await nameProblem(c, x.exam.offeringId, x.exam.name, x.exam.id)
    if (wrong) return fail(wrong)
  }
  const publishedAt = x.started ? c.now : null // 10.10
  await c.tx.exam.update({ where: { id: x.exam.id }, data: { cancelledAt: null, publishedAt } })
  await log(c, 'exam_restored', x.exam, { published: x.started })
  return done
}, null)
