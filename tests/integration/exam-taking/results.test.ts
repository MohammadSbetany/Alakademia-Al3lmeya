import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { examResultsOf } from '@/lib/db/queries/exam-points'
import { examResults, studentResult } from '@/lib/db/queries/exam-results'
import { ownExam } from '@/lib/db/queries/own-exams'
import { addQuestions, cancelExam, correctQuestion, removeQuestion, setPoints, withdrawMakeup } from '@/lib/exams'
import { editQuestion } from '@/lib/question-bank'
import { insist, saved, user } from '../academics/world'
import { newMakeup, newQuestion, publish, putIn, result, school, T, type School } from '../exams/world'
import { addedByMistake, admin, at, begin, leaves, option, student } from './world'

// The nine examples of 10.9 (the ninth is the deadline, in start.test.ts), and who sees them when

const RELEASED = T('11-12T09:00')

/** Questions with 1, 2 and 2.5 points */
async function exam(students = 2) {
  const s = await school(students)
  const questions: string[] = []
  for (const points of [1, 2, 2.5]) questions.push(await putIn(s.midterm, await newQuestion(s), { points }))
  await publish(s.midterm)
  return { ...s, questions, a: s.students[0], b: s.students[1] }
}
type Exam = Awaited<ReturnType<typeof exam>>
type Changed = Parameters<typeof insist>[0]
const confirmed = (run: (list: string[]) => ReturnType<typeof removeQuestion>) => saved(insist(run))

/** Starts, answers these questions right or wrong, and submits */
async function takes(x: Exam, studentId: string, right: boolean[], time = '09:00', end = '09:30') {
  const { page, attemptId } = await begin(studentId, x.midterm, at(time))
  const choices = await Promise.all(right.map(async (r, i) => page.choice(x.questions[i], await option(x.questions[i], r))))
  await page.save(student(studentId, at(end)), choices, { submit: true })
  return attemptId
}
const of = async (x: Pick<School, 'midterm'>, studentId: string, now = RELEASED) => (await examResults(db, [x.midterm], [studentId], now))[0]
/** "3.5 of 5.5", or the kind */
const shown = async (x: Exam, studentId = x.a, now = RELEASED) => {
  const { kind, points, total } = await of(x, studentId, now)
  return kind === 'RESULT' ? `${points} of ${total}` : `${kind} ${points} ${total}`
}

