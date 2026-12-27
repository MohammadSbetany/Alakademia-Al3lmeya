import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { examReleases, resultsVisible, stateOf } from '@/lib/db/queries/exam-release'
import { cancelExam, createExam, publishExam, restoreExam, unpublishExam, updateExam } from '@/lib/exams/operations'
import { changeMakeup, giveMakeups, rejectRequest, requestMakeup, withdrawMakeup } from '@/lib/exams/makeups'
import { randomUUID } from 'node:crypto'
import { examState } from '@/lib/exams/rules'
import { as, attemptsTable, codes, ok, published, result, school, settings, startExam, T, type School } from './world'

beforeAll(attemptsTable)
const admin = (s: School, now: string) => as(s.admin, 'ADMIN', T(now))
const released = async (id: string, now: string) => (await examReleases(db, [id], T(now))).get(id)!
/** Confirms whatever comes, and returns the codes */
async function yes(run: (confirmed: string[]) => Promise<any>): Promise<string> {
  const first = await run([])
  if (first.success) return ''
  if (!('warnings' in first)) throw new Error(JSON.stringify(first))
  const again = await run(first.warnings.map((g: any) => g.fingerprint))
  if (!again.success) throw new Error(JSON.stringify(again))
  return codes(first)
}
const give = (s: School, now: string, who: number[], from: string, to: string) => yes((confirmed) =>
  giveMakeups(admin(s, now), { examId: s.midterm, studentIds: who.map((i) => s.students[i]), startsAt: T(from), endsAt: T(to), confirmed }))
const newEnd = async (s: School, now: string, to: string, id = s.midterm) => {
  const seen = await settings(id)
  return yes((confirmed) => updateExam(admin(s, now), { examId: id, seen, wanted: { ...seen, endsAt: T(to) }, confirmed }))
}
const sees = (s: School, i: number, now: string) => resultsVisible(db, s.midterm, s.students[i], T(now))

describe('12.1 without a change', () => {
  it('24 hours after the end, to the millisecond, and nothing is written', async () => {
    const s = await school(); await published(s)
    expect((await released(s.midterm, '11-10T12:00')).at).toEqual(T('11-11T12:00'))
    expect((await examReleases(db, [s.midterm], new Date(T('11-11T12:00').getTime() - 1))).get(s.midterm)!.released).toBe(false)
    expect((await released(s.midterm, '11-11T12:00')).released).toBe(true)
    expect((await db.exam.findUniqueOrThrow({ where: { id: s.midterm } })).releasedAt).toBeNull()
  })
  it('a demo exam at its end', async () => {
    const s = await school()
    const id = randomUUID()
    ok(await createExam(as(s.teacher, 'TEACHER', T('11-01T08:00')), { id, offeringId: s.offeringId, name: 'تجريبي', type: 'DEMO', percentage: null }))
    await published(s, 1, id)
    expect((await released(id, '11-10T11:59')).released).toBe(false)
    expect((await released(id, '11-10T12:00')).released).toBe(true)
    expect(result(await requestMakeup(as(s.students[0], 'STUDENT', T('11-10T12:00')), { examId: id, reason: 'مرض' }))).toBe('makeups.tooLate')
  })
  it('waits for makeup exams and requests, whatever comes last', async () => {
    const s = await school(); await published(s)
    await give(s, '11-10T13:00', [0], '11-12T09:00', '11-12T12:00')
    expect(await released(s.midterm, '11-11T13:00')).toMatchObject({ released: false, at: T('11-12T12:00') })
    ok(await requestMakeup(as(s.students[1], 'STUDENT', T('11-11T11:59')), { examId: s.midterm, reason: 'مرض' }))
    expect(await released(s.midterm, '11-13T00:00')).toMatchObject({ released: false, undecided: 1 })
    const r = await db.makeupRequest.findFirstOrThrow({ where: { examId: s.midterm } })
    ok(await rejectRequest(admin(s, '11-14T09:00'), { requestId: r.id, note: '' }))
    expect(await released(s.midterm, '11-14T09:00')).toMatchObject({ released: true, at: T('11-14T09:00') })
  })
  it('a withdrawn makeup exam does not wait', async () => {
    const s = await school(); await published(s)
    await give(s, '11-10T13:00', [0], '11-20T09:00', '11-20T12:00')
    const m = await db.examMakeup.findFirstOrThrow({ where: { examId: s.midterm } })
    ok(await withdrawMakeup(admin(s, '11-12T09:00'), { makeupId: m.id, confirmed: [] }))
    expect(await released(s.midterm, '11-12T09:00')).toMatchObject({ released: true, at: T('11-12T09:00') })
  })
})

