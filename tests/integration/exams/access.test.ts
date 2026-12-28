import { clearCookies } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { refresh } from 'next/cache'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { Role } from '@/generated/prisma/client'
import {
  authorizeChange, fail, offeringAccess, runAction, taughtOffering, type ChangeContext, type Outcome,
} from '@/lib/academics'
import { runChange, stopFor, type Change } from '@/lib/academics/change'
import { groupWarnings } from '@/lib/academics/warnings'
import { db } from '@/lib/db'
import { contentWarnings, lockExam, openExam, shareExam, type OpenExam } from '@/lib/exams/access'
import { lockBank, mayUseBank } from '@/lib/question-bank/locks'
import type { SaveOutcome } from '@/lib/question-bank/outcome'
import { klass, member, user, year } from '../academics/world'
import { duringTheWait } from '../setup/locks'
import { logInAs } from '../setup/log-in'
import { as, content, newExam, newMakeup, newRequest, publish, school, starts, T, type School } from './world'

const date = (day: string) => new Date(`${day}T00:00:00Z`)
const NOW = T('11-20T09:00')

/** Runs inside a change without the lock of the structure, as every operation on exams */
async function inside<R>(ctx: ChangeContext, work: (c: Change) => Promise<R>): Promise<R> {
  const outcome = await runChange(ctx, async (c) => ({ success: true, data: await work(c) }), null)
  if (!outcome.success) throw new Error(JSON.stringify(outcome))
  return outcome.data
}

const open = (ctx: ChangeContext, examId: string, options?: Parameters<typeof openExam>[2]) =>
  inside(ctx, (c) => openExam(c, examId, options))
/** The error of openExam(), or null */
async function stopped(...args: Parameters<typeof open>): Promise<Outcome<never> | null> {
  return (await open(...args)).stop
}
const FORBIDDEN = fail('auth.actionForbidden')
const STALE = fail('academics.staleData')

/** Another teacher, with an assignment in this offering */
async function teacherOf(offeringId: string, endedOn?: string): Promise<string> {
  const teacherId = await user('TEACHER')
  const startedById = await user('ADMIN')
  const end = endedOn ? { endedOn: date(endedOn), endedById: startedById } : {}
  await db.teacherAssignment.create({ data: { offeringId, teacherId, startedOn: date('2026-09-01'), startedById, ...end } })
  return teacherId
}

