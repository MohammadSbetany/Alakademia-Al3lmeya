import { describe, expect, it } from 'vitest'
import type { ChangeContext } from '@/lib/academics'
import { db } from '@/lib/db'
import { resultsVisible } from '@/lib/db/queries/exam-release'
import { giveMakeups, updateExam } from '@/lib/exams'
import { requestMakeup } from '@/lib/exams/request-makeup'
import { as, newMakeup, newQuestion, publish, putIn, result, school, T, type School } from '../exams/world'
import { duringTheWait } from '../setup/locks'

// A change of an exam reads the clock once and can take seconds. When the results come out in this time, a student may have
// seen them: such a change must not take them back without W30, as the same change one second later could not (12.1, 12.3)

const RELEASE = T('11-11T12:00')
const BEFORE = new Date(RELEASE.getTime() - 1)

type Run = (ctx: (id: string, role: 'ADMIN' | 'STUDENT') => ChangeContext, s: School) => Promise<unknown>
const settings = async (id: string) => {
  const { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions } = await db.exam.findUniqueOrThrow({ where: { id } })
  return { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions }
}
const later = { startsAt: T('11-20T09:00'), endsAt: T('11-20T12:00') }

const cases: [string, string, Run][] = [
  ['a later end', 'W30', async (ctx, s) => {
    const seen = await settings(s.midterm)
    return updateExam(ctx(s.admin, 'ADMIN'), { examId: s.midterm, seen, wanted: { ...seen, endsAt: T('11-13T12:00') }, confirmed: [] })
  }],
  ['a makeup exam', 'W30', (ctx, s) =>
    giveMakeups(ctx(s.admin, 'ADMIN'), { examId: s.midterm, studentIds: [s.students[0]], ...later, confirmed: [] })],
  ['a request of a student', 'makeups.tooLate', (ctx, s) =>
    requestMakeup(ctx(s.students[0], 'STUDENT'), { examId: s.midterm, reason: 'كنت مريضًا' })],
]

/** This many readings of the clock are before the release, and all later ones at it */
function clockThatPasses(readings: number) {
  let last = BEFORE
  let left = readings
  const clock = () => (last = left-- > 0 ? BEFORE : RELEASE)
  return { clock, last: () => last }
}

describe('the results come out while a change of the exam is running', () => {
  it.each(cases)('%s', async (_name, refusal, run) => {
    const outcomes = []
    for (let readings = 1; readings <= 6; readings++) {
      const s = await school(2)
      await publish(s.midterm)
      await putIn(s.midterm, await newQuestion(s))
      const { clock, last } = clockThatPasses(readings)
      const answer = result((await run((id, role) => ({ ...as(id, role, BEFORE), clock }), s)) as never)
      // At the release every other student sees the results, except when the change was over before
      const visible = await resultsVisible(db, s.midterm, s.students[1], RELEASE)
      expect({ readings, answer, visible }).toEqual(
        last() < RELEASE ? { readings, answer: 'saved', visible: false } : { readings, answer: expect.stringContaining(refusal), visible: true }
      )
      outcomes.push(answer === 'saved')
    }
    expect(new Set(outcomes)).toEqual(new Set([false, true])) // Both orders happened
  })

  it('also after the last makeup exam, for a change that waited for another lock', async () => {
    const s = await school(3)
    const [first, second, other] = s.students
    await publish(s.midterm)
    await newMakeup(s, first, later.startsAt, later.endsAt)
    let now = new Date(later.endsAt.getTime() - 1)
    const input = { examId: s.midterm, studentIds: [second], startsAt: T('11-25T09:00'), endsAt: T('11-25T12:00'), confirmed: [] }
    const answer = await duringTheWait(
      (tx) => tx.$queryRaw`SELECT 1 FROM users WHERE id = ${second}::uuid FOR UPDATE`,
      () => giveMakeups({ ...as(s.admin, 'ADMIN', now), clock: () => now }, input),
      async () => {
        now = later.endsAt
        expect(await resultsVisible(db, s.midterm, other, now)).toBe(true) // The student opens the page now
      }
    )
    expect(result(answer)).toBe('W30')
    expect(await resultsVisible(db, s.midterm, other, now)).toBe(true)
    expect(await db.examMakeup.count({ where: { examId: s.midterm } })).toBe(1)
  })
})
