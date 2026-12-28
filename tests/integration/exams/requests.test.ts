import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { requestMakeupAction } from '@/app/actions/makeup-request'
import { rejectRequestAction } from '@/app/actions/makeups'
import { db } from '@/lib/db'
import { examReleases } from '@/lib/db/queries/exam-release'
import { ownRequest } from '@/lib/db/queries/makeups'
import { giveMakeups, rejectRequest, requestDeadline, withdrawMakeup } from '@/lib/exams'
import { mayAsk } from '@/lib/exams/request-limit'
import { requestMakeup } from '@/lib/exams/request-makeup'
import { entriesOf, failsWithItsAuditEntry, member, saved, unchanged, user } from '../academics/world'
import { waitingForLocks } from '../setup/locks'
import { logIn } from '../setup/log-in'
import { comeFrom, newPerson } from '../setup/people'
import { itIsAnExamAction } from './action-checks'
import { as, newExam, newMakeup, newRequest, newStudent, publish, published, result, school, starts, T, type School } from './world'

const NOW = T('11-10T13:00')
const DEADLINE = T('11-11T12:00')
const DATES = { startsAt: T('11-15T09:00'), endsAt: T('11-15T12:00') }
const before = (moment: Date) => new Date(moment.getTime() - 1)
const send = (studentId: string, examId: string, reason = 'كنت مريضًا', now = NOW) =>
  requestMakeup(as(studentId, 'STUDENT', now), { examId, reason })
const ready = async (students = 1) => {
  const s = await school(students)
  await published(s, 1)
  return s
}
const admin = (s: School, now = NOW) => as(s.admin, 'ADMIN', now)
const requestsOf = (examId: string) => db.makeupRequest.findMany({ where: { examId } })

describe('requestMakeup (11.6, 11.7)', () => {
  it('saves the reason, but not in the audit log', async () => {
    const s = await ready()
    const { data, entries } = await entriesOf(() => send(s.students[0], s.midterm, ' كنت مريضًا\r\nجدًا '))
    expect(data).toEqual({ success: true, data: null })
    const [row] = await requestsOf(s.midterm)
    expect(row).toMatchObject({ studentId: s.students[0], reason: 'كنت مريضًا\nجدًا', decision: null, createdAt: NOW })
    const details = { examId: s.midterm, offeringId: s.offeringId, requestId: row.id, studentId: s.students[0] }
    expect(entries).toEqual([{ userId: s.students[0], action: 'makeup_requested', details }])
    const other = await ready()
    await failsWithItsAuditEntry(as(other.students[0], 'STUDENT', NOW), (ctx) => requestMakeup(ctx, { examId: other.midterm, reason: 'مرض' }))
  })

  it('until 24 hours after the end, or until the end of a demo exam, to the millisecond', async () => {
    const s = await ready(2)
    const demo = await newExam(s.offeringId)
    await publish(demo)
    for (const [examId, deadline] of [[s.midterm, DEADLINE], [demo, T('11-10T12:00')]] as const) {
      expect(result(await unchanged(() => send(s.students[0], examId, 'مرض', deadline)))).toBe('makeups.tooLate')
      // The same moment as the release: no gap, and no request after the students see the answers
      const release = async (now: Date) => (await examReleases(db, [examId], now)).get(examId)!.released
      expect([await release(before(deadline)), await release(deadline)]).toEqual([false, true])
      expect(requestDeadline(await db.exam.findUniqueOrThrow({ where: { id: examId } }))).toEqual(deadline)
      expect(result(await send(s.students[0], examId, 'مرض', before(deadline)))).toBe('saved')
      expect(await release(deadline)).toBe(false)
    }
    // Also before the exam starts
    expect(result(await send(s.students[1], s.midterm, 'سفر', T('11-02T08:00')))).toBe('saved')
  })

  it('needs a reason of 1 to 500 characters', async () => {
    const s = await ready()
    for (const [reason, error] of [
      ['', 'academics.reasonRequired'], [' \n\u200f ', 'academics.reasonRequired'], ['ا'.repeat(501), 'questionBank.tooLong'],
      ['a\0', 'academics.staleData'], ['a\ud800', 'academics.staleData'],
    ]) expect(await unchanged(() => send(s.students[0], s.midterm, reason))).toEqual({ success: false, error, field: 'reason' })
    expect(result(await send(s.students[0], s.midterm, '😀'.repeat(500)))).toBe('saved')
  })

  it('only once, also with requests at the same time, and after a rejection', async () => {
    const s = await ready()
    const all = await Promise.all(Array.from({ length: 5 }, () => send(s.students[0], s.midterm)))
    expect(all.map(result).sort()).toEqual([...Array(4).fill('makeups.alreadySent'), 'saved'])
    const [{ id }] = await requestsOf(s.midterm)
    await saved(rejectRequest(admin(s), { requestId: id, note: '' }))
    expect(result(await unchanged(() => send(s.students[0], s.midterm)))).toBe('makeups.alreadySent')
  })

  it('gives the same answer for every exam that is not an own one', async () => {
    const [s, other] = [await ready(), await ready()]
    const cancelled = await newExam(s.offeringId, { cancelledAt: NOW })
    await publish(cancelled)
    const forbidden = { success: false, error: 'auth.actionForbidden', field: undefined }
    // Also with a wrong reason: the answer must not depend on it
    for (const reason of ['مرض', '']) {
      for (const examId of [other.midterm, s.final, cancelled, randomUUID()]) {
        expect(await unchanged(() => send(s.students[0], examId, reason))).toEqual(forbidden)
      }
      // The enrollment ended early
      const left = await newStudent(s, '2026-11-05')
      expect(await unchanged(() => send(left, s.midterm, reason))).toEqual(forbidden)
      // The attempt stays an own one, but this student can hold back no results any more
      await starts(s.midterm, left)
      expect(await unchanged(() => send(left, s.midterm, reason))).toEqual(forbidden)
      for (const [id, role] of [[s.admin, 'ADMIN'], [s.teacher, 'TEACHER']] as const) {
        expect(await unchanged(() => requestMakeup(as(id, role, NOW), { examId: s.midterm, reason }))).toEqual(forbidden)
      }
    }
  })

  it('not for an exam that is cancelled while the request waits', async () => {
    const s = await ready()
    let answer: ReturnType<typeof send> | undefined
    await db.$transaction(async (tx) => {
      await tx.exam.update({ where: { id: s.midterm }, data: { cancelledAt: NOW } })
      answer = send(s.students[0], s.midterm)
      await waitingForLocks(1)
    })
    expect(result(await answer!)).toBe('auth.actionForbidden')
    expect(await requestsOf(s.midterm)).toEqual([])
  })

  it('not from a student who came after the day of the exam: it would hold back the results of all others', async () => {
    const s = await ready()
    const late = await user('STUDENT')
    await member(late, { id: s.classId, name: '', o: {}, all: [] }, [s.offeringId], '2026-11-11')
    expect(result(await unchanged(() => send(late, s.midterm, 'مرض', T('11-11T08:00'))))).toBe('auth.actionForbidden')
    // With a makeup exam it is an own exam
    await newMakeup(s, late, T('11-15T09:00'), T('11-15T12:00'))
    expect(result(await send(late, s.midterm, 'مرض', T('11-11T08:00')))).toBe('saved')
  })

  it('also after the year has a result', async () => {
    const s = await ready()
    const { id: resultActionId } = await db.studentAction.create({ data: { studentId: s.students[0], recordedById: s.admin, createdAt: NOW } })
    await db.classMembership.updateMany({ where: { studentId: s.students[0] }, data: { result: 'PASSED', resultAt: NOW, resultActionId } })
    expect(result(await send(s.students[0], s.midterm))).toBe('saved')
  })
})

