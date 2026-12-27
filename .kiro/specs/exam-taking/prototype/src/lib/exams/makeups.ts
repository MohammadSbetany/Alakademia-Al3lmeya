import { offeringAccess } from '@/lib/academics/access'
import { fromColumn, type Day } from '@/lib/academics/calendar'
import { fail, runChange, type Change, type ChangeContext } from '@/lib/academics/change'
import { groupWarnings, type Warning, type WarningGroup } from '@/lib/academics/warnings'
import type { MessageKey } from '@/lib/i18n'
import { isBlank, lengthOf } from '@/lib/question-bank/text'
import { lockExam, stopFor, type LockedExam } from './access'
import { endWithdrawn, moveDeadlines } from './deadlines'
import { log, open } from './operations'
import { checkDates, reachesNextSemester } from './rules'

type Confirmed = { confirmed: string[] }
type Period = { startsAt: Date; endsAt: Date }
type Refused = { studentId: string; name: string; error: MessageKey }

/** 11.4. Null: the next academic year is not in the site yet */
async function nextSemesterStart(c: Change, exam: LockedExam): Promise<Day | null> {
  const { semester, academicYear } = exam.offering
  if (semester === 'FIRST') return fromColumn(academicYear.semester2Start)
  const next = await c.tx.academicYear.findFirst({ where: { startDate: { gt: academicYear.startDate } }, orderBy: { startDate: 'asc' } })
  return next && fromColumn(next.semester1Start)
}

async function dateWarnings(c: Change, exam: LockedExam, released: boolean, endsAt: Date): Promise<Warning[]> {
  const next = await nextSemesterStart(c, exam)
  return [
    ...(released ? [{ code: 'W30', params: {} } satisfies Warning] : []),
    ...(reachesNextSemester(endsAt, next) ? [{ code: 'W32', params: { date: next! } } satisfies Warning] : []),
  ]
}

/** 11.2 to 11.5. Also accepts the request of a student who has one (11.10) */
export const giveMakeups = (ctx: ChangeContext, input: { examId: string; studentIds: string[] } & Period & Confirmed) =>
  runChange<{ given: string[]; refused: Refused[] }>(ctx, async (c) => {
    const { stop, x } = await open(c, input.examId, { adminOnly: true })
    if (stop) return stop
    const { exam } = x
    if (!exam.publishedAt) return fail('academics.staleData')
    const wrong = checkDates({ ...input, durationMinutes: exam.durationMinutes }, true, c.now)
    if (wrong) return fail(wrong)

    const students = await c.tx.user.findMany({
      where: { id: { in: input.studentIds }, role: 'STUDENT' }, select: { id: true, fullName: true, deactivatedAt: true }, orderBy: { id: 'asc' },
    })
    if (students.length !== new Set(input.studentIds).size) return fail('academics.staleData')
    const running = new Set((await c.tx.examMakeup.findMany({
      where: { examId: exam.id, withdrawnAt: null, endsAt: { gt: c.now } }, select: { studentId: true },
    })).map((m) => m.studentId))
    const attempted = new Set(x.attempts.map((a) => a.studentId))

    const refused: Refused[] = []
    const given: string[] = []
    const groups: WarningGroup[] = groupWarnings(null, await dateWarnings(c, exam, x.released, input.endsAt))
    for (const s of students) {
      const { status } = await offeringAccess(c.tx, s.id, exam.offeringId)
      const error = status === 'NONE' ? 'makeups.notEnrolled' as const : running.has(s.id) ? 'makeups.stillOpen' as const : null
      if (error) { refused.push({ studentId: s.id, name: s.fullName, error }); continue }
      given.push(s.id)
      groups.push(...groupWarnings({ id: s.id, name: s.fullName }, [
        ...(attempted.has(s.id) ? [{ code: 'W33', params: {} } satisfies Warning] : []),
        ...(status === 'LEFT' ? [{ code: 'W34', params: {} } satisfies Warning] : []),
        ...(s.deactivatedAt ? [{ code: 'W9', params: {} } satisfies Warning] : []),
      ]))
    }
    if (given.length === 0) return { ...fail(refused[0].error), refused: refused.map((r) => ({ id: r.studentId, error: r.error })) }
    const stopped = stopFor(c, groups, input.confirmed)
    if (stopped) return stopped

    for (const studentId of given) {
      const makeup = await c.tx.examMakeup.create({ data: {
        examId: exam.id, studentId, startsAt: input.startsAt, endsAt: input.endsAt, createdById: c.actorId!, createdAt: c.now,
      } })
      const { count } = await c.tx.makeupRequest.updateMany({
        where: { examId: exam.id, studentId, OR: [{ decision: null }, { decision: 'REJECTED' }] },
        data: { decision: 'ACCEPTED', note: null, decidedAt: c.now, decidedById: c.actorId!, makeupId: makeup.id },
      })
      await log(c, 'makeup_granted', exam, {
        makeupId: makeup.id, studentId, startsAt: input.startsAt, endsAt: input.endsAt, request: count > 0,
        confirmed: groups.filter((g) => g.student === null || g.student.id === studentId),
      })
    }
    return { success: true, data: { given, refused } }
  }, null)