describe('offeringAccess (AS 21.7)', () => {
  it('gives the status of the enrollment', async () => {
    const yearId = await year(2040)
    const a = await klass(yearId, 1, ['فقه@1', 'تفسير@1'])
    const [offering, other] = a.all
    const [current, finished, left, never] = [await user('STUDENT'), await user('STUDENT'), await user('STUDENT'), await user('STUDENT')]
    await member(current, a, [offering], '2040-09-01')
    const { id } = await member(finished, a, [offering], '2040-09-01')
    const recordedById = await user('ADMIN')
    const { id: resultActionId } = await db.studentAction.create({ data: { studentId: finished, recordedById, createdAt: NOW } })
    await db.classMembership.update({ where: { id }, data: { result: 'PASSED', resultAt: NOW, resultActionId } })
    await member(left, a, [offering], '2040-09-01', { leftOn: '2040-10-05' })

    expect(await offeringAccess(db, current, offering)).toEqual({ status: 'CURRENT' })
    expect(await offeringAccess(db, finished, offering)).toEqual({ status: 'FINISHED' })
    expect(await offeringAccess(db, left, offering)).toEqual({ status: 'LEFT', endedOn: '2040-10-05' })
    for (const [student, id] of [[never, offering], [current, other], [current, randomUUID()], [randomUUID(), offering]]) {
      expect(await offeringAccess(db, student, id)).toEqual({ status: 'NONE' })
    }
  })

  it('does not count a class that was a mistake, but the time in the class before it', async () => {
    const yearId = await year(2041)
    const a = await klass(yearId, 1, ['فقه@1'])
    const b = await klass(yearId, 1, ['فقه@1'], a.o)
    const [offering] = a.all
    const mistake = async (studentId: string, membershipId: string) => {
      const { id } = await db.studentAction.create({ data: { studentId, createdAt: NOW } })
      await db.classMembership.update({ where: { id: membershipId }, data: { mistakeActionId: id } })
    }

    const student = await user('STUDENT')
    await mistake(student, (await member(student, a, [offering], '2041-09-01')).id)
    expect(await offeringAccess(db, student, offering)).toEqual({ status: 'NONE' })

    const moved = await user('STUDENT')
    const first = await member(moved, a, [], '2041-09-01', { leftOn: '2041-10-01' })
    const second = await member(moved, b, [offering], '2041-10-01')
    const action = await db.studentAction.create({ data: { studentId: moved, createdAt: NOW } })
    await db.enrollmentMove.create({
      data: {
        enrollmentId: second.enrollments[offering], fromMembershipId: first.id, toMembershipId: second.id,
        movedOn: date('2041-10-01'), actionId: action.id,
      },
    })
    expect(await offeringAccess(db, moved, offering)).toEqual({ status: 'CURRENT' })
    await mistake(moved, second.id)
    expect(await offeringAccess(db, moved, offering)).toEqual({ status: 'LEFT', endedOn: '2041-10-01' })
    await mistake(moved, first.id)
    expect(await offeringAccess(db, moved, offering)).toEqual({ status: 'NONE' })
  })

  it('takes the best status, and the latest day', async () => {
    const a = await klass(await year(2042), 1, ['فقه@1'])
    const student = await user('STUDENT')
    await member(student, a, a.all, '2042-10-10', { leftOn: '2042-11-01' })
    await member(student, a, a.all, '2042-09-01', { leftOn: '2042-10-01' })
    expect(await offeringAccess(db, student, a.all[0])).toEqual({ status: 'LEFT', endedOn: '2042-11-01' })
    await member(student, a, a.all, '2042-11-10')
    expect(await offeringAccess(db, student, a.all[0])).toEqual({ status: 'CURRENT' })
  })
})

describe('the rights of a teacher', () => {
  it('taughtOffering needs an open assignment to this offering, also in a past semester', async () => {
    const s = await school()
    const other = await school()
    expect(await taughtOffering(db, s.teacher, s.offeringId)).toMatchObject({ id: s.offeringId, subjectId: s.subjectId })
    const ended = await teacherOf(s.offeringId, '2026-10-01')
    for (const [teacher, id] of [[ended, s.offeringId], [s.teacher, other.offeringId], [s.teacher, randomUUID()], [s.admin, s.offeringId]]) {
      expect(await taughtOffering(db, teacher, id)).toBeNull()
    }
    const past = await klass(await year(2020), 1, ['نحو@1'])
    expect(await taughtOffering(db, await teacherOf(past.all[0]), past.all[0])).not.toBeNull()
  })

  it('mayUseBank needs an open assignment in the subject (2.3)', async () => {
    const s = await school()
    const other = await school()
    const may = (id: string, role: Role, subjectId = s.subjectId) => inside(as(id, role, NOW), (c) => mayUseBank(c, subjectId))
    expect(await may(s.admin, 'ADMIN')).toBe(true)
    expect(await may(s.teacher, 'TEACHER')).toBe(true)
    expect(await may(s.teacher, 'TEACHER', other.subjectId)).toBe(false)
    expect(await may(s.teacher, 'TEACHER', randomUUID())).toBe(false)
    expect(await may(await teacherOf(s.offeringId, '2026-10-01'), 'TEACHER')).toBe(false)
    expect(await may(s.students[0], 'STUDENT')).toBe(false)
    const automatic = { actor: 'automatic', ipAddress: null, clock: () => NOW } as const
    expect(await inside(automatic, (c) => mayUseBank(c, s.subjectId))).toBe(false)
  })
})