describe('rejectRequest (11.10)', () => {
  const reject = (s: School, requestId: string, note = '', role: 'ADMIN' | 'TEACHER' = 'ADMIN') =>
    rejectRequest(as(role === 'ADMIN' ? s.admin : s.teacher, role, NOW), { requestId, note })

  it('saves an optional note, but not in the audit log', async () => {
    const s = await ready(2)
    const [a, b] = [await newRequest(s, s.students[0]), await newRequest(s, s.students[1])]
    const { data, entries } = await entriesOf(async () => [await reject(s, a, ' راجع الإدارة '), await reject(s, a, 'راجع الإدارة'), await reject(s, b, '  ')])
    expect(data.map(result)).toEqual(['saved', 'saved', 'saved'])
    const notes = Object.fromEntries((await requestsOf(s.midterm)).map((r) => [r.id, [r.decision, r.note, r.decidedAt, r.decidedById]]))
    expect(notes).toEqual({ [a]: ['REJECTED', 'راجع الإدارة', NOW, s.admin], [b]: ['REJECTED', null, NOW, s.admin] })
    expect(entries).toHaveLength(2)
    const details = { examId: s.midterm, offeringId: s.offeringId, requestId: a, studentId: s.students[0] }
    expect(entries).toContainEqual({ userId: s.admin, action: 'makeup_rejected', details })
    // A decision that somebody else took meanwhile stays
    expect(result(await unchanged(() => reject(s, a, 'ملاحظة أخرى')))).toBe('academics.staleData')
  })

  it('refuses a long note, a request that was accepted, a cancelled exam and a teacher', async () => {
    const s = await ready()
    const id = await newRequest(s, s.students[0])
    expect(await unchanged(() => reject(s, id, 'ا'.repeat(501)))).toEqual({ success: false, error: 'questionBank.tooLong', field: 'note' })
    expect(result(await unchanged(() => reject(s, id, '', 'TEACHER')))).toBe('auth.actionForbidden')
    expect(result(await unchanged(() => reject(s, randomUUID())))).toBe('academics.staleData')
    await failsWithItsAuditEntry(admin(s), (ctx) => rejectRequest(ctx, { requestId: id, note: '' }))
    await db.exam.update({ where: { id: s.midterm }, data: { cancelledAt: NOW } })
    expect(result(await unchanged(() => reject(s, id)))).toBe('academics.staleData')
    await db.exam.update({ where: { id: s.midterm }, data: { cancelledAt: null } })
    await saved(giveMakeups(admin(s), { examId: s.midterm, studentIds: s.students, ...DATES, confirmed: [] }))
    expect(result(await unchanged(() => reject(s, id)))).toBe('academics.staleData')
  })

  it('accepting and rejecting at the same time: one decision, and a makeup exam always counts', async () => {
    for (let i = 0; i < 10; i++) {
      const s = await ready()
      const id = await newRequest(s, s.students[0])
      const [given] = await Promise.all([
        giveMakeups(admin(s), { examId: s.midterm, studentIds: s.students, ...DATES, confirmed: [] }), reject(s, id),
      ])
      expect(result(given)).toBe('saved')
      expect((await requestsOf(s.midterm))[0].decision).toBe('ACCEPTED')
    }
  })
})

