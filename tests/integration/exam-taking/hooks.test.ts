import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { markAddedByMistake } from '@/lib/academics/placing'
import type { Outcome } from '@/lib/academics/change'
import { db } from '@/lib/db'
import { answeredIntro, startedStudents } from '@/lib/db/queries/exam-attempts'
import {
  addNewQuestion, addQuestions, cancelExam, changeMakeup, copyQuestions, correctQuestion, moveQuestion, removeQuestion, restoreExam,
  saveIntro, setPoints, unpublishExam, updateExam, withdrawMakeup, type Settings,
} from '@/lib/exams'
import type { SaveOutcome } from '@/lib/question-bank/outcome'
import { insist, klass, member, saved, user } from '../academics/world'
import { as, content, newMakeup, newQuestion, newVersion, published, putIn, result, school, starts, T, type School } from '../exams/world'
import { admin, answersOf, at, attempt, begin, newIntro, openPage, student } from './world'

// What the operations of admin (spec 6) and "added by mistake" (spec 2) do when there are attempts

async function exam(students = 2) {
  const s = await school(students)
  await published(s, 3)
  const [a, b] = s.students
  return { ...s, a, b }
}

async function change(s: School, time: string, changes: Partial<Settings>) {
  const { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions } =
    await db.exam.findUniqueOrThrow({ where: { id: s.midterm } })
  const seen = { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions }
  await saved(insist((confirmed) =>
    updateExam(admin(s, time), { examId: s.midterm, seen, wanted: { ...seen, ...changes }, confirmed })))
}

describe('new dates and a new duration (3.7, 3.8)', () => {
  it('move the deadline of every running attempt, longer, shorter and to now, and never an ended one', async () => {
    const x = await exam()
    const [a, b] = [await begin(x.a, x.midterm, at('09:00')), await begin(x.b, x.midterm, at('09:10'))]
    const ends = async () => [(await attempt(a.attemptId)).endsAt, (await attempt(b.attemptId)).endsAt]
    await change(x, '09:20', { durationMinutes: 90 })
    expect(await ends()).toEqual([at('10:30'), at('10:40')])
    await change(x, '09:21', { endsAt: at('10:35') })
    expect(await ends()).toEqual([at('10:30'), at('10:35')])
    await change(x, '09:22', { durationMinutes: 75 })
    expect(await ends()).toEqual([at('10:15'), at('10:25')])
    // The time of the first is over with this change, the second goes on for two minutes
    await change(x, '10:08', { durationMinutes: 60 })
    expect(await ends()).toEqual([at('10:08'), at('10:10')])
    expect(await a.page.save(student(x.a, at('10:08')), [a.page.choice(a.page.ids[0], 1)])).toMatchObject({ state: 'ENDED', by: 'TIME', lost: 1 })
    await b.page.save(student(x.b, at('10:09')), [], { submit: true })
    await change(x, '10:20', { durationMinutes: 80 })
    expect(await ends()).toEqual([at('10:08'), at('10:09')])
  })

  it('a change of other settings moves nothing', async () => {
    const x = await exam()
    const { attemptId } = await begin(x.a, x.midterm, at('09:00'))
    const before = await attempt(attemptId)
    await change(x, '09:20', { shuffleQuestions: true })
    expect(await attempt(attemptId)).toEqual(before)
  })

  it('of a makeup exam move its attempt only, and withdrawing ends it only while it runs (9.5)', async () => {
    const x = await exam()
    const [forA, forB] = [await newMakeup(x, x.a, at('13:00'), at('16:00')), await newMakeup(x, x.b, at('13:00'), at('16:00'))]
    const [a, b] = [await begin(x.a, x.midterm, at('15:20')), await begin(x.b, x.midterm, at('15:20'))]
    expect((await attempt(a.attemptId)).endsAt).toEqual(at('16:00'))
    const dates = { startsAt: at('13:00'), endsAt: at('16:00') }
    await saved(insist((confirmed) =>
      changeMakeup(admin(x, '15:30'), { makeupId: forA, seen: dates, ...dates, endsAt: at('17:00'), confirmed })))
    expect([(await attempt(a.attemptId)).endsAt, (await attempt(b.attemptId)).endsAt]).toEqual([at('16:20'), at('16:00')])

    await b.page.save(student(x.b, at('15:40')), [], { submit: true })
    for (const makeupId of [forA, forB]) {
      await saved(insist((confirmed) => withdrawMakeup(admin(x, '15:50'), { makeupId, confirmed })))
    }
    expect(await attempt(a.attemptId)).toMatchObject({ endKind: 'WITHDRAWN', endsAt: at('15:50') })
    expect(await attempt(b.attemptId)).toMatchObject({ endKind: 'SUBMITTED', endsAt: at('15:40') })
  })

  it('new dates of the exam do not move the attempt of a makeup exam', async () => {
    const x = await exam()
    await newMakeup(x, x.a, at('13:00'), at('16:00'))
    const { attemptId } = await begin(x.a, x.midterm, at('15:20'))
    await change(x, '15:30', { endsAt: at('15:40') })
    expect((await attempt(attemptId)).endsAt).toEqual(at('16:00'))
  })
})

