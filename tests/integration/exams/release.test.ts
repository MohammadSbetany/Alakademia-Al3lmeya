import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { runChange } from '@/lib/academics/change'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { examReleases, resultsVisible, stateOf } from '@/lib/db/queries/exam-release'
import { cancelExam, examState, publishExam, restoreExam, unpublishExam } from '@/lib/exams'
import { lockExam } from '@/lib/exams/access'
import { codes, confirm, saved } from '../academics/world'
import { as, newExam, newMakeup, newQuestion, newRequest, publish, putIn, school, T, type School } from './world'

const HOUR = 3_600_000
const release = async (id: string, now: Date) => (await examReleases(db, [id], now)).get(id)!
const released = async (id: string, now: string) => (await release(id, T(now))).released
const sees = (s: School, student: number, now: string) => resultsVisible(db, s.midterm, s.students[student], T(now))
const savedRelease = async (id: string) => (await db.exam.findUniqueOrThrow({ where: { id } })).releasedAt

type Work = (tx: Prisma.TransactionClient) => Promise<unknown>
/** What every operation of phases 8 and 9 does: first the lock of the exam, then its own rows */
async function change(s: School, now: Date, work: Work, examId = s.midterm): Promise<void> {
  const outcome = await runChange(as(s.admin, 'ADMIN', now), async (c) => {
    await lockExam(c, examId)
    await work(c.tx)
    return { success: true, data: null }
  }, null)
  if (!outcome.success) throw new Error(JSON.stringify(outcome))
}
const setExam = (s: School, now: string, data: Prisma.ExamUncheckedUpdateInput, examId = s.midterm) =>
  change(s, T(now), (tx) => tx.exam.update({ where: { id: examId }, data }), examId)
const give = (s: School, now: string, student: number, startsAt: string, endsAt: string) =>
  change(s, T(now), (tx) => tx.examMakeup.create({
    data: {
      examId: s.midterm, studentId: s.students[student], startsAt: T(startsAt), endsAt: T(endsAt), createdById: s.admin, createdAt: T(now),
    },
  }))
const reject = (s: School, now: Date, id: string) =>
  change(s, now, (tx) => tx.makeupRequest.update({
    where: { id }, data: { decision: 'REJECTED', decidedAt: now, decidedById: s.admin },
  }))

/** Published for November 10, 09:00 to 12:00 */
async function published(students = 2): Promise<School> {
  const s = await school(students)
  await publish(s.midterm)
  return s
}

describe('12.1 without a change', () => {
  it('24 hours after the end, to the millisecond, and nothing is written', async () => {
    const s = await published()
    const moment = T('11-11T12:00')
    expect(await release(s.midterm, T('11-10T12:00'))).toEqual({ examId: s.midterm, released: false, at: moment, undecided: 0 })
    const before = new Date(moment.getTime() - 1)
    expect((await release(s.midterm, before)).released).toBe(false)
    expect(await resultsVisible(db, s.midterm, s.students[0], before)).toBe(false)
    expect((await release(s.midterm, moment)).released).toBe(true)
    expect(await resultsVisible(db, s.midterm, s.students[0], moment)).toBe(true)
    expect(await savedRelease(s.midterm)).toBeNull()
  })

  it('a demo exam at its end, also to the millisecond, and an additional exam after 24 hours', async () => {
    const s = await school()
    const demo = await newExam(s.offeringId)
    const additional = await newExam(s.offeringId, { type: 'ADDITIONAL', percentage: 0 })
    for (const id of [demo, additional]) await publish(id)
    const end = T('11-10T12:00')
    expect((await release(demo, new Date(end.getTime() - 1))).released).toBe(false)
    expect(await release(demo, end)).toMatchObject({ released: true, at: end })
    expect(await release(additional, end)).toMatchObject({ released: false, at: T('11-11T12:00') })
  })

  it('a draft never, also with dates that have passed, and an unknown ID never', async () => {
    const s = await school()
    expect(await release(s.midterm, T('12-01T00:00'))).toEqual({ examId: s.midterm, released: false, at: null, undecided: 0 })
    await publish(s.midterm, { publishedAt: null })
    expect(await release(s.midterm, T('12-01T00:00'))).toMatchObject({ released: false, at: null })
    expect(await sees(s, 0, '12-01T00:00')).toBe(false)
    expect((await examReleases(db, [randomUUID()], T('12-01T00:00'))).size).toBe(0)
    expect(await resultsVisible(db, randomUUID(), s.students[0], T('12-01T00:00'))).toBe(false)
  })

  it('waits for makeup exams and requests, whatever comes last', async () => {
    const s = await published()
    await newMakeup(s, s.students[0], T('11-12T09:00'), T('11-12T12:00'))
    expect(await release(s.midterm, T('11-11T13:00'))).toMatchObject({ released: false, at: T('11-12T12:00') })
    const request = await newRequest(s, s.students[1])
    expect(await release(s.midterm, T('11-13T00:00'))).toMatchObject({ released: false, undecided: 1 })
    await reject(s, T('11-14T09:00'), request)
    expect(await release(s.midterm, T('11-14T09:00'))).toMatchObject({ released: true, at: T('11-14T09:00'), undecided: 0 })
  })

  it('a withdrawn makeup exam does not wait, and one of another exam neither', async () => {
    const s = await published()
    await newMakeup(s, s.students[0], T('11-20T09:00'), T('11-20T12:00'), { withdrawnAt: T('11-12T09:00') })
    await newMakeup(s, s.students[1], T('11-20T09:00'), T('11-20T12:00'), { examId: s.final })
    await newRequest(s, s.students[1], s.final)
    expect(await release(s.midterm, T('11-12T09:00'))).toMatchObject({ released: true, at: T('11-12T09:00') })
    expect(await sees(s, 1, '11-12T09:00')).toBe(true)
  })
})

