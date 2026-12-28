import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { ChangeContext } from '@/lib/academics'
import type { IntroAnswerInput } from '@/lib/exams/intro-answers'
import { startAttempt } from '@/lib/exams/attempts'
import { db } from '@/lib/db'
import { codes, entriesOf, saved } from '../academics/world'
import { as, newMakeup, published, publish, school, T, type School } from '../exams/world'
import { addedByMistake, at, enrollmentOf, leaves, newAttempt, newIntro, submitted } from './world'

const start = (studentId: string, examId: string, now: Date, intro: IntroAnswerInput[] = [], arrivedAt = now) =>
  startAttempt(as(studentId, 'STUDENT', now), { examId, arrivedAt, intro })
const attemptOf = (studentId: string) => db.examAttempt.findMany({ where: { studentId }, orderBy: { startedAt: 'asc' } })

/** A published exam with one or more students */
async function exam(students = 1, questions = 3): Promise<School & { a: string }> {
  const s = await school(students)
  await published(s, questions)
  return { ...s, a: s.students[0] }
}

describe('a start (2.1 to 2.8)', () => {
  it('saves the attempt with its deadline, its enrollment and one entry', async () => {
    const s = await exam()
    const { data: { attemptId }, entries } = await entriesOf(() => saved(start(s.a, s.midterm, at('09:10'))))
    const order = (await db.examQuestion.findMany({ where: { examId: s.midterm }, orderBy: { position: 'asc' } })).map(({ id }) => id)
    expect(await attemptOf(s.a)).toEqual([{
      id: attemptId, examId: s.midterm, studentId: s.a, makeupId: null, enrollmentId: (await enrollmentOf(s, s.a)).id,
      startedAt: at('09:10'), endsAt: at('10:10'), endsSetAt: at('09:10'), endKind: null,
      questionOrder: order, optionSeed: null, pageNumber: 0,
    }])
    expect(entries).toEqual([{
      userId: s.a, action: 'exam_attempt_started', details: { attemptId, examId: s.midterm, offeringId: s.offeringId },
    }])
    expect(await saved(start(s.a, s.midterm, at('09:50')))).toEqual({ attemptId }) // Sent again (2.7, 2.8)
    expect(await attemptOf(s.a)).toHaveLength(1)
  })

  it('ends at the end of the period when that is earlier (10.9, example 9)', async () => {
    const s = await exam()
    await saved(start(s.a, s.midterm, at('11:30')))
    expect((await attemptOf(s.a))[0].endsAt).toEqual(at('12:00'))
  })

  it('is refused with the text of 2.5, and creates nothing', async () => {
    const s = await exam(4)
    const [a, b, c, left] = s.students
    const early = await start(a, s.midterm, at('08:59'))
    expect(early).toMatchObject({ error: 'examTaking.notStarted', params: { date: expect.stringContaining('2026'), time: expect.stringContaining('11:00') } })
    // Arrived before the start, and waited for a lock until after it
    expect(codes(await start(a, s.midterm, at('09:01'), [], at('08:59')))).toBe('examTaking.notStarted')
    expect(codes(await start(a, s.midterm, at('09:00'), [], new Date(at('09:00').getTime() - 1)))).toBe('examTaking.notStarted')
    // Arrived before the end, and waited over it: an attempt of 0 seconds would help nobody
    expect(codes(await start(a, s.midterm, at('12:00'), [], at('11:59')))).toBe('examTaking.over')
    await leaves(left, '2026-11-10')
    expect(codes(await start(left, s.midterm, at('09:30')))).toBe('examTaking.over') // 8.8
    expect(await attemptOf(a)).toEqual([])
    await submitted(await newAttempt(s.midterm, b), at('09:20'))
    expect(codes(await start(b, s.midterm, at('09:30')))).toBe('examTaking.alreadySent')
    await newAttempt(s.midterm, c)
    expect(codes(await start(c, s.midterm, at('10:00')))).toBe('examTaking.attemptOver') // Its time is over
    await db.exam.update({ where: { id: s.midterm }, data: { releasedAt: at('09:00') } })
    expect(codes(await start(a, s.midterm, at('09:30')))).toBe('examTaking.over')
    expect(await db.auditLog.count({ where: { userId: { in: s.students } } })).toBe(0)
  })

  it('gives the same answer for everything that is not an own exam (14.3)', async () => {
    const [s, other] = [await exam(2), await exam()]
    const [a, wrong] = s.students
    await addedByMistake(wrong)
    const refused = [
      await start(a, other.midterm, at('09:30')), await start(a, s.final, at('09:30')),
      await start(a, randomUUID(), at('09:30')), await start(wrong, s.midterm, at('09:30')),
    ]
    await db.exam.update({ where: { id: s.midterm }, data: { cancelledAt: at('09:00') } })
    refused.push(await start(a, s.midterm, at('09:30')))
    for (const answer of refused) expect(answer).toEqual({ success: false, error: 'auth.forbidden', field: undefined })
  })

  it('is only for students (14.1)', async () => {
    const s = await exam()
    for (const [id, role] of [[s.admin, 'ADMIN'], [s.teacher, 'TEACHER']] as const) {
      expect(codes(await startAttempt(as(id, role, at('09:30')), { examId: s.midterm, arrivedAt: at('09:30'), intro: [] }))).toBe('auth.actionForbidden')
    }
    expect(await db.examAttempt.count({ where: { examId: s.midterm } })).toBe(0)
  })

  it('saves nothing when its entry cannot be saved (16.1)', async () => {
    const s = await exam()
    const broken: ChangeContext = { ...as(s.a, 'STUDENT', at('09:00')), ipAddress: '\0' }
    await expect(startAttempt(broken, { examId: s.midterm, arrivedAt: at('09:00'), intro: [] })).rejects.toThrow()
    expect(await attemptOf(s.a)).toEqual([])
  })

  it('shuffles for each attempt again (4.6, 9.7)', async () => {
    const s = await exam(2, 12)
    await db.exam.update({ where: { id: s.midterm }, data: { shuffleQuestions: true, shuffleOptions: true } })
    for (const student of s.students) await saved(start(student, s.midterm, at('09:00')))
    await newMakeup(s, s.a, at('09:05'), at('11:00'))
    await saved(start(s.a, s.midterm, at('09:05')))
    const all = await db.examAttempt.findMany({ where: { examId: s.midterm } })
    expect(new Set(all.map((x) => x.questionOrder.join())).size).toBe(3)
    expect(new Set(all.map((x) => x.optionSeed)).size).toBe(3)
    expect(new Set(all.map((x) => x.questionOrder.toSorted().join())).size).toBe(1)
  })
})

