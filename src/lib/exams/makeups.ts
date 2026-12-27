import { offeringAccess } from '@/lib/academics/access'
import {
  DONE, fail, runChange, type Change, type Confirmed, type Op, type Outcome, type RefusedStudent,
} from '@/lib/academics/change'
import { groupWarnings, type Warning, type WarningGroup } from '@/lib/academics/warnings'
import { endWithdrawn, moveDeadlines } from '@/lib/db/queries/exam-attempts'
import { nextSemesterStart } from '@/lib/db/queries/exam-changes'
import {
  acceptRequest, findMakeup, findRequest, findStudents, insertMakeup, saveMakeup, saveRejection, withOpenMakeup,
} from '@/lib/db/queries/makeups'
import { logExam, openExam, type OpenExam } from './access'
import { withExamEffects } from './effects'
import { checkNote } from './note'
import { checkDates, reachesNextSemester } from './rules'

// Makeup exams. Only admin may call these. The request of a student is in request-makeup.ts
// After the release a makeup exam hides the result of its student (12.3), so each of these changes a grade that the student sees

type Period = { startsAt: Date; endsAt: Date }
const same = (a: Period, b: Period) => a.startsAt.getTime() === b.startsAt.getTime() && a.endsAt.getTime() === b.endsAt.getTime()
const shown = ({ startsAt, endsAt }: Period) => ({ startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() })

/** W30 and W32, for new dates */
async function dateWarnings(c: Change, { exam, released }: OpenExam, endsAt: Date): Promise<Warning[]> {
  const next = await nextSemesterStart(c.tx, exam)
  const warnings: Warning[] = []
  if (released) warnings.push({ code: 'W30', params: {} })
  if (next !== null && reachesNextSemester(endsAt, next)) warnings.push({ code: 'W32', params: { date: next } })
  return warnings
}

type Given = { given: string[]; refused: RefusedStudent[] }

/** 11.2 to 11.5, and 11.10 for a student with a request */
export const giveMakeups: Op<{ examId: string; studentIds: string[] } & Period & Confirmed, Given> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, input.examId, { adminOnly: true })
    if (opened.stop) return opened.stop
    const { exam, attempts } = opened.x
    if (!exam.publishedAt) return fail('academics.staleData')
    const wrong = checkDates({ ...input, durationMinutes: exam.durationMinutes }, true, c.now)
    if (wrong) return fail(wrong, 'end')
    const students = await findStudents(c.tx, input.studentIds)
    if (students.length === 0 || students.length !== new Set(input.studentIds).size) return fail('academics.staleData')

    const waiting = await withOpenMakeup(c.tx, exam.id, c.now)
    const started = new Set(attempts.map((attempt) => attempt.studentId))
    const refused: RefusedStudent[] = []
    const given: string[] = []
    const groups = groupWarnings(null, await dateWarnings(c, opened.x, input.endsAt))
    for (const { id, fullName: name, deactivatedAt } of students) {
      const { status } = await offeringAccess(c.tx, id, exam.offeringId)
      const error = status === 'NONE' ? 'makeups.notEnrolled' : waiting.has(id) ? 'makeups.stillOpen' : null
      if (error) {
        refused.push({ studentId: id, name, error })
        continue
      }
      given.push(id)
      const warnings: Warning[] = []
      if (started.has(id)) warnings.push({ code: 'W33', params: {} })
      if (status === 'LEFT') warnings.push({ code: 'W34', params: {} })
      if (deactivatedAt) warnings.push({ code: 'W9', params: {} })
      groups.push(...groupWarnings({ id, name }, warnings))
    }
    if (given.length === 0) {
      return { ...fail(refused[0].error), refused: refused.map(({ studentId, error }) => ({ id: studentId, error })) }
    }
    const by = c.actorId! // openExam() let only an admin through
    const { startsAt, endsAt } = input
    const made: { makeupId: string; studentId: string; request: boolean }[] = []
    const options = { groups, confirmed: input.confirmed, released: opened.x.released, keepsFinal: true }
    return withExamEffects<Given>(c, exam, options, async () => {
      for (const studentId of given) {
        const makeupId = await insertMakeup(c.tx, { examId: exam.id, studentId, startsAt, endsAt, createdById: by, createdAt: c.now })
        const request = await acceptRequest(c.tx, { examId: exam.id, studentId, makeupId, by, now: c.now })
        made.push({ makeupId, studentId, request })
      }
      return { success: true, data: { given, refused } }
    }, async (all) => {
      const general = all.filter(({ student }) => student === null)
      for (const { makeupId, studentId, request } of made) {
        const own = groups.filter(({ student }) => student?.id === studentId)
        await logExam(c, 'makeup_granted', exam, { makeupId, studentId, ...shown(input), request }, [...general, ...own])
      }
    })
  }, null)

