import { expect, it } from 'vitest'
import { endWithdrawn } from '@/lib/db/queries/exam-attempts'
import { startAttempt } from '@/lib/exams/attempts'
import { saved } from '../academics/world'
import { newMakeup, published, school } from '../exams/world'
import { admin, answersOf, at, attempt, begin, changeExam, newTimes, student } from './world'

// The clock of the server is corrected by some minutes while an exam runs. The database refuses an attempt that ends before
// it started, and an end that was set before it happened. No student may lose the submission because of this

/** One student. Their attempt began at 09:20 by a clock that was 10 minutes too fast */
async function exam() {
  const s = await school(1)
  await published(s, 2)
  const [a] = s.students
  return { ...s, a, ...(await begin(a, s.midterm, at('09:20'))) }
}

it('set back behind the start: the student saves and submits', async () => {
  const x = await exam()
  const [first, second] = x.page.ids
  await x.page.save(student(x.a, at('09:12')), [x.page.choice(first, 3)])
  const end = await x.page.save(student(x.a, at('09:13')), [x.page.choice(second, 4)], { submit: true })
  expect(end).toMatchObject({ state: 'ENDED', by: 'SUBMITTED', lost: 0 })
  expect(await answersOf(x.attemptId)).toEqual({ [first]: 3, [second]: 4 })
  expect(await attempt(x.attemptId)).toMatchObject({ endKind: 'SUBMITTED', endsAt: at('09:20') })
})

it('set back behind an answer that is saved already: the student submits', async () => {
  const x = await exam()
  const [first] = x.page.ids
  await x.page.save(student(x.a, at('09:35')), [x.page.choice(first, 3)])
  expect(await x.page.save(student(x.a, at('09:26')), [], { submit: true })).toMatchObject({ state: 'ENDED', by: 'SUBMITTED' })
  expect(await attempt(x.attemptId)).toMatchObject({ endKind: 'SUBMITTED', endsAt: at('09:35') })
})

it('set back behind the start: admin changes the times, and a makeup exam starts and is withdrawn', async () => {
  const x = await exam()
  await newTimes(admin(x, '09:12'), x.midterm, { durationMinutes: 30 })
  expect((await attempt(x.attemptId)).endsAt).toEqual(at('09:50'))
  await newTimes(admin(x, '09:12'), x.midterm, { endsAt: at('09:11'), durationMinutes: 10 })
  expect((await attempt(x.attemptId)).endsAt).toEqual(at('09:20'))

  const y = await exam()
  const makeupId = await newMakeup(y, y.a, at('09:00'), at('11:00'))
  const { attemptId } = await saved(startAttempt(student(y.a, at('09:12')), { examId: y.midterm, arrivedAt: at('09:12'), intro: [] }))
  expect(await attempt(y.attemptId)).toMatchObject({ endKind: 'REPLACED', endsAt: at('09:20') })
  await changeExam(admin(y, '09:10'), y.midterm, (c) => endWithdrawn(c.tx, makeupId, c.now))
  expect(await attempt(attemptId)).toMatchObject({ endKind: 'WITHDRAWN', endsAt: at('09:12') })
})