describe('the start of a makeup exam (9.1 to 9.3)', () => {
  it('ends the running first attempt, and is the only one that can start', async () => {
    const s = await exam()
    const first = await newAttempt(s.midterm, s.a)
    const makeupId = await newMakeup(s, s.a, at('09:20'), at('09:50'))
    expect(codes(await start(s.a, s.midterm, at('09:10')))).toBe('examTaking.notStarted')
    const { data: { attemptId }, entries } = await entriesOf(() => saved(start(s.a, s.midterm, at('09:30'))))
    expect(await attemptOf(s.a)).toMatchObject([
      { id: first, endsAt: at('09:30'), endsSetAt: at('09:30'), endKind: 'REPLACED' },
      { id: attemptId, makeupId, startedAt: at('09:30'), endsAt: at('09:50'), endKind: null },
    ])
    const details = { attemptId, examId: s.midterm, offeringId: s.offeringId, makeupId, endedAttemptId: first }
    expect(entries).toEqual([{ userId: s.a, action: 'exam_attempt_started', details }])
    expect(codes(await start(s.a, s.midterm, at('09:50')))).toBe('examTaking.attemptOver')
  })

  it('leaves an ended first attempt as it is, also without an open enrollment and after the release', async () => {
    const s = await exam()
    await submitted(await newAttempt(s.midterm, s.a), at('09:20'))
    await leaves(s.a, '2026-11-11')
    await db.exam.update({ where: { id: s.midterm }, data: { releasedAt: T('11-11T12:00') } })
    await newMakeup(s, s.a, T('11-13T09:00'), T('11-13T12:00'))
    await saved(start(s.a, s.midterm, T('11-13T09:00')))
    expect(await attemptOf(s.a)).toMatchObject([
      { endsAt: at('09:20'), endKind: 'SUBMITTED' }, { enrollmentId: (await enrollmentOf(s, s.a)).id, endsAt: T('11-13T10:00') },
    ])
  })
})

describe('the questions before the exam (Requirement 18)', () => {
  it('are checked on the server, and saved with the start', async () => {
    const s = await exam()
    const open = await newIntro(s.midterm, 1)
    const boxes = await newIntro(s.midterm, 2, { type: 'CHECKBOXES', boxes: ['نعم', 'قرأت'] })
    const free = await newIntro(s.midterm, 3, { required: false })
    await newIntro(s.midterm, 1, { retiredAt: at('08:00') })
    const go = (text: string, picked: number[]) => start(s.a, s.midterm, at('09:00'), [
      { id: open, text, boxes: [] }, { id: boxes, text: null, boxes: picked }, { id: free, text: '', boxes: [] },
    ])
    const refused = [{ id: open, error: 'examIntroAnswers.missing' }, { id: boxes, error: 'examIntroAnswers.missing' }]
    expect(await go(' ', [])).toMatchObject({ error: 'examIntroAnswers.missing', refused })
    expect(codes(await go('ا'.repeat(1001), [0]))).toBe('examIntroAnswers.tooLong')
    expect(codes(await go('x', [2]))).toBe('academics.staleData')
    expect(codes(await start(s.a, s.midterm, at('09:00')))).toBe('academics.staleData') // A direct request without them (18.5)
    expect(await attemptOf(s.a)).toEqual([])

    const { attemptId } = await saved(go(' جواب <b> ', [1, 0]))
    const answers = await db.examIntroAnswer.findMany({ where: { attemptId } })
    expect(answers).toHaveLength(2)
    expect(answers).toEqual(expect.arrayContaining([
      { attemptId, questionId: open, text: 'جواب <b>', boxes: [] }, { attemptId, questionId: boxes, text: null, boxes: [0, 1] },
    ]))
    expect(JSON.stringify(await db.auditLog.findMany({ where: { userId: s.a } }))).not.toContain('جواب') // 18.9
    // Never asked again while it runs, whatever the request contains (18.7)
    expect(await saved(start(s.a, s.midterm, at('09:10')))).toEqual({ attemptId })
  })

  it('are not used to tell a student about the exam of others, or before the start', async () => {
    const [s, other] = [await exam(), await exam()]
    await newIntro(other.midterm, 1)
    expect(codes(await start(s.a, other.midterm, at('09:30')))).toBe('auth.forbidden')
    await publish(s.final, { startsAt: T('12-10T09:00'), endsAt: T('12-10T12:00') })
    await newIntro(s.final, 1)
    expect(codes(await start(s.a, s.final, at('09:30')))).toBe('examTaking.notStarted')
  })
})