type OpenMakeup = OpenExam & { makeup: NonNullable<Awaited<ReturnType<typeof findMakeup>>>; started: boolean }

/** openExam() for the exam of a makeup exam. `started`: the student started this makeup exam */
async function openMakeup(c: Change, id: string): Promise<{ stop: Outcome<never> } | { stop: null; x: OpenMakeup }> {
  if (c.role !== 'ADMIN') return { stop: fail('auth.actionForbidden') }
  const found = await findMakeup(c.tx, id)
  if (!found) return { stop: fail('academics.staleData') }
  const opened = await openExam(c, found.examId, { adminOnly: true })
  if (opened.stop) return opened
  const makeup = (await findMakeup(c.tx, id))! // As it is after the wait
  return { stop: null, x: { ...opened.x, makeup, started: opened.x.attempts.some((attempt) => attempt.makeupId === id) } }
}

/** 11.12. `seen`: the dates that the page showed */
export const changeMakeup: Op<{ makeupId: string; seen: Period } & Period & Confirmed> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const opened = await openMakeup(c, input.makeupId)
    if (opened.stop) return opened.stop
    const { exam, makeup, started } = opened.x
    if (makeup.withdrawnAt) return fail('academics.staleData')
    if (same(makeup, input)) return DONE
    if (!same(makeup, input.seen)) return fail('academics.staleData')
    const endChanged = makeup.endsAt.getTime() !== input.endsAt.getTime()
    const wrong = checkDates({ ...input, durationMinutes: exam.durationMinutes }, endChanged, c.now)
    if (wrong) return fail(wrong, 'end')
    // An old one must not open again beside a newer one (11.5)
    if ((await withOpenMakeup(c.tx, exam.id, c.now, makeup.id)).has(makeup.studentId)) return fail('makeups.stillOpen')
    const warnings = await dateWarnings(c, opened.x, input.endsAt)
    const groups = groupWarnings(null, started ? [{ code: 'W29', params: {} }, ...warnings] : warnings)
    const options = { groups, confirmed: input.confirmed, released: opened.x.released, keepsFinal: true }
    return withExamEffects<null>(c, exam, options, async () => {
      await saveMakeup(c.tx, makeup.id, { startsAt: input.startsAt, endsAt: input.endsAt })
      await moveDeadlines(c.tx, exam.id, c.now)
      return DONE
    }, (all) => {
      const details = { makeupId: makeup.id, studentId: makeup.studentId, old: shown(makeup), new: shown(input) }
      return logExam(c, 'makeup_updated', exam, details, all)
    })
  }, null)

/** 11.12 */
export const withdrawMakeup: Op<{ makeupId: string } & Confirmed> = (ctx, { makeupId, confirmed }) =>
  runChange(ctx, async (c) => {
    const opened = await openMakeup(c, makeupId)
    if (opened.stop) return opened.stop
    const { exam, makeup, started } = opened.x
    if (makeup.withdrawnAt) return DONE
    const groups = groupWarnings(null, started ? [{ code: 'W36', params: {} }] : [])
    // A final grade with this attempt keeps it, and the result that counts now waits for admin. Without one the release ends (7.3)
    return withExamEffects<null>(c, exam, { groups, confirmed, released: opened.x.released }, async () => {
      await saveMakeup(c.tx, makeup.id, { withdrawnAt: c.now })
      await endWithdrawn(c.tx, makeup.id, c.now)
      return DONE
    }, (all) => logExam(c, 'makeup_withdrawn', exam, { makeupId, studentId: makeup.studentId }, all))
  }, null)

/** 11.10. The note is for the student, and optional */
export const rejectRequest: Op<{ requestId: string; note: string }> = (ctx, { requestId, note: input }) =>
  runChange(ctx, async (c) => {
    if (c.role !== 'ADMIN') return fail('auth.actionForbidden')
    const found = await findRequest(c.tx, requestId)
    if (!found) return fail('academics.staleData')
    const note = checkNote(input)
    if (!note.ok) return fail(note.error, 'note')
    const opened = await openExam(c, found.examId, { adminOnly: true })
    if (opened.stop) return opened.stop
    const now = (await findRequest(c.tx, requestId))! // As it is after the wait
    if (now.decision === 'REJECTED' && now.note === note.text) return DONE // Sent twice
    if (now.decision !== null) return fail('academics.staleData')
    await saveRejection(c.tx, requestId, { note: note.text, decidedAt: c.now, decidedById: c.actorId! })
    await logExam(c, 'makeup_rejected', opened.x.exam, { requestId, studentId: found.studentId })
    return DONE
  }, null)