describe('12.1 and 12.3: once released, it stays released', () => {
  it('a later makeup exam hides the results only from its student', async () => {
    const s = await school(); await published(s)
    expect(await give(s, '11-15T09:00', [0], '11-20T09:00', '11-20T12:00')).toBe('W30')
    for (const now of ['11-15T09:00', '11-20T10:00', '11-20T12:00', '12-01T00:00']) {
      expect(await released(s.midterm, now)).toMatchObject({ released: true, at: T('11-11T12:00') })
      expect(await sees(s, 1, now)).toBe(true)
      expect(await sees(s, 0, now)).toBe(now >= '11-20T12:00')
    }
  })
  it('one makeup exam before the release and one after it', async () => {
    const s = await school(3); await published(s)
    expect(await give(s, '11-11T09:00', [0], '11-14T09:00', '11-14T12:00')).toBe('')
    expect(await sees(s, 2, '11-14T11:59')).toBe(false)
    expect(await give(s, '11-14T12:00', [1], '11-20T09:00', '11-20T12:00')).toBe('W30') // At the very moment of the release
    expect([await sees(s, 0, '11-14T12:00'), await sees(s, 1, '11-14T12:00'), await sees(s, 2, '11-14T12:00')]).toEqual([true, false, true])
    const m = await db.examMakeup.findFirstOrThrow({ where: { examId: s.midterm, studentId: s.students[1] } })
    const seen = { startsAt: m.startsAt, endsAt: m.endsAt }
    expect(await yes((confirmed) => changeMakeup(admin(s, '11-19T09:00'), { makeupId: m.id, seen, startsAt: m.startsAt, endsAt: T('11-25T12:00'), confirmed }))).toBe('W30')
    expect([await sees(s, 1, '11-24T12:00'), await sees(s, 2, '11-24T12:00')]).toEqual([false, true])
    ok(await withdrawMakeup(admin(s, '11-22T09:00'), { makeupId: m.id, confirmed: [] }))
    expect(await sees(s, 1, '11-22T09:00')).toBe(true)
  })
  it('a changed end: before the release it moves the release, afterwards it does not', async () => {
    const s = await school(); await published(s)
    expect(await newEnd(s, '11-11T11:00', '11-13T12:00')).toBe('')
    expect((await released(s.midterm, '11-14T11:59')).released).toBe(false)
    expect((await released(s.midterm, '11-14T12:00')).released).toBe(true)
    expect(await newEnd(s, '11-15T09:00', '11-30T12:00')).toBe('W30')
    expect(await released(s.midterm, '11-15T09:01')).toMatchObject({ released: true, at: T('11-14T12:00') })
    // A request is possible again (11.6), but does not hide anything
    ok(await requestMakeup(as(s.students[0], 'STUDENT', T('11-16T09:00')), { examId: s.midterm, reason: 'مرض' }))
    expect((await released(s.midterm, '11-16T09:01')).released).toBe(true)
  })
  it('cancelled and restored', async () => {
    const s = await school(); await published(s)
    ok(await startExam(as(s.students[1], 'STUDENT', T('11-10T09:30')), s.midterm))
    expect(await yes((confirmed) => cancelExam(admin(s, '11-15T09:00'), { examId: s.midterm, confirmed }))).toBe('W31')
    expect((await released(s.midterm, '11-16T00:00')).released).toBe(false)
    ok(await restoreExam(admin(s, '11-17T09:00'), { examId: s.midterm }))
    expect(await released(s.midterm, '11-17T09:00')).toMatchObject({ released: true, at: T('11-11T12:00') })
    await give(s, '11-18T09:00', [0], '11-20T09:00', '11-20T12:00')
    expect((await released(s.midterm, '11-18T09:01')).released).toBe(true)
  })
  it('cancelled before the release and restored after it: released at the moment of the restore', async () => {
    const s = await school(); await published(s)
    ok(await startExam(as(s.students[1], 'STUDENT', T('11-10T09:30')), s.midterm))
    await yes((confirmed) => cancelExam(admin(s, '11-10T10:00'), { examId: s.midterm, confirmed }))
    expect((await released(s.midterm, '11-16T00:00')).released).toBe(false)
    ok(await restoreExam(admin(s, '11-17T09:00'), { examId: s.midterm }))
    expect(await released(s.midterm, '11-17T09:00')).toMatchObject({ released: true, at: T('11-17T09:00') })
  })
  it('back to a draft and published again', async () => {
    const s = await school(); await published(s)
    ok(await unpublishExam(admin(s, '11-15T09:00'), { examId: s.midterm }))
    expect((await released(s.midterm, '11-15T09:00')).released).toBe(false)
    expect(result(await publishExam(admin(s, '11-15T10:00'), { examId: s.midterm }))).toBe('exams.endPassed')
    expect(await newEnd(s, '11-15T10:00', '11-30T12:00')).toBe('W30')
    ok(await publishExam(admin(s, '11-15T11:00'), { examId: s.midterm }))
    expect((await released(s.midterm, '11-15T11:00')).released).toBe(true) // The text of 12.1. See P1
  })
})