describe('12.1 and 12.3: once released, it stays released', () => {
  it('a later makeup exam hides the results only from its student', async () => {
    const s = await published()
    await give(s, '11-15T09:00', 0, '11-20T09:00', '11-20T12:00')
    for (const now of ['11-15T09:00', '11-20T10:00', '11-20T12:00', '12-01T00:00']) {
      expect(await release(s.midterm, T(now))).toMatchObject({ released: true, at: T('11-11T12:00') })
      expect(await sees(s, 1, now)).toBe(true)
      expect(await sees(s, 0, now)).toBe(now >= '11-20T12:00')
    }
  })

  it('one makeup exam before the release and one at the very moment of it', async () => {
    const s = await published(3)
    await give(s, '11-11T09:00', 0, '11-14T09:00', '11-14T12:00')
    expect(await sees(s, 2, '11-14T11:59')).toBe(false)
    await give(s, '11-14T12:00', 1, '11-20T09:00', '11-20T12:00')
    const all = async (now: string) => [await sees(s, 0, now), await sees(s, 1, now), await sees(s, 2, now)]
    expect(await all('11-14T12:00')).toEqual([true, false, true])
    const own = { examId: s.midterm, studentId: s.students[1] }
    await change(s, T('11-19T09:00'), (tx) => tx.examMakeup.updateMany({ where: own, data: { endsAt: T('11-25T12:00') } }))
    expect(await all('11-24T12:00')).toEqual([true, false, true])
    await change(s, T('11-22T09:00'), (tx) => tx.examMakeup.updateMany({ where: own, data: { withdrawnAt: T('11-22T09:00') } }))
    expect(await all('11-22T09:00')).toEqual([true, true, true])
  })

  it('a changed end: before the release it moves the release, afterwards it does not', async () => {
    const s = await published()
    await setExam(s, '11-11T11:00', { endsAt: T('11-13T12:00') })
    expect([await released(s.midterm, '11-14T11:59'), await released(s.midterm, '11-14T12:00')]).toEqual([false, true])
    await setExam(s, '11-15T09:00', { endsAt: T('11-30T12:00') })
    expect(await release(s.midterm, T('11-15T09:01'))).toMatchObject({ released: true, at: T('11-14T12:00') })
    // A request is possible again (11.6), but it hides nothing
    await newRequest(s, s.students[0])
    expect(await release(s.midterm, T('11-16T09:01'))).toMatchObject({ released: true, undecided: 1 })
    expect(await sees(s, 0, '11-16T09:01')).toBe(true)
  })

  it('cancelled after the release: hidden, and restored at once with the old moment', async () => {
    const s = await published()
    await setExam(s, '11-15T09:00', { cancelledAt: T('11-15T09:00') })
    expect([await released(s.midterm, '11-16T00:00'), await sees(s, 0, '11-16T00:00')]).toEqual([false, false])
    await setExam(s, '11-17T09:00', { cancelledAt: null, publishedAt: T('11-17T09:00') }) // Somebody had started it (10.10)
    expect(await release(s.midterm, T('11-17T09:00'))).toMatchObject({ released: true, at: T('11-11T12:00') })
    await give(s, '11-18T09:00', 0, '11-20T09:00', '11-20T12:00')
    expect(await released(s.midterm, '11-18T09:01')).toBe(true)
  })

  it('cancelled before the release and restored after it: released at the moment of the restore', async () => {
    const s = await published()
    await setExam(s, '11-10T10:00', { cancelledAt: T('11-10T10:00') })
    expect(await released(s.midterm, '11-16T00:00')).toBe(false)
    await setExam(s, '11-17T09:00', { cancelledAt: null, publishedAt: T('11-17T09:00') })
    expect(await release(s.midterm, T('11-17T09:00'))).toMatchObject({ released: true, at: T('11-17T09:00') })
  })

  it.each([
    ['returned to a draft', [unpublishExam]],
    ['cancelled and restored as a draft', [cancelExam, restoreExam]],
  ])('%s after the release: it waits for its new end again (P1)', async (_name, operations) => {
    // Also when an earlier change had written the release down
    for (const written of [false, true]) {
      const s = await published()
      await putIn(s.midterm, await newQuestion(s))
      if (written) await setExam(s, '11-14T09:00', { durationMinutes: 50 })
      expect(await released(s.midterm, '11-15T09:00')).toBe(true)
      const admin = (now: string) => as(s.admin, 'ADMIN', T(now))
      const [first, ...rest] = operations.map((run) => (confirmed: string[]) => run(admin('11-15T09:00'), { examId: s.midterm, confirmed }))
      await confirm('W49', first) // Every student saw a 0 (grades 7.2)
      for (const run of rest) await saved(run([]))
      expect(await release(s.midterm, T('11-15T09:00'))).toMatchObject({ released: false, at: null })
      expect(codes(await publishExam(admin('11-15T09:30'), { examId: s.midterm }))).toBe('exams.endPassed')
      await setExam(s, '11-15T10:00', { startsAt: T('11-29T09:00'), endsAt: T('11-29T12:00') })
      await saved(publishExam(admin('11-15T11:00'), { examId: s.midterm }))
      for (const now of ['11-15T11:00', '11-29T10:00', '11-30T11:59']) {
        expect([now, await released(s.midterm, now), await sees(s, 0, now)]).toEqual([now, false, false])
      }
      expect(await release(s.midterm, T('11-30T12:00'))).toMatchObject({ released: true, at: T('11-30T12:00') })
    }
  })

  it('a draft that keeps an old release in the database stays hidden all the same', async () => {
    const s = await published()
    await db.exam.update({ where: { id: s.midterm }, data: { publishedAt: null, releasedAt: T('11-11T12:00') } })
    expect([await released(s.midterm, '12-01T00:00'), await sees(s, 0, '12-01T00:00')]).toEqual([false, false])
  })
})