describe('the examples of 10.9', () => {
  it('1 to 4: the sum of now, after removing, correcting and adding, without changing an answer', async () => {
    const examples: [string, string, (x: Exam) => Promise<unknown>][] = [
      ['1', '3.5 of 5.5', async () => {}],
      ['2', '3.5 of 3.5', (x) => confirmed((list) =>
        removeQuestion(admin(x, '09:40'), { examId: x.midterm, examQuestionId: x.questions[1], take: true, confirmed: list }))],
      ['3', '5.5 of 5.5', async (x) => {
        const row = await db.examQuestion.findUniqueOrThrow({ where: { id: x.questions[1] }, include: { questionVersion: true } })
        const { text, options, optionKeys } = row.questionVersion
        const correct = optionKeys.indexOf(await option(x.questions[1], false))
        const fix = (list: string[]) => correctQuestion(admin(x, '09:40'), {
          examId: x.midterm, examQuestionId: row.id, seenVersion: 1, bankVersion: null, addAnyway: true, confirmed: list,
          content: { text, options, correct, difficulty: 'MEDIUM' },
        })
        await saved(insist(fix as Changed))
      }],
      ['4', '3.5 of 6.5', async (x) => {
        const id = await newQuestion(x)
        await saved(insist((list) => addQuestions(admin(x, '09:40'), { examId: x.midterm, questionIds: [id], confirmed: list })))
      }],
      ['new points', '7.25 of 9.25', (x) => confirmed((list) =>
        setPoints(admin(x, '09:40'), { examId: x.midterm, seen: { [x.questions[2]]: '2.5' }, points: '6.25', confirmed: list }))],
    ]
    for (const [name, expected, change] of examples) {
      const x = await exam()
      const attemptId = await takes(x, x.a, [true, false, true])
      const answers = await db.examAnswer.findMany({ where: { attemptId } })
      await change(x)
      expect([name, await shown(x)]).toEqual([name, expected])
      expect(await db.examAnswer.findMany({ where: { attemptId } })).toEqual(answers)
    }
  })

  it('a removed question takes its points away, also from a student who had it right', async () => {
    const x = await exam()
    await takes(x, x.a, [true, false, true])
    await confirmed((list) =>
      removeQuestion(admin(x, '09:40'), { examId: x.midterm, examQuestionId: x.questions[2], take: true, confirmed: list }))
    expect(await shown(x)).toBe('1 of 3')
  })

  it('another correct answer in the bank changes no points: the exam keeps its own version (5)', async () => {
    const x = await exam()
    await takes(x, x.a, [true, false, true])
    const { questionId, questionVersion } = await db.examQuestion.findUniqueOrThrow({
      where: { id: x.questions[0] }, include: { questionVersion: true },
    })
    const { text, options, optionKeys } = questionVersion
    const correct = optionKeys.indexOf(await option(x.questions[0], false))
    const edited = await editQuestion(admin(x, '09:40'), {
      id: questionId, seenVersion: 1, addAnyway: true, content: { text, options, correct, difficulty: 'MEDIUM' },
    })
    expect(edited).toMatchObject({ success: true, data: { version: 2 } })
    expect(await shown(x)).toBe('3.5 of 5.5')
  })

  it('5 and 6: no answer is 0, no attempt is "no submission", and a running attempt has no points', async () => {
    const x = await exam()
    await begin(x.a, x.midterm, at('09:00'))
    expect(await shown(x, x.a, at('09:59'))).toBe('RUNNING null 5.5')
    expect(await shown(x, x.a, at('10:00'))).toBe('0 of 5.5')
    expect(await of(x, x.b)).toEqual({
      examId: x.midterm, studentId: x.b, kind: 'NO_SUBMISSION', attemptId: null, points: null, total: '5.5', visible: true,
    })
  })

  it('7 and 8: the makeup attempt counts, and the first one again after a withdrawal (9.4)', async () => {
    const x = await exam()
    const first = await takes(x, x.a, [true, false, true])
    const makeupId = await newMakeup(x, x.a, at('13:00'), at('15:00'))
    expect(await shown(x)).toBe('3.5 of 5.5') // Not started
    const second = await takes(x, x.a, [false, true, false], '13:00', '13:30')
    expect([await shown(x), (await of(x, x.a)).attemptId]).toEqual(['2 of 5.5', second])
    await saved(insist((list) => withdrawMakeup(admin(x, '14:00'), { makeupId, confirmed: list })))
    expect([await shown(x), (await of(x, x.a)).attemptId]).toEqual(['3.5 of 5.5', first])
  })

  it('adds decimals exactly', async () => {
    const x = await exam()
    await db.examQuestion.updateMany({ where: { examId: x.midterm }, data: { points: '0.1' } })
    await takes(x, x.a, [true, true, true])
    expect(await shown(x)).toBe('0.3 of 0.3')
  })
})

describe('many at once', () => {
  it('examResults gives every pair, and examResultsOf the same rows for a list of pairs', async () => {
    const [x, y] = [await exam(3), await exam(2)]
    await takes(x, x.a, [true, false, true])
    await takes(x, x.b, [true])
    await takes(y, y.a, [true, true, true])
    await db.exam.update({ where: { id: x.midterm }, data: { releasedAt: T('11-11T12:00') } })
    await newMakeup(x, x.b, T('11-20T09:00'), T('11-20T12:00')) // After the release, so only this student waits
    const students = [...x.students, ...y.students]
    const all = await examResults(db, [x.midterm, y.midterm, x.final], students, RELEASED)
    expect(all).toHaveLength(3 * students.length)
    const own = (r: (typeof all)[number]) => (r.examId === y.midterm ? y : x).students.includes(r.studentId)
    const wanted = all.filter(own)
    expect(wanted.map((r) => r.points).filter(Boolean).sort()).toEqual(['1', '3.5', '5.5'])
    expect(wanted.filter((r) => r.examId !== x.final && !r.visible)).toMatchObject([{ examId: x.midterm, studentId: x.b }])
    const pairs = wanted.map(({ examId, studentId }) => ({ examId, studentId })).reverse()
    expect(await examResultsOf(db, [...pairs, pairs[0]], RELEASED)).toEqual(wanted)
    expect(await examResultsOf(db, [], RELEASED)).toEqual([])
    expect(await examResultsOf(db, [{ examId: randomUUID(), studentId: x.a }], RELEASED)).toEqual([])
  })
})