describe('openExam', () => {
  it('gives admin and the teacher the exam and its state', async () => {
    const s = await school()
    for (const ctx of [as(s.admin, 'ADMIN', NOW), as(s.teacher, 'TEACHER', NOW)]) {
      const { stop, ...rest } = await open(ctx, s.midterm)
      expect(stop).toBeNull()
      expect(rest).toMatchObject({ x: { exam: { id: s.midterm }, subjectId: s.subjectId, attempts: [], started: false, released: false } })
    }
  })

  it('gives a teacher the same answer for the exam of another and for a wrong ID (14.2)', async () => {
    const s = await school()
    const other = await school()
    const cancelled = await newExam(other.offeringId, { cancelledAt: NOW })
    const ended = await teacherOf(s.offeringId, '2026-10-01')
    for (const id of [other.midterm, cancelled, randomUUID()]) expect(await stopped(as(s.teacher, 'TEACHER', NOW), id)).toEqual(FORBIDDEN)
    expect(await stopped(as(ended, 'TEACHER', NOW), s.midterm)).toEqual(FORBIDDEN)
    expect(await stopped(as(s.teacher, 'TEACHER', NOW), s.midterm, { adminOnly: true })).toEqual(FORBIDDEN)
    expect(await stopped(as(s.students[0], 'STUDENT', NOW), s.midterm)).toEqual(FORBIDDEN)
    expect(await stopped({ actor: 'automatic', ipAddress: null, clock: () => NOW }, s.midterm)).toEqual(FORBIDDEN)
  })

  it('refuses a teacher whose assignment ended while the change waited', async () => {
    const s = await school()
    const answer = await duringTheWait(
      (tx) => tx.$queryRaw`SELECT 1 FROM exams WHERE id = ${s.midterm}::uuid FOR UPDATE`,
      () => stopped(as(s.teacher, 'TEACHER', NOW), s.midterm),
      () => db.teacherAssignment.updateMany({
        where: { offeringId: s.offeringId, teacherId: s.teacher }, data: { endedOn: date('2026-11-20'), endedById: s.admin },
      })
    )
    expect(answer).toEqual(FORBIDDEN)
  })

  it('refuses a wrong ID of admin, and a cancelled exam (10.9)', async () => {
    const s = await school()
    const admin = as(s.admin, 'ADMIN', NOW)
    const cancelled = await newExam(s.offeringId, { cancelledAt: NOW })
    expect(await stopped(admin, randomUUID())).toEqual(STALE)
    expect(await stopped(admin, cancelled)).toEqual(STALE)
    expect(await stopped(as(s.teacher, 'TEACHER', NOW), cancelled)).toEqual(STALE)
    expect(await stopped(admin, cancelled, { cancelled: true })).toBeNull()
    expect(await stopped(admin, s.midterm, { cancelled: true })).toEqual(STALE)
  })

  it('knows whether a student started, and whether the exam is released', async () => {
    const s = await school()
    await publish(s.midterm)
    await starts(s.midterm, s.students[0])
    const attempts = [{ studentId: s.students[0], makeupId: null }]
    const { x } = (await open(as(s.admin, 'ADMIN', NOW), s.midterm)) as { x: OpenExam }
    expect(x).toMatchObject({ attempts, started: true, released: true })
    expect(await stopped(as(s.admin, 'ADMIN', NOW), s.final)).toBeNull()
  })
})

describe('the release is written down by the lock (12.1)', () => {
  const lock = (s: School, now: Date) => inside(as(s.admin, 'ADMIN', now), (c) => lockExam(c, s.midterm))

  it('with the moment at which it happened, and only once', async () => {
    const s = await school()
    await publish(s.midterm)
    expect((await lock(s, new Date(T('11-11T12:00').getTime() - 1))).releasedAt).toBeNull()
    expect((await lock(s, T('11-15T09:00'))).releasedAt).toEqual(T('11-11T12:00'))
    await db.exam.update({ where: { id: s.midterm }, data: { endsAt: T('11-12T12:00') } })
    expect((await lock(s, T('11-20T09:00'))).releasedAt).toEqual(T('11-11T12:00'))
  })

  it('not while something of 12.1 is missing', async () => {
    const s = await school()
    expect((await lock(s, NOW)).releasedAt).toBeNull() // A draft without dates
    await publish(s.midterm)
    const makeup = await newMakeup(s, s.students[0], T('11-21T09:00'), T('11-21T12:00'))
    expect((await lock(s, NOW)).releasedAt).toBeNull()
    await db.examMakeup.update({ where: { id: makeup }, data: { withdrawnAt: T('11-19T09:00') } })
    const request = await newRequest(s, s.students[0])
    expect((await lock(s, NOW)).releasedAt).toBeNull()
    const decided = { decision: 'REJECTED', decidedAt: T('11-18T09:00'), decidedById: s.admin } as const
    await db.makeupRequest.update({ where: { id: request }, data: decided })
    expect((await lock(s, NOW)).releasedAt).toEqual(T('11-19T09:00'))
  })
})