/** A second implementation: goes through the time in steps and remembers when 12.1 became true */
describe('random changes against a simulation', () => {
  it('60 stories of 8 days', async () => {
    let onlyMemory = 0
    const states = new Set<string>()
    for (let seed = 1; seed <= 60; seed++) {
      let random = seed * 7919
      const next = (below: number) => (random = (random * 48271) % 2147483647) % below
      const s = await published(3)
      const started = next(2) === 1
      let since: Date | null = null
      const first = T('11-10T06:00').getTime() // Before the start
      for (let h = 0; h < 24 * 8; h += 3) {
        const now = new Date(first + h * HOUR)
        const e = await db.exam.findUniqueOrThrow({ where: { id: s.midterm }, include: { makeups: true, requests: true } })
        const live = e.publishedAt !== null && e.cancelledAt === null
        const ends = e.makeups.map((m) => (m.withdrawnAt && m.withdrawnAt < m.endsAt ? m.withdrawnAt : m.endsAt))
        const waitsFor = [e.publishedAt!, new Date(e.endsAt!.getTime() + 24 * HOUR), ...ends, ...e.requests.map((r) => r.decidedAt!)]
        const allTrue = live && e.requests.every((r) => r.decision) && waitsFor.every((moment) => moment <= now)
        if (allTrue) since ??= new Date(Math.max(...waitsFor.map(Number)))
        const isOut = live && since !== null
        const found = await release(s.midterm, now)
        expect([seed, h, found.released, isOut && found.at]).toEqual([seed, h, isOut, isOut && since])
        expect(found.undecided).toBe(e.requests.filter((r) => !r.decision).length)
        const [{ state }] = await db.$queryRaw<{ state: string }[]>`
          SELECT ${stateOf(now)} AS state FROM exams e WHERE e.id = ${s.midterm}::uuid`
        expect(state).toBe(examState(e, found.released, now))
        states.add(state)
        for (const studentId of s.students) {
          const own = e.makeups.some((m) => m.studentId === studentId && !m.withdrawnAt && m.endsAt > now)
          expect(await resultsVisible(db, s.midterm, studentId, now)).toBe(isOut && !own)
        }
        if (isOut && !allTrue) onlyMemory += 1

        const studentId = s.students[next(3)]
        const startsAt = new Date(now.getTime() + next(30) * HOUR)
        const endsAt = new Date(startsAt.getTime() + (1 + next(20)) * HOUR)
        const m = e.makeups[next(Math.max(1, e.makeups.length))]
        const waiting = e.requests.find((r) => !r.decision)
        const where = { id: s.midterm }
        const toDraft = { publishedAt: null, releasedAt: null }
        switch (next(12)) {
          case 0:
            await change(s, now, (tx) => tx.examMakeup.create({
              data: { examId: s.midterm, studentId, startsAt, endsAt, createdById: s.admin, createdAt: now },
            }))
            break
          case 1:
            if (m && !m.withdrawnAt) await change(s, now, (tx) => tx.examMakeup.update({ where: { id: m.id }, data: { startsAt, endsAt } }))
            break
          case 2:
            if (m && !m.withdrawnAt) await change(s, now, (tx) => tx.examMakeup.update({ where: { id: m.id }, data: { withdrawnAt: now } }))
            break
          case 3:
            if (live && !e.requests.some((r) => r.studentId === studentId) && now.getTime() < e.endsAt!.getTime() + 24 * HOUR) {
              await change(s, now, (tx) => tx.makeupRequest.create({ data: { examId: s.midterm, studentId, reason: 'x', createdAt: now } }))
            }
            break
          case 4:
            if (waiting) await reject(s, now, waiting.id)
            break
          case 5:
            await change(s, now, (tx) => tx.exam.update({ where, data: { endsAt } }))
            break
          case 6:
            if (!e.cancelledAt) await change(s, now, (tx) => tx.exam.update({ where, data: { cancelledAt: now } }))
            break
          case 7:
            if (live && !started) {
              await change(s, now, (tx) => tx.exam.update({ where, data: toDraft }))
              since = null
            }
            break
          case 8:
          case 9:
            if (e.cancelledAt) {
              await change(s, now, (tx) => tx.exam.update({
                where, data: { cancelledAt: null, ...(started ? { publishedAt: now } : toDraft) },
              }))
              if (!started) since = null
            } else if (!e.publishedAt) {
              await change(s, now, (tx) => tx.exam.update({ where, data: { publishedAt: now } }))
            }
            break
          default:
        }
      }
    }
    expect(onlyMemory).toBeGreaterThan(100) // Otherwise the stories do not test the memory
    expect(states).toEqual(new Set(['CANCELLED', 'DRAFT', 'RELEASED', 'PUBLISHED', 'RUNNING', 'ENDED']))
  }, 300_000)
})