describe('ownRequest (11.8)', () => {
  it('shows each state only to the student who asked', async () => {
    const s = await ready(2)
    const [a, b] = s.students
    const own = () => ownRequest(db, a, s.midterm)
    expect(await own()).toBeNull()
    await saved(send(a, s.midterm))
    expect(await own()).toEqual({ state: 'WAITING' })
    const [{ id }] = await requestsOf(s.midterm)
    await saved(rejectRequest(admin(s), { requestId: id, note: 'راجع الإدارة' }))
    expect(await own()).toEqual({ state: 'REJECTED', note: 'راجع الإدارة' })
    await saved(giveMakeups(admin(s), { examId: s.midterm, studentIds: [a], ...DATES, confirmed: [] }))
    expect(await own()).toEqual({ state: 'ACCEPTED', ...DATES })
    const makeup = await db.examMakeup.findFirstOrThrow({ where: { examId: s.midterm } })
    await saved(withdrawMakeup(admin(s), { makeupId: makeup.id, confirmed: [] }))
    expect(await own()).toEqual({ state: 'WITHDRAWN', ...DATES })

    for (const [student, exam] of [[b, s.midterm], [a, s.final], [a, randomUUID()]]) expect(await ownRequest(db, student, exam)).toBeNull()
    for (const hidden of [{ cancelledAt: NOW }, { cancelledAt: null, publishedAt: null }]) {
      await db.exam.update({ where: { id: s.midterm }, data: hidden })
      expect(await own()).toBeNull()
    }
  })
})

describe('requestMakeupAction', () => {
  /** The action uses the real clock */
  const running = async () => {
    const s = await ready()
    await db.exam.update({ where: { id: s.midterm }, data: { endsAt: new Date(Date.now() + 3_600_000) } })
    return s
  }

  it('only for the student of the session', async () => {
    clearCookies()
    comeFrom(newPerson().ipAddress)
    const s = await running()
    const input = { examId: s.midterm, reason: 'مرض' }
    expect(await unchanged(() => redirectOf(() => requestMakeupAction(input)))).toBe('/login')
    for (const id of [s.admin, s.teacher, await user('STUDENT')]) {
      await logIn(id)
      expect(result(await unchanged(() => requestMakeupAction(input)))).toBe('auth.actionForbidden')
    }
    await logIn(s.students[0])
    for (const wrong of [{ studentId: s.students[0] }, { examId: 'x' }, { reason: 1 }, { reason: 'ا'.repeat(10_001) }, { decision: 'ACCEPTED' }]) {
      expect(result(await unchanged(() => requestMakeupAction({ ...input, ...wrong })))).toBe('academics.staleData')
    }
    for (const raw of [undefined, null, []]) expect(result(await unchanged(() => requestMakeupAction(raw)))).toBe('academics.staleData')
    expect(result(await requestMakeupAction(input))).toBe('saved')
    expect((await requestsOf(s.midterm))[0].studentId).toBe(s.students[0])
  })

  it('counts in the limit of the exam requests: a flood of them kept admin from deactivating the student', async () => {
    const s = await running()
    await logIn(s.students[0])
    const input = { examId: s.midterm, reason: 'مرض' }
    for (let i = 0; i < 120; i++) mayAsk(s.students[0], Date.now())
    expect(result(await unchanged(() => requestMakeupAction(input)))).toBe('auth.busy')
    await logIn(await newStudent(s))
    expect(result(await requestMakeupAction(input))).toBe('saved')
  })
})

describe('rejectRequestAction', () => {
  itIsAnExamAction(rejectRequestAction, async (s) => {
    await published(s, 1)
    return { requestId: await newRequest(s, s.students[0]), note: '' }
  }, { target: 'requestId', teacher: false, wrong: [{ note: null }, { decision: 'ACCEPTED' }] })
})