describe('the result for the student (Requirement 11)', () => {
  it('comes with the release, not a millisecond before, and has nothing of the bank', async () => {
    const x = await exam()
    await takes(x, x.a, [true, false])
    const release = T('11-11T12:00')
    const early = new Date(release.getTime() - 1)
    expect(await studentResult(db, x.midterm, x.a, early)).toBeNull()
    expect((await of(x, x.a, early)).visible).toBe(false)
    const own = (await studentResult(db, x.midterm, x.a, release))!
    expect(own).toMatchObject({ points: '1', total: '5.5' })
    const [one, two, three] = await Promise.all(x.questions.map((id) => option(id, true)))
    expect(own.questions.map((q) => [q.id, q.correctKey, q.chosenKey])).toEqual(
      [[x.questions[0], one, one], [x.questions[1], two, await option(x.questions[1], false)], [x.questions[2], three, null]]
    )
    expect(Object.keys(own.questions[0]).sort()).toEqual(['chosenKey', 'correctKey', 'id', 'options', 'points', 'text'])
  })

  it('without an attempt has the questions and no points (11.3)', async () => {
    const x = await exam()
    const none = (await studentResult(db, x.midterm, x.b, RELEASED))!
    expect([none.points, none.total, none.questions.map((q) => q.chosenKey)]).toEqual([null, '5.5', [null, null, null]])
  })

  it('has the order of the attempt, and leaves removed questions out (11.2, 11.5)', async () => {
    const x = await exam()
    await publish(x.midterm, { shuffleQuestions: true, shuffleOptions: true })
    const { page } = await begin(x.a, x.midterm, at('09:00'))
    await confirmed((list) =>
      removeQuestion(admin(x, '09:40'), { examId: x.midterm, examQuestionId: page.ids[1], take: true, confirmed: list }))
    const own = (await studentResult(db, x.midterm, x.a, RELEASED))!
    const [first, , third] = page.questions
    expect(own.questions.map(({ id, options }) => ({ id, options }))).toEqual([first, third].map(({ id, options }) => ({ id, options })))
  })

  it('waits for an own makeup exam, also after submitting it and after the release (11.4)', async () => {
    const x = await exam()
    await newMakeup(x, x.a, T('11-12T09:00'), T('11-12T12:00'))
    const sees = async (id: string, time: string) => (await studentResult(db, x.midterm, id, T(time))) !== null
    expect([await sees(x.b, '11-12T11:59'), await sees(x.b, '11-12T12:00')]).toEqual([false, true])
    const { page } = await begin(x.a, x.midterm, T('11-12T09:00'))
    await page.save(student(x.a, T('11-12T09:10')), [], { submit: true })
    expect([await sees(x.a, '11-12T09:11'), await sees(x.a, '11-12T12:00')]).toEqual([false, true])
    // A second one, given after the release, hides them again, only for this student
    await db.exam.update({ where: { id: x.midterm }, data: { releasedAt: T('11-12T12:00') } })
    await newMakeup(x, x.a, T('11-14T09:00'), T('11-14T12:00'))
    expect([await sees(x.a, '11-13T09:00'), await sees(x.b, '11-13T09:00'), await sees(x.a, '11-14T12:00')]).toEqual([false, true, true])
  })

  it('only for an own exam: not for others, not after "added by mistake", not while cancelled, but after leaving (11.6)', async () => {
    const x = await exam()
    const other = await exam()
    await takes(x, x.a, [true, true, true])
    for (const id of [other.a, x.teacher, await user('STUDENT'), randomUUID()]) {
      expect(await studentResult(db, x.midterm, id, RELEASED)).toBeNull()
    }
    expect(await studentResult(db, randomUUID(), x.a, RELEASED)).toBeNull()
    await leaves(x.a, '2026-11-11')
    expect(await studentResult(db, x.midterm, x.a, RELEASED)).toMatchObject({ points: '5.5' })
    await addedByMistake(x.a)
    expect(await ownExam(db, x.a, x.midterm, RELEASED)).toBeNull()
    expect(await studentResult(db, x.midterm, x.a, RELEASED)).toBeNull()
    expect(await studentResult(db, x.midterm, x.b, RELEASED)).not.toBeNull()
    expect(result(await insist((list) => cancelExam(admin(x, '13:00'), { examId: x.midterm, confirmed: list })))).toBe('saved')
    expect(await studentResult(db, x.midterm, x.b, RELEASED)).toBeNull()
  })
})
