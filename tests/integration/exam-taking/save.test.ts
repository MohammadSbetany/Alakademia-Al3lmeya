import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { endWithdrawn } from '@/lib/db/queries/exam-attempts'
import { openAttempt } from '@/lib/exams/attempts'
import { codes, entriesOf, saved } from '../academics/world'
import { as, newMakeup, newQuestion, published, putIn, school } from '../exams/world'
import {
  addedByMistake, admin, answersOf, at, attempt, begin, changeExam, correct, keyOf, leaves, newTimes, openPage, running, student,
} from './world'

/** A published exam, one student, and their attempt from 09:00 to 10:00 on an open page */
async function exam(questions = 3) {
  const s = await school(2)
  await published(s, questions)
  const [a, b] = s.students
  return { ...s, a, b, ...(await begin(a, s.midterm, at('09:00'))) }
}

/** 7.9: 24 hours after the exam, which ends at 12:00 */
const resultFrom = '2026-11-11T12:00:00.000Z'

describe('the page (4.1, 6.5, 6.7)', () => {
  it('gets all questions in the order of the attempt, the saved answers and the time', async () => {
    const x = await exam()
    const [first] = x.page.ids
    await x.page.save(student(x.a, at('09:10')), [x.page.choice(first, 3)])
    const state = running(await saved(openAttempt(student(x.a, at('09:20')), { attemptId: x.attemptId, arrivedAt: at('09:19') })))
    expect(state).toMatchObject({ page: 2, left: 40 * 60_000, endsAt: at('10:00').toISOString(), answers: [[first, 3, 1, 1]] })
    expect(state.questions!.map(({ id }) => id)).toEqual((await attempt(x.attemptId)).questionOrder)
    expect(Object.keys(state.questions![0]).sort()).toEqual(['added', 'corrected', 'id', 'options', 'points', 'text'])
    expect(Object.keys(state).sort()).toEqual(['answers', 'endsAt', 'left', 'page', 'questions', 'state', 'tag'])
  })

  it('is the only one that saves and submits', async () => {
    const x = await exam()
    const now = student(x.a, at('09:10'))
    const [first, second] = x.page.ids
    const offline = [x.page.choice(first, 3), x.page.choice(second, 3)]
    const two = await openPage(now, x.attemptId)
    expect(await x.page.save(now, offline)).toEqual({ state: 'OTHER_PAGE' })
    expect(await x.page.save(now, [], { submit: true })).toEqual({ state: 'OTHER_PAGE' })
    await two.save(now, [two.choice(second, 4)])
    // "المتابعة هنا" on the first device, with its choices: the saved answer is newer (6.6)
    const three = await openPage(now, x.attemptId)
    expect(await three.save(now, offline)).toMatchObject({ state: 'RUNNING', newer: [[second, 4, 2, 1]] })
    expect(await answersOf(x.attemptId)).toEqual({ [first]: 3, [second]: 4 })
  })
})