describe('the locks', () => {
  /** Holds a lock until `free` is called */
  async function hold(sql: (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => Promise<unknown>) {
    const held = Promise.withResolvers<void>()
    const end = Promise.withResolvers<void>()
    const done = db.$transaction(async (tx) => {
      await sql(tx)
      held.resolve()
      await end.promise
    }, { timeout: 15_000 })
    await held.promise
    return { free: async () => { end.resolve(); await done } }
  }
  const bank = (s: School) => hold((tx) => tx.$queryRaw`SELECT 1 FROM subjects WHERE id = ${s.subjectId}::uuid FOR NO KEY UPDATE`)
  const exam = (s: School) => hold((tx) => tx.$queryRaw`SELECT 1 FROM exams WHERE id = ${s.midterm}::uuid FOR NO KEY UPDATE`)

  it.each([
    ['lockBank', bank, (c: Change, s: School) => lockBank(c, s.subjectId)],
    ['lockExam', exam, (c: Change, s: School) => lockExam(c, s.midterm)],
    ['shareExam', exam, (c: Change, s: School) => shareExam(c, s.midterm)],
    ['openExam', exam, (c: Change, s: School) => openExam(c, s.midterm)],
  ] as const)('%s reads the clock again after the wait', async (_name, holder, take) => {
    const s = await school()
    let time = T('11-10T21:59') // One minute before midnight in Hebron
    const lock = await holder(s)
    const seen = inside({ ...as(s.admin, 'ADMIN', time), clock: () => time }, async (c) => {
      const before = { now: c.now, today: c.today }
      await take(c, s)
      return { before, after: { now: c.now, today: c.today } }
    })
    await sleep(150)
    time = T('11-10T22:01')
    await lock.free()
    expect(await seen).toEqual({
      before: { now: T('11-10T21:59'), today: '2026-11-10' },
      after: { now: T('11-10T22:01'), today: '2026-11-11' },
    })
  })

  it('a change that waited until the release sees it', async () => {
    const s = await school()
    await publish(s.midterm)
    let time = T('11-11T11:59')
    const lock = await exam(s)
    const opened = open({ ...as(s.admin, 'ADMIN', time), clock: () => time }, s.midterm)
    await sleep(150)
    time = T('11-11T12:00')
    await lock.free()
    expect(await opened).toMatchObject({ x: { released: true } })
  })

  it('starts do not wait for each other, and not for changes of the bank', async () => {
    const s = await school()
    const locks = [await bank(s), await hold((tx) => tx.$queryRaw`SELECT 1 FROM exams WHERE id = ${s.midterm}::uuid FOR SHARE`)]
    const before = performance.now()
    await inside(as(s.students[0], 'STUDENT', NOW), (c) => shareExam(c, s.midterm))
    expect(performance.now() - before).toBeLessThan(2_000) // A wait would end after 5 seconds
    for (const { free } of locks) await free()
  })

  it('a change waits for a start', async () => {
    const s = await school()
    const start = await hold((tx) => tx.$queryRaw`SELECT 1 FROM exams WHERE id = ${s.midterm}::uuid FOR SHARE`)
    let done = false
    const change = open(as(s.admin, 'ADMIN', NOW), s.midterm).then(() => (done = true))
    await sleep(200)
    expect(done).toBe(false)
    await start.free()
    await change
  })

  it('a teacher who may not change an exam never holds or waits for its lock', async () => {
    const s = await school()
    const other = await school()
    const lock = await exam(other)
    const before = performance.now()
    expect(await stopped(as(s.teacher, 'TEACHER', NOW), other.midterm)).toEqual(FORBIDDEN)
    expect(performance.now() - before).toBeLessThan(2_000)
    await lock.free()
  })

  it('20 changes of 4 exams of one bank do not block each other for ever', async () => {
    const s = await school()
    const exams = [s.midterm, s.final, await newExam(s.offeringId), await newExam(s.offeringId)]
    const all = Array.from({ length: 20 }, (_, i) => stopped(as(i % 2 ? s.admin : s.teacher, i % 2 ? 'ADMIN' : 'TEACHER', NOW), exams[i % 4]))
    expect(await Promise.all(all)).toEqual(Array(20).fill(null))
  })

  it('lockBank says when there is no such subject', async () => {
    const s = await school()
    expect(await inside(as(s.admin, 'ADMIN', NOW), (c) => lockBank(c, s.subjectId))).toBe(true)
    expect(await inside(as(s.admin, 'ADMIN', NOW), (c) => lockBank(c, randomUUID()))).toBe(false)
  })
})

describe('the warnings', () => {
  const groups = contentWarnings({ started: true, released: true } as OpenExam)
  const fingerprints = groups.map((group) => group.fingerprint)
  const stop = (role: Role | null, seen: string[], shown = groups) => stopFor({ role } as Change, shown, seen)

  it('W28 after the first start, W35 after the release (10.1)', () => {
    const codes = (started: boolean, released: boolean) =>
      contentWarnings({ started, released } as OpenExam).flatMap((group) => group.warnings.map(({ code }) => code))
    expect([codes(false, false), codes(true, false), codes(false, true), codes(true, true)]).toEqual([[], ['W28'], ['W35'], ['W28', 'W35']])
  })

  it('admin confirms them, a teacher never can (1.3)', () => {
    expect(stop('ADMIN', [])).toEqual({ success: false, warnings: groups })
    expect(stop('ADMIN', fingerprints)).toBeNull()
    const other = groupWarnings(null, [{ code: 'W31', params: {} }])
    expect(stop('ADMIN', fingerprints, other)).toEqual({ success: false, warnings: other })
    for (const role of ['TEACHER', 'STUDENT', null] as const) {
      for (const seen of [[], fingerprints]) expect(stop(role, seen)).toEqual({ success: false, warnings: groups, adminOnly: true })
      expect(stop(role, [], [])).toBeNull()
    }
  })

  it('adminOnly comes through a change, and nothing is saved', async () => {
    const s = await school()
    const outcome = await runChange<null>(as(s.teacher, 'TEACHER', NOW), async (c) => {
      await c.tx.exam.update({ where: { id: s.midterm }, data: { percentage: 1 } })
      return stopFor(c, groups, fingerprints) ?? { success: true, data: null }
    }, null)
    expect(outcome).toEqual({ success: false, warnings: groups, adminOnly: true })
    expect((await db.exam.findUniqueOrThrow({ where: { id: s.midterm } })).percentage.toString()).toBe('40')
  })
})

describe('runAction with the third answer of a save', () => {
  it('gives back the question that stops it, and does not refresh the page', async () => {
    clearCookies()
    vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
    await logInAs('ADMIN')
    const ctx = (await authorizeChange(['ADMIN']))!
    const { correct: _correct, ...texts } = content()
    const question = { ...texts, optionKeys: [1, 2, 3, 4], correctKey: 1, id: randomUUID(), version: 1, hidden: false }
    const answers: SaveOutcome<{ id: string }>[] = [
      { success: false, reason: 'duplicate', question }, fail('academics.staleData'), { success: true, data: { id: 'a' } },
    ]
    const input = z.object({ index: z.number() })
    vi.mocked(refresh).mockClear()
    for (const [index, answer] of answers.entries()) {
      // Compiles only while the type of the third answer comes through
      const outcome: SaveOutcome<{ id: string }> = await runAction(ctx, input, { index }, async (_ctx, i) => answers[i.index])
      expect(outcome).toEqual(answer)
      expect(refresh).toHaveBeenCalledTimes(index === 2 ? 1 : 0)
    }
    expect(await runAction(ctx, input, { index: 'x' }, async () => answers[0])).toEqual(STALE)
    vi.unstubAllEnvs()
  })
})