describe('a started exam', () => {
  it('is known from the first attempt, also one of a makeup exam', async () => {
    const x = await exam()
    expect(await startedStudents(db, x.midterm)).toEqual([])
    const makeupId = await newMakeup(x, x.b, at('13:00'), at('16:00'))
    await begin(x.b, x.midterm, at('13:00'))
    expect(await startedStudents(db, x.midterm)).toEqual([{ studentId: x.b, makeupId }])
    expect(await startedStudents(db, x.final)).toEqual([])
    expect(result(await unpublishExam(admin(x, '13:10'), { examId: x.midterm, confirmed: [] }))).toBe('exams.cannotUnpublish')
  })

  it('comes back published after cancelling, and the attempt goes on (8.7)', async () => {
    const x = await exam()
    const { attemptId, page } = await begin(x.a, x.midterm, at('09:00'))
    await saved(insist((confirmed) => cancelExam(admin(x, '09:10'), { examId: x.midterm, confirmed })))
    expect(await page.save(student(x.a, at('09:11')), [page.choice(page.ids[0], 1)])).toEqual({ state: 'CANCELLED' })
    await saved(restoreExam(admin(x, '09:20'), { examId: x.midterm, confirmed: [] }))
    expect(await page.save(student(x.a, at('09:21')), [page.choice(page.ids[0], 1)])).toMatchObject({ state: 'RUNNING', left: 39 * 60_000 })
    expect(await answersOf(attemptId)).toEqual({ [page.ids[0]]: 1 })
  })

  it('keeps an answered question before the exam for its answers (18.9)', async () => {
    const x = await exam()
    const [terms, room] = [await newIntro(x.midterm, 0), await newIntro(x.midterm, 1, { required: false })]
    const attemptId = await starts(x.midterm, x.a)
    await db.examIntroAnswer.create({ data: { attemptId, questionId: terms, text: 'نعم', boxes: [] } })
    expect(await answeredIntro(db, [terms, room])).toEqual(new Set([terms]))
    await saved(saveIntro(admin(x, '09:10'), { examId: x.midterm, seen: [terms, room], questions: [] }))
    const rows = await db.examIntroQuestion.findMany({ where: { examId: x.midterm } })
    expect(rows).toMatchObject([{ id: terms, retiredAt: at('09:10') }])
  })
})