/** A second implementation: goes through the time in steps and remembers whether 12.1 was true once */
describe('random changes against a simulation', () => {
  it('60 seeds', async () => {
    let checks = 0, later = 0
    const states = new Set<string>()
    for (let seed = 1; seed <= 60; seed++) {
      let r = seed * 7919
      const next = (k: number) => (r = (r * 48271) % 2147483647) % k
      const s = await school(3); await published(s, 1)
      if (next(2)) ok(await startExam(as(s.students[2], 'STUDENT', T('11-10T09:30')), s.midterm))
      let was = false
      const H = 3_600_000, t0 = T('11-10T09:00').getTime()
      for (let h = 0; h < 24 * 8; h += 3) {
        const now = new Date(t0 + h * H)
        const e = await db.exam.findUniqueOrThrow({ where: { id: s.midterm }, include: { makeups: true, requests: true } })
        const live = e.publishedAt !== null && e.cancelledAt === null
        const all = live && e.endsAt!.getTime() + 24 * H <= now.getTime() && e.requests.every((q) => q.decision)
          && e.makeups.every((m) => m.withdrawnAt || m.endsAt <= now)
        was ||= all
        const got = (await examReleases(db, [s.midterm], now)).get(s.midterm)!
        expect([seed, h, got.released]).toEqual([seed, h, live && was])
        const [{ state }] = await db.$queryRaw<{ state: string }[]>`SELECT ${stateOf(now)} AS state FROM exams e WHERE e.id = ${s.midterm}::uuid`
        expect(state).toBe(examState(e, got.released, now)); states.add(state)
        for (const i of [0, 1]) {
          const own = e.makeups.some((m) => m.studentId === s.students[i] && !m.withdrawnAt && m.endsAt > now)
          expect(await resultsVisible(db, s.midterm, s.students[i], now)).toBe(live && was && !own)
        }
        checks++; if (was && !all) later++
        const ctx = as(s.admin, 'ADMIN', now), who = s.students[next(2)]
        const force = async (run: (confirmed: string[]) => Promise<any>) => {
          const first = await run([]); if (!first.success && first.warnings) await run(first.warnings.map((g: any) => g.fingerprint))
        }
        const startsAt = new Date(now.getTime() + next(30) * H), endsAt = new Date(startsAt.getTime() + (1 + next(20)) * H)
        const m = e.makeups[next(Math.max(1, e.makeups.length))]
        switch (next(12)) {
          case 0: await force((confirmed) => giveMakeups(ctx, { examId: s.midterm, studentIds: [who], startsAt, endsAt, confirmed })); break
          case 1: if (m) await force((confirmed) => changeMakeup(ctx, { makeupId: m.id, seen: m, startsAt, endsAt, confirmed })); break
          case 2: if (m) await force((confirmed) => withdrawMakeup(ctx, { makeupId: m.id, confirmed })); break
          case 3: await requestMakeup(as(who, 'STUDENT', now), { examId: s.midterm, reason: 'x' }); break
          case 4: { const q = e.requests.find((x) => !x.decision); if (q) await rejectRequest(ctx, { requestId: q.id, note: '' }); break }
          case 5: { const seen = await settings(s.midterm); await force((confirmed) => updateExam(ctx, { examId: s.midterm, seen, wanted: { ...seen, endsAt }, confirmed })); break }
          case 6: await force((confirmed) => cancelExam(ctx, { examId: s.midterm, confirmed })); break
          case 7: case 8: await restoreExam(ctx, { examId: s.midterm }); await publishExam(ctx, { examId: s.midterm }); break
          default:
        }
      }
    }
    console.log(`${checks} checks, ${later} of them where only the memory keeps the exam released`)
  }, 300_000)
})