it('2,000 exams with 4,000 makeup exams are fast', async () => {
  const s = await school(2)
  const ids = Array.from({ length: 2_000 }, () => randomUUID())
  await db.exam.createMany({
    data: ids.map((id, i) => ({
      id, offeringId: s.offeringId, type: 'DEMO' as const, name: `d${i}`, percentage: 0, createdAt: T('09-01T08:00'),
      startsAt: T('11-10T09:00'), endsAt: T('11-10T12:00'), durationMinutes: 60, publishedAt: T('11-01T08:00'),
    })),
  })
  await db.examMakeup.createMany({
    data: ids.flatMap((examId, i) => s.students.map((studentId, j) => ({
      examId, studentId, startsAt: T('11-12T09:00'), endsAt: i % 2 && j ? T('11-20T12:00') : T('11-12T12:00'),
      createdById: s.admin, createdAt: T('11-10T13:00'),
    }))),
  })
  await examReleases(db, ids.slice(0, 1), T('11-15T00:00'))
  const before = performance.now()
  const found = await examReleases(db, ids, T('11-15T00:00'))
  expect(performance.now() - before).toBeLessThan(1_500) // About 20 ms on a quiet computer
  expect(found.size).toBe(2_000)
  expect(ids.map((id) => found.get(id)!.released)).toEqual(ids.map((_, i) => i % 2 === 0))
}, 60_000)