describe('saving', () => {
  it('a choice of a later page is newer, whatever the place of both on their page is (6.6)', async () => {
    const x = await exam()
    const [first] = x.page.ids
    const now = student(x.a, at('09:10'))
    const old = [x.page.choice(first, 1), x.page.choice(first, 2)] // Places 1 and 2 of page 1, still on the first device
    const two = await openPage(now, x.attemptId)
    const newest = two.choice(first, 4) // Place 1 of page 2
    await two.save(now, [newest])
    const three = await openPage(now, x.attemptId)
    for (const choice of old) expect(await three.save(now, [choice])).toMatchObject({ newer: [newest] })
    await three.save(now, [], { submit: true })
    // After the end nothing is lost, because the newer choice is saved
    for (const choice of old) expect(await three.save(now, [choice])).toMatchObject({ state: 'ENDED', lost: 0 })
    expect(await answersOf(x.attemptId)).toEqual({ [first]: 4 })
  })

  it('keeps the last choice in whatever order the requests arrive (5.4, 5.5)', async () => {
    const x = await exam()
    const [first] = x.page.ids
    const [older, newer] = [x.page.choice(first, 1), x.page.choice(first, 2)]
    expect(await x.page.save(student(x.a, at('09:05')), [newer])).not.toHaveProperty('newer')
    const row = await db.examAnswer.findFirstOrThrow({ where: { attemptId: x.attemptId } })
    expect(row).toMatchObject({ optionKey: 2, savedAt: at('09:05') })
    expect(await x.page.save(student(x.a, at('09:06')), [older])).toMatchObject({ newer: [newer] })
    expect(await x.page.save(student(x.a, at('09:07')), [newer])).not.toHaveProperty('newer') // Sent again
    expect(await db.examAnswer.findFirstOrThrow({ where: { attemptId: x.attemptId } })).toEqual(row)
    await x.page.save(student(x.a, at('09:08')), [x.page.choice(first, 1)])
    expect(await answersOf(x.attemptId)).toEqual({ [first]: 1 })
  })

  it('saves nothing with a question of another exam or a page that does not exist (5.6)', async () => {
    const [x, other] = [await exam(), await exam()]
    const now = student(x.a, at('09:05'))
    const good = x.page.choice(x.page.ids[0], 1)
    const dropped = await putIn(x.midterm, await newQuestion(x), { state: 'DROPPED' })
    for (const wrong of [other.page.ids[0], randomUUID(), dropped]) {
      expect(codes(await x.page.send(now, [good, x.page.choice(wrong, 1)]))).toBe('auth.actionForbidden')
    }
    expect(codes(await x.page.send(now, [good, [x.page.ids[1], 1, 2, 1]]))).toBe('auth.actionForbidden')
    expect(await answersOf(x.attemptId)).toEqual({})
  })

  it('writes no audit entry, and no points in the answer', async () => {
    const x = await exam()
    const { data, entries } = await entriesOf(() => x.page.save(student(x.a, at('09:05')), [x.page.choice(x.page.ids[0], 1)]))
    expect(entries).toEqual([])
    expect(data).toEqual({ state: 'RUNNING', left: 55 * 60_000, endsAt: at('10:00').toISOString(), tag: x.page.tag })
  })
})

describe('the end (3.2, 3.5, 3.6)', () => {
  it('is exact to the millisecond, by the arrival and not by the wait for the database', async () => {
    const x = await exam()
    const [first, second, third] = x.page.ids
    const ms = (n: number) => new Date(at('10:00').getTime() + n)
    expect(await x.page.save(student(x.a, ms(-1)), [x.page.choice(first, 2)])).toMatchObject({ state: 'RUNNING', left: 1 })
    const waited = await x.page.save(student(x.a, ms(3000)), [x.page.choice(second, 3)], { arrivedAt: ms(-1) })
    expect(waited).toMatchObject({ state: 'RUNNING', left: 0 })
    const ended = { state: 'ENDED', by: 'TIME', at: at('10:00').toISOString(), resultFrom }
    const late = [x.page.choice(first, 4), x.page.choice(third, 1)]
    expect(await x.page.save(student(x.a, ms(0)), late)).toEqual({ ...ended, lost: 2 })
    expect(await x.page.save(student(x.a, ms(5)), late, { submit: true })).toEqual({ ...ended, lost: 2 })
    expect(await answersOf(x.attemptId)).toEqual({ [first]: 2, [second]: 3 })
    const opened = await openAttempt(student(x.a, ms(5)), { attemptId: x.attemptId, arrivedAt: ms(5) })
    expect(opened).toEqual({ success: true, data: { ...ended, lost: 0 } }) // No question, no answer (7.8)
    expect(await attempt(x.attemptId)).toMatchObject({ endKind: null, endsAt: at('10:00'), pageNumber: 1 })
  })

  it('a submission saves the last choices, and is confirmed again (7.3, 7.5)', async () => {
    const x = await exam()
    const [first, second] = x.page.ids
    const last = x.page.choice(first, 2)
    const { data, entries } = await entriesOf(() => x.page.save(student(x.a, at('09:05')), [last], { submit: true }))
    const confirmed = { state: 'ENDED', by: 'SUBMITTED', at: at('09:05').toISOString(), lost: 0, resultFrom }
    expect(data).toEqual(confirmed)
    const details = { attemptId: x.attemptId, examId: x.midterm, offeringId: x.offeringId }
    expect(entries).toEqual([{ userId: x.a, action: 'exam_attempt_submitted', details }])
    const again = await entriesOf(() => x.page.save(student(x.a, at('09:06')), [last], { submit: true }))
    expect(again).toEqual({ data: confirmed, entries: [] })
    // Arrived before the submission, but was slower
    const slow = await x.page.save(student(x.a, at('09:06')), [x.page.choice(second, 1)], { arrivedAt: at('09:04') })
    expect(slow).toEqual({ ...confirmed, lost: 1 })
    expect(await answersOf(x.attemptId)).toEqual({ [first]: 2 })
  })

  it('no saved answer is after the end, also when a save overtook the submission', async () => {
    const x = await exam()
    await x.page.save(student(x.a, at('09:06')), [x.page.choice(x.page.ids[0], 2)])
    const sent = await x.page.save(student(x.a, at('09:07')), [], { submit: true, arrivedAt: at('09:05') })
    expect(sent).toMatchObject({ by: 'SUBMITTED', at: at('09:06').toISOString() })
  })

  it('a submission without its entry is not saved (16.1)', async () => {
    const x = await exam()
    const broken = { ...student(x.a, at('09:05')), ipAddress: '\0' }
    await expect(x.page.send(broken, [x.page.choice(x.page.ids[0], 1)], { submit: true })).rejects.toThrow()
    expect(await answersOf(x.attemptId)).toEqual({})
    expect((await attempt(x.attemptId)).endKind).toBeNull()
  })
})