describe('corrections after the start (15.1 of spec 6)', () => {
  // Grades (spec 8) finds the exams that wait for a new calculation by this time
  it('every one sets corrected_at, and none before the start', async () => {
    const x = await exam()
    await putIn(x.final, await newQuestion(x))
    const rows = () => db.examQuestion.findMany({ where: { examId: x.midterm, state: 'IN' }, orderBy: { position: 'asc' } })
    const [first, second, third] = await rows()
    const examId = x.midterm
    const version = async () => (await db.examQuestion.findUniqueOrThrow({ where: { id: first.id } })).version
    const text = content()
    const fix = (correct: number, bankVersion: number | null) => async (confirmed: string[], time: string) =>
      correctQuestion(admin(x, time), {
        examId, examQuestionId: first.id, seenVersion: await version(), bankVersion, content: { ...text, correct }, addAnyway: true, confirmed,
      })
    const operations: Record<string, (confirmed: string[], time: string) => Promise<SaveOutcome<unknown>>> = {
      add: async (confirmed, time) => addQuestions(admin(x, time), { examId, questionIds: [await newQuestion(x)], confirmed }),
      copy: (confirmed, time) => copyQuestions(admin(x, time), { examId, fromExamId: x.final, confirmed }),
      'add a new one': (confirmed, time) =>
        addNewQuestion(admin(x, time), { examId, id: randomUUID(), content: content(), addAnyway: true, confirmed }),
      remove: (confirmed, time) => removeQuestion(admin(x, time), { examId, examQuestionId: third.id, take: true, confirmed }),
      return: (confirmed, time) => removeQuestion(admin(x, time), { examId, examQuestionId: third.id, take: false, confirmed }),
      move: (confirmed, time) => moveQuestion(admin(x, time), { examId, examQuestionId: second.id, neighbourId: first.id, up: true, confirmed }),
      points: (confirmed, time) => setPoints(admin(x, time), { examId, seen: { [first.id]: '1' }, points: '2', confirmed }),
      'a new text': fix(1, null),
      'only the correct answer': fix(2, null),
    }
    const correctedAt = async () => (await db.exam.findUniqueOrThrow({ where: { id: examId } })).correctedAt
    await saved(addQuestions(admin(x, '08:00'), { examId, questionIds: [await newQuestion(x)], confirmed: [] }))
    expect(await correctedAt()).toBeNull()

    await starts(examId, x.a)
    for (const [i, [name, run]] of Object.entries(operations).entries()) {
      const time = `09:${10 + i}`
      const warned = await run([], time)
      const confirmed = 'warnings' in warned ? warned.warnings.map((group) => group.fingerprint) : []
      expect([name, result(warned)]).toEqual([name, 'W28'])
      expect([name, result(await run(confirmed, time)), await correctedAt()]).toEqual([name, 'saved', at(time)])
    }
    // The question bank alone changes no exam
    await newVersion(x, first.questionId, content())
    expect(await correctedAt()).toEqual(at('09:18'))
  })

  it('a corrected question keeps what the student chose, also with options in another order (10.6)', async () => {
    const x = await exam()
    const { page, attemptId } = await begin(x.a, x.midterm, at('09:00'))
    const [first] = page.questions
    const chosen = first.options[2]
    await page.save(student(x.a, at('09:05')), [page.choice(first.id, chosen.key)])
    const options = first.options.map((option) => option.text).reverse()
    await saved(insist((confirmed) => correctQuestion(admin(x, '09:06'), {
      examId: x.midterm, examQuestionId: first.id, seenVersion: 1, bankVersion: null, addAnyway: true, confirmed,
      content: { text: `${first.text} نص`, options, correct: 1, difficulty: 'EASY' },
    }) as Promise<Outcome<unknown>>))
    const after = await openPage(student(x.a, at('09:07')), attemptId)
    const [question] = after.questions
    expect(question).toMatchObject({ corrected: true, text: `${first.text} نص` })
    expect(question.options.map((option) => option.text)).toEqual(options)
    expect(question.options.find((option) => option.key === after.answers[0][1])!.text).toBe(chosen.text)
  })
})

describe('"added by mistake" (10.7)', () => {
  const mark = (s: School, membershipId: string, confirmed: string[] = []) =>
    markAddedByMistake(as(s.admin, 'ADMIN', at('12:30')), { membershipId, confirmed })

  it('warns with W16 when the student has an attempt through this membership', async () => {
    const x = await exam()
    const membership = async (studentId: string) => (await db.classMembership.findFirstOrThrow({ where: { studentId } })).id
    const { attemptId } = await begin(x.a, x.midterm, at('09:00'))
    expect(result(await mark(x, await membership(x.a)))).toBe('W16')
    expect(result(await mark(x, await membership(x.b)))).toBe('saved')
    await saved(insist(async (confirmed) => mark(x, await membership(x.a), confirmed)))
    expect(await attempt(attemptId)).toMatchObject({ studentId: x.a }) // It stays
  })

  it('also when the subject moved to another class after the exam, for both memberships', async () => {
    const x = await exam()
    const { academicYearId } = await db.offering.findUniqueOrThrow({ where: { id: x.offeringId } })
    const target = await klass(academicYearId, 1, ['مادة للنقل@1'])
    const { attemptId } = await begin(x.a, x.midterm, at('09:00'))
    const { enrollmentId } = await attempt(attemptId)
    const old = await db.classMembership.findFirstOrThrow({ where: { studentId: x.a } })
    const next = await member(x.a, target, [], '2026-11-11', { kind: 'SUBJECT_ONLY' })
    await db.enrollment.update({ where: { id: enrollmentId }, data: { membershipId: next.id } })
    const action = await db.studentAction.create({ data: { studentId: x.a, createdAt: T('11-11T08:00') } })
    await db.enrollmentMove.create({
      data: { enrollmentId, fromMembershipId: old.id, toMembershipId: next.id, movedOn: new Date('2026-11-11'), actionId: action.id },
    })
    const other = await member(await user('STUDENT'), target, [], '2026-09-01')
    for (const [id, expected] of [[old.id, 'W16'], [next.id, 'W16'], [other.id, 'saved']]) {
      expect(result(await mark(x, id))).toBe(expected)
    }
  })
})