async function openMakeup(c: Change, makeupId: string) {
  const found = c.role === 'ADMIN' ? await c.tx.examMakeup.findUnique({ where: { id: makeupId }, select: { examId: true } }) : null
  if (!found) return { stop: fail(c.role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden'), x: null as never, makeup: null as never }
  const { stop, x } = await open(c, found.examId, { adminOnly: true })
  if (stop) return { stop, x: null as never, makeup: null as never }
  return { stop: null, x, makeup: await c.tx.examMakeup.findUniqueOrThrow({ where: { id: makeupId } }) }
}

/** 11.12 */
export const changeMakeup = (ctx: ChangeContext, input: { makeupId: string; seen: Period } & Period & Confirmed) =>
  runChange<null>(ctx, async (c) => {
    const { stop, x, makeup } = await openMakeup(c, input.makeupId)
    if (stop) return stop
    const same = (a: Period, b: Period) => a.startsAt.getTime() === b.startsAt.getTime() && a.endsAt.getTime() === b.endsAt.getTime()
    if (makeup.withdrawnAt) return fail('academics.staleData')
    if (same(makeup, input)) return { success: true, data: null }
    if (!same(makeup, input.seen)) return fail('academics.staleData')
    const wrong = checkDates({ ...input, durationMinutes: x.exam.durationMinutes }, makeup.endsAt.getTime() !== input.endsAt.getTime(), c.now)
    if (wrong) return fail(wrong)
    const other = await c.tx.examMakeup.findFirst({
      where: { examId: x.exam.id, studentId: makeup.studentId, withdrawnAt: null, endsAt: { gt: c.now }, id: { not: makeup.id } },
    })
    if (other) return fail('makeups.stillOpen')
    const groups = groupWarnings(null, [
      ...(x.attempts.some((a) => a.makeupId === makeup.id) ? [{ code: 'W29', params: {} } satisfies Warning] : []),
      ...await dateWarnings(c, x.exam, x.released, input.endsAt),
    ])
    const stopped = stopFor(c, groups, input.confirmed)
    if (stopped) return stopped
    await c.tx.examMakeup.update({ where: { id: makeup.id }, data: { startsAt: input.startsAt, endsAt: input.endsAt } })
    await moveDeadlines(c, x.exam.id)
    await log(c, 'makeup_updated', x.exam, {
      makeupId: makeup.id, studentId: makeup.studentId, confirmed: groups,
      old: { startsAt: makeup.startsAt, endsAt: makeup.endsAt }, new: { startsAt: input.startsAt, endsAt: input.endsAt },
    })
    return { success: true, data: null }
  }, null)

export const withdrawMakeup = (ctx: ChangeContext, input: { makeupId: string } & Confirmed) => runChange<null>(ctx, async (c) => {
  const { stop, x, makeup } = await openMakeup(c, input.makeupId)
  if (stop) return stop
  if (makeup.withdrawnAt) return { success: true, data: null }
  const groups = groupWarnings(null, x.attempts.some((a) => a.makeupId === makeup.id) ? [{ code: 'W36', params: {} }] : [])
  const stopped = stopFor(c, groups, input.confirmed)
  if (stopped) return stopped
  await c.tx.examMakeup.update({ where: { id: makeup.id }, data: { withdrawnAt: c.now } })
  await endWithdrawn(c, makeup.id)
  await log(c, 'makeup_withdrawn', x.exam, { makeupId: makeup.id, studentId: makeup.studentId, confirmed: groups })
  return { success: true, data: null }
}, null)

/** The last moment for a request, not included (11.6). From this moment the exam can be released (12.1) */
export const requestDeadline = (exam: { type: string; endsAt: Date | null }): Date =>
  new Date(exam.endsAt!.getTime() + (exam.type === 'DEMO' ? 0 : 24 * 3_600_000))

/** 11.6 and 11.7. Every exam that is not the student's own gets the same answer */
export const requestMakeup = (ctx: ChangeContext, input: { examId: string; reason: string }) => runChange<null>(ctx, async (c) => {
  if (c.role !== 'STUDENT') return fail('auth.actionForbidden')
  const found = await c.tx.exam.findFirst({ where: { id: input.examId, publishedAt: { not: null }, cancelledAt: null }, select: { offeringId: true } })
  if (!found || !['CURRENT', 'FINISHED'].includes((await offeringAccess(c.tx, c.actorId!, found.offeringId)).status)) return fail('auth.actionForbidden')
  const reason = input.reason.trim()
  if (isBlank(reason)) return fail('academics.reasonRequired', 'reason')
  if (lengthOf(reason) > 500) return fail('questionBank.tooLong', 'reason')
  const exam = await lockExam(c, input.examId)
  if (!exam.publishedAt || exam.cancelledAt) return fail('auth.actionForbidden')
  if (await c.tx.makeupRequest.findUnique({ where: { examId_studentId: { examId: exam.id, studentId: c.actorId! } } })) return fail('makeups.alreadySent')
  if (c.now >= requestDeadline(exam)) return fail('makeups.tooLate')
  const request = await c.tx.makeupRequest.create({ data: { examId: exam.id, studentId: c.actorId!, reason, createdAt: c.now } })
  await log(c, 'makeup_requested', exam, { requestId: request.id, studentId: c.actorId! })
  return { success: true, data: null }
}, null)

export const rejectRequest = (ctx: ChangeContext, input: { requestId: string; note: string }) => runChange<null>(ctx, async (c) => {
  const found = c.role === 'ADMIN' ? await c.tx.makeupRequest.findUnique({ where: { id: input.requestId } }) : null
  if (!found) return fail(c.role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden')
  const note = input.note.trim()
  if (lengthOf(note) > 500) return fail('questionBank.tooLong', 'note')
  const { stop, x } = await open(c, found.examId, { adminOnly: true })
  if (stop) return stop
  const { count } = await c.tx.makeupRequest.updateMany({
    where: { id: found.id, decision: null },
    data: { decision: 'REJECTED', note: note || null, decidedAt: c.now, decidedById: c.actorId! },
  })
  if (count === 0) return fail('academics.staleData')
  await log(c, 'makeup_rejected', x.exam, { requestId: found.id, studentId: found.studentId })
  return { success: true, data: null }
}, null)