describe('who may use an attempt (14.1, 14.3)', () => {
  it('only its student: everybody else gets the answer of an unknown ID', async () => {
    const x = await exam()
    const choices = [x.page.choice(x.page.ids[0], 1)]
    const forbidden = { success: false, error: 'auth.forbidden', field: undefined }
    const b = student(x.b, at('09:05'))
    expect(await x.page.send(b, choices, { submit: true })).toEqual(forbidden)
    expect(await openAttempt(b, { attemptId: x.attemptId, arrivedAt: at('09:05') })).toEqual(forbidden)
    expect(await openAttempt(b, { attemptId: randomUUID(), arrivedAt: at('09:05') })).toEqual(forbidden)
    for (const [id, role] of [[x.teacher, 'TEACHER'], [x.admin, 'ADMIN']] as const) {
      expect(codes(await x.page.send(as(id, role, at('09:05')), choices))).toBe('auth.actionForbidden')
      expect(codes(await openAttempt(as(id, role, at('09:05')), { attemptId: x.attemptId, arrivedAt: at('09:05') }))).toBe('auth.actionForbidden')
    }
    expect(await attempt(x.attemptId)).toMatchObject({ endKind: null, pageNumber: 1 })
    expect(await answersOf(x.attemptId)).toEqual({})
  })

  it('goes on after leaving, but not after "added by mistake" (8.8, 8.9)', async () => {
    const x = await exam()
    const now = student(x.a, at('09:05'))
    await leaves(x.a, '2026-11-09')
    expect((await x.page.save(now, [x.page.choice(x.page.ids[0], 1)])).state).toBe('RUNNING')
    await addedByMistake(x.a)
    expect(codes(await x.page.send(now, [], { submit: true }))).toBe('auth.forbidden')
    expect(codes(await openAttempt(now, { attemptId: x.attemptId, arrivedAt: at('09:05') }))).toBe('auth.forbidden')
    expect(await answersOf(x.attemptId)).toEqual({ [x.page.ids[0]]: 1 }) // Kept for admin
  })

  it('stops while the account is deactivated, and goes on when it is back in time (8.10)', async () => {
    const x = await exam()
    const deactivated = (deactivatedAt: Date | null) => db.user.update({ where: { id: x.a }, data: { deactivatedAt } })
    await deactivated(at('09:05'))
    expect(codes(await x.page.send(student(x.a, at('09:06')), []))).toBe('auth.actionForbidden')
    await deactivated(null)
    expect(await x.page.save(student(x.a, at('09:30')), [])).toMatchObject({ state: 'RUNNING', left: 30 * 60_000 })
  })
})

describe('a change of the time (3.7, 3.8)', () => {
  it('moves the running attempts, and never opens an ended one again', async () => {
    const x = await exam()
    const done = await begin(x.b, x.midterm, at('09:00'))
    await done.page.save(student(x.b, at('09:10')), [], { submit: true })
    await newTimes(admin(x, '09:20'), x.midterm, { durationMinutes: 90 })
    expect(await x.page.save(student(x.a, at('09:21')), [])).toMatchObject({ endsAt: at('10:30').toISOString() })
    await x.page.save(student(x.a, at('09:25')), [x.page.choice(x.page.ids[0], 1)])
    await newTimes(admin(x, '09:30'), x.midterm, { durationMinutes: 20 }) // At 09:30, so its time is over
    const ended = { state: 'ENDED', by: 'TIME', at: at('09:30').toISOString(), lost: 1, resultFrom }
    expect(await x.page.save(student(x.a, at('09:31')), [x.page.choice(x.page.ids[1], 1)])).toEqual(ended)
    // Arrived before the change
    const waited = await x.page.save(student(x.a, at('09:31')), [x.page.choice(x.page.ids[2], 1)], { arrivedAt: at('09:29') })
    expect(waited.state).toBe('RUNNING')
    await newTimes(admin(x, '09:40'), x.midterm, { durationMinutes: 180 })
    expect((await attempt(x.attemptId)).endsAt).toEqual(at('09:30'))
    expect((await attempt(done.attemptId)).endsAt).toEqual(at('09:10'))
  })

  it('a cancelled exam takes no answer, and its time goes on (8.7)', async () => {
    const x = await exam()
    const cancel = (cancelledAt: Date | null) => db.exam.update({ where: { id: x.midterm }, data: { cancelledAt } })
    const [first] = x.page.ids
    await cancel(at('09:10'))
    for (const submit of [false, true]) {
      expect(await x.page.save(student(x.a, at('09:11')), [x.page.choice(first, 1)], { submit })).toEqual({ state: 'CANCELLED' })
    }
    await cancel(null)
    expect(await x.page.save(student(x.a, at('09:31')), [x.page.choice(first, 2)])).toMatchObject({ left: 29 * 60_000 })
    expect(await answersOf(x.attemptId)).toEqual({ [first]: 2 })
  })

  it('a cancelled exam gives a page that is opened now no questions, and the open page stays the one in use (8.7)', async () => {
    const x = await exam()
    await db.exam.update({ where: { id: x.midterm }, data: { cancelledAt: at('09:10') } })
    const opened = await saved(openAttempt(student(x.a, at('09:11')), { attemptId: x.attemptId, arrivedAt: at('09:11') }))
    expect(opened).toEqual({ state: 'CANCELLED' })
    expect((await attempt(x.attemptId)).pageNumber).toBe(1)
  })

  it('a withdrawn makeup exam ends its running attempt only (9.5)', async () => {
    const x = await exam()
    const makeupId = await newMakeup(x, x.a, at('09:10'), at('11:00'))
    const y = await begin(x.a, x.midterm, at('09:10'))
    expect(await x.page.save(student(x.a, at('09:11')), [])).toMatchObject({ state: 'ENDED', by: 'REPLACED' })
    const withdraw = (time: string) => changeExam(admin(x, time), x.midterm, (c) => endWithdrawn(c.tx, makeupId, c.now))
    await withdraw('09:20')
    expect(await y.page.save(student(x.a, at('09:21')), [])).toMatchObject({ state: 'ENDED', by: 'WITHDRAWN', at: at('09:20').toISOString() })
    await withdraw('09:25')
    expect((await attempt(y.attemptId)).endsAt).toEqual(at('09:20'))
  })
})

describe('the moment of the results (7.9)', () => {
  it('follows a change of the end during the attempt, and never shows the makeup exam of another student', async () => {
    const x = await exam()
    await newTimes(admin(x, '09:10'), x.midterm, { endsAt: at('15:00') })
    await newMakeup(x, x.b, new Date('2026-11-20T09:00:00Z'), new Date('2026-11-20T10:00:00Z'))
    const later = '2026-11-11T15:00:00.000Z'
    expect(await x.page.save(student(x.a, at('09:20')), [], { submit: true })).toMatchObject({ by: 'SUBMITTED', resultFrom: later })
    expect(await x.page.save(student(x.a, at('09:21')), [])).toMatchObject({ by: 'SUBMITTED', resultFrom: later })
    // It has passed, and the results still wait: no date and no reason
    const passed = student(x.a, new Date('2026-11-12T09:00:00Z'))
    expect(await x.page.save(passed, [])).toMatchObject({ by: 'SUBMITTED', resultFrom: null })
  })
})

describe('a change of the content (8.1 to 8.5)', () => {
  it('reaches the page with the next answer, and a new correct answer never does', async () => {
    const x = await exam()
    const [first, second] = x.page.ids
    const look = async (time: string, seen = x.page.tag) => running(await x.page.save(student(x.a, at(time)), [], { seen }))
    await x.page.save(student(x.a, at('09:01')), [x.page.choice(second, 2)])
    const update = (data: Parameters<typeof db.examQuestion.update>[0]['data'], id = second) => db.examQuestion.update({ where: { id }, data })

    // Only the correct answer and the difficulty: a new version, and no sign of it on the page (8.5)
    const before = await look('09:05')
    const { correctKey } = await keyOf(second)
    await correct(second, at('09:04'), { correctKey: (correctKey % 4) + 1, difficulty: 'HARD' })
    expect(await look('09:05')).toEqual(before)
    expect(before).not.toHaveProperty('questions')

    // A text (8.2)
    await correct(second, at('09:06'), { text: 'نص مصحح' })
    const corrected = await look('09:07')
    expect(corrected.tag).not.toBe(x.page.tag)
    expect(corrected.questions!.map((q) => q.corrected)).toEqual([false, true, false])
    expect(corrected.questions![1].text).toBe('نص مصحح')
    expect(await look('09:07', corrected.tag)).not.toHaveProperty('questions')

    // Removed: the others are saved, its answer stays for its return (5.6, 8.3)
    await update({ state: 'REMOVED' })
    const both = [x.page.choice(second, 4), x.page.choice(first, 1)]
    const removed = running(await x.page.save(student(x.a, at('09:08')), both, { seen: corrected.tag }))
    expect(removed.questions!.map(({ id }) => id)).toEqual([first, x.page.ids[2]])
    expect(await answersOf(x.attemptId)).toEqual({ [first]: 1, [second]: 2 })
    await update({ state: 'IN' })
    const back = await look('09:09')
    expect([back.tag, back.questions!.map(({ id }) => id)]).toEqual([corrected.tag, x.page.ids])

    // Added: the last one, also when it stands first in the exam (8.4)
    const added = await putIn(x.midterm, await newQuestion(x))
    await update({ position: 0, addedAt: at('09:10') }, added)
    const more = await look('09:11')
    expect(more.questions!.map((q) => [q.id, q.added])).toEqual([...x.page.ids.map((id) => [id, false]), [added, true]])
    await x.page.save(student(x.a, at('09:12')), [x.page.choice(added, 1)])
    expect(await answersOf(x.attemptId)).toHaveProperty(added, 1)
  })

  it('leaves the order as it was at the start, also after a new setting (4.7)', async () => {
    const x = await exam(8)
    await db.exam.update({ where: { id: x.midterm }, data: { shuffleQuestions: true, shuffleOptions: true } })
    const y = await begin(x.b, x.midterm, at('09:10'))
    expect(y.page.questions.map(({ id }) => id)).not.toEqual(x.page.ids)
    await db.exam.update({ where: { id: x.midterm }, data: { shuffleQuestions: false, shuffleOptions: false } })
    expect((await openPage(student(x.b, at('09:20')), y.attemptId)).questions).toEqual(y.page.questions)
    expect((await openPage(student(x.a, at('09:20')), x.attemptId)).questions).toEqual(x.page.questions)
  })
})
