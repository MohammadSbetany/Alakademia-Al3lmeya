import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import {
  attemptList, attemptStudent, introAnswerList, introAnswersOf, staffAttempt, studentAttempts, type AttemptFilter,
} from '@/lib/db/queries/exam-results'
import { removeQuestion, withdrawMakeup } from '@/lib/exams'
import { startAttempt } from '@/lib/exams/attempts'
import { insist, klass, member, saved, user } from '../academics/world'
import { newMakeup, published, school, T, type School } from '../exams/world'
import { idNumbers } from '../setup/people'
import { findSecrets } from '../setup/no-secrets'
import { addedByMistake, admin, at, begin, leaves, newIntro, option, student } from './world'

// What admin and teachers see of the attempts (Requirement 12), and the answers before the exam (18.8)

const ADMIN = { teacherId: null }

let s: School
/** One student for each state, and one with a first and a makeup attempt */
let none: string, runs: string, sent: string, time: string, again: string
let ids: Record<'runs' | 'sent' | 'time' | 'first' | 'second', string>
let makeupId: string
let questions: string[]
let right: number[]
let wrong: number
beforeAll(async () => {
  s = await school(5)
  await published(s, 3)
  ;[none, runs, sent, time, again] = s.students
  const names = { [none]: 'أحمد 50%', [runs]: 'بلال', [sent]: 'جمال', [time]: 'داود', [again]: 'هاني' }
  for (const [id, fullName] of Object.entries(names)) await db.user.update({ where: { id }, data: { fullName } })
  const first = await begin(again, s.midterm, at('09:00'))
  makeupId = await newMakeup(s, again, at('10:05'), at('12:00'))
  const x = await begin(sent, s.midterm, at('09:00'))
  questions = x.page.ids
  right = await Promise.all(questions.map((id) => option(id, true)))
  wrong = await option(questions[2], false)
  await x.page.save(student(sent, at('09:08')), [x.page.choice(questions[0], right[0]), x.page.choice(questions[1], right[1])])
  await x.page.save(student(sent, at('09:10')), [x.page.choice(questions[2], wrong)], { submit: true })
  ids = {
    first: first.attemptId, sent: x.attemptId,
    time: (await begin(time, s.midterm, at('09:00'))).attemptId,
    second: (await begin(again, s.midterm, at('10:10'))).attemptId,
    runs: (await begin(runs, s.midterm, at('10:30'))).attemptId,
  }
})

const list = (filter: Partial<AttemptFilter> = {}, now = at('10:40'), examId = s.midterm) =>
  attemptList(db, examId, { page: 1, teacherId: null, ...filter }, now)
const found = async (...args: Parameters<typeof list>) => (await list(...args)).items.map((row) => row.studentId)

describe('the list of an exam (12.1, 12.2)', () => {
  it('has the five states, their totals and the data of the counting attempt', async () => {
    const { items, totals, total, pages } = await list()
    expect([total, pages, totals]).toEqual([5, 1, { NOT_YET: 1, MISSED: 0, RUNNING: 2, SUBMITTED: 1, TIME: 1 }])
    expect(items.map((row) => [row.studentId, row.state, row.attemptId, row.makeup])).toEqual([
      [none, 'NOT_YET', null, false], [runs, 'RUNNING', ids.runs, false], [sent, 'SUBMITTED', ids.sent, false],
      [time, 'TIME', ids.time, false], [again, 'RUNNING', ids.second, true],
    ])
    expect(items[2]).toEqual({
      studentId: sent, fullName: 'جمال', classId: s.classId, className: expect.any(String), state: 'SUBMITTED', attemptId: ids.sent,
      makeup: false, startedAt: at('09:00'), endedAt: at('09:10'), answers: 3, lastSavedAt: at('09:10'), deactivated: false,
    })
    expect(items[1]).toMatchObject({ startedAt: at('10:30'), endedAt: null, answers: 0, lastSavedAt: null })
    expect((await list({}, at('12:00'))).totals).toEqual({ NOT_YET: 0, MISSED: 1, RUNNING: 0, SUBMITTED: 1, TIME: 3 })
  })

  it('an own makeup exam that has not ended is "not yet", and a draft too', async () => {
    const x = await school(2)
    await published(x, 1)
    await newMakeup(x, x.students[0], at('13:00'), at('16:00'))
    expect((await list({}, at('12:30'), x.midterm)).totals).toMatchObject({ NOT_YET: 1, MISSED: 1 })
    expect((await list({}, at('12:30'), x.final)).totals).toMatchObject({ NOT_YET: 2 })
  })

  it('filters by name, class and state, with the totals of all', async () => {
    expect(await found({ state: 'RUNNING' })).toEqual([runs, again])
    expect((await list({ state: 'RUNNING' })).totals.SUBMITTED).toBe(1)
    expect(await found({ search: ' بلا' })).toEqual([runs])
    expect(await found({ search: 'بلآل' })).toEqual([runs])
    expect([await found({ search: '%' }), await found({ search: '_' })]).toEqual([[none], []])
    expect([(await found({ classId: s.classId })).length, await found({ classId: randomUUID() })]).toEqual([5, []])
    expect(await list({ search: 'لا أحد' })).toMatchObject({ items: [], total: 0, page: 1, pages: 1, totals: { TIME: 1 } })
    expect(await list({}, at('10:40'), randomUUID())).toMatchObject({ items: [], totals: { NOT_YET: 0 } })
  })

  it('has pages of 20, and the last one for a number that is too large', async () => {
    const x = await school(23)
    await published(x, 1)
    const all = [await list({ page: 1 }, at('09:00'), x.midterm), await list({ page: 9 }, at('09:00'), x.midterm)]
    expect(all.map((page) => [page.items.length, page.page, page.pages, page.total])).toEqual([[20, 1, 2, 23], [3, 2, 2, 23]])
    expect(new Set(all.flatMap((page) => page.items.map((row) => row.studentId))).size).toBe(23)
  })

  it('a teacher sees only students whose enrollment did not end early, admin all of them (12.4, 12.5)', async () => {
    const x = await school(4)
    await published(x, 1)
    const [stays, left, mistake, mistakeWithAttempt] = x.students
    await begin(mistakeWithAttempt, x.midterm, at('09:00'))
    await leaves(left, '2026-11-01')
    await addedByMistake(mistake)
    await addedByMistake(mistakeWithAttempt)
    expect(await found({ teacherId: x.teacher }, at('09:30'), x.midterm)).toEqual([stays])
    expect((await found({}, at('09:30'), x.midterm)).sort()).toEqual([stays, left, mistakeWithAttempt].sort())
    // Another teacher, and this one after the assignment ended
    for (const teacherId of [s.teacher, x.students[0], x.admin]) {
      expect(await list({ teacherId }, at('09:30'), x.midterm)).toMatchObject({ total: 0, totals: { NOT_YET: 0 } })
    }
    const end = { endedOn: new Date('2026-11-09'), endedById: x.admin }
    await db.teacherAssignment.updateMany({ where: { teacherId: x.teacher }, data: end })
    expect(await found({ teacherId: x.teacher }, at('09:30'), x.midterm)).toEqual([])
  })

  it('says only to admin that an account is not active, and changes nothing else (8.10, 12.5)', async () => {
    const x = await school(2)
    await published(x, 1)
    const [runs, waits] = x.students
    await begin(runs, x.midterm, at('09:00'))
    const both = async (now: string) => Promise.all(
      [null, x.teacher].map(async (teacherId) => (await list({ teacherId }, at(now), x.midterm)).items)
    )
    const [before] = await both('09:30')
    await db.user.updateMany({ where: { id: { in: x.students } }, data: { deactivatedAt: at('09:20') } })
    const [forAdmin, forTeacher] = await both('09:30')
    expect(forTeacher).toEqual(before)
    expect(forAdmin).toEqual(before.map((row) => ({ ...row, deactivated: true })))
    expect(forAdmin.find((row) => row.studentId === waits)!.state).toBe('NOT_YET')
    // The time goes on, and the attempt ends as every other one
    expect((await both('10:00'))[0].find((row) => row.studentId === runs)).toMatchObject({ state: 'TIME', deactivated: true })
  })

  it('has every student once, with the class of the latest enrollment', async () => {
    const x = await school(1)
    await published(x, 1)
    const { academicYearId } = await db.offering.findUniqueOrThrow({ where: { id: x.offeringId } })
    const other = await klass(academicYearId, 1, ['مادة أخرى@1'])
    await leaves(x.students[0], '2026-10-01')
    await member(x.students[0], other, [x.offeringId], '2026-10-05', { kind: 'SUBJECT_ONLY' })
    for (const teacherId of [null, x.teacher]) {
      expect((await list({ teacherId }, at('09:00'), x.midterm)).items).toMatchObject([{ classId: other.id }])
    }
  })
})

describe('one attempt (12.3 to 12.5)', () => {
  const now = at('10:42')
  const teacher = () => ({ teacherId: s.teacher })

  it('shows questions, answers and points also before the release, and removed questions only to admin', async () => {
    await saved(insist((confirmed) =>
      removeQuestion(admin(s, '10:41'), { examId: s.midterm, examQuestionId: questions[1], take: true, confirmed })))
    const mine = (await staffAttempt(db, ids.sent, ADMIN, now))!
    expect(mine).toMatchObject({
      examId: s.midterm, examType: 'MIDTERM', examName: null, studentId: sent, makeup: false, endKind: 'SUBMITTED',
      counts: true, released: false, answers: 3, result: { points: '1', total: '2' },
    })
    expect(mine.result!.questions.map((q) => [q.id, q.correctKey, q.chosenKey, q.removed])).toEqual(
      [[questions[0], right[0], right[0], false], [questions[2], right[2], wrong, false], [questions[1], right[1], right[1], true]]
    )
    const theirs = (await staffAttempt(db, ids.sent, teacher(), now))!
    expect(theirs.result!.questions.map((q) => q.id)).toEqual([questions[0], questions[2]])
    expect((await staffAttempt(db, ids.sent, ADMIN, T('11-12T12:00')))!.released).toBe(true)
  })

  it('has no question and no points while it runs, for admin too', async () => {
    for (const asking of [ADMIN, teacher()]) {
      const running = (await staffAttempt(db, ids.second, asking, now))!
      expect(running).toMatchObject({ makeup: true, startedAt: at('10:10'), endedAt: null, endKind: null, counts: true, result: null })
    }
  })

  it('a teacher sees only the one that counts, of the own students', async () => {
    expect(await staffAttempt(db, ids.first, teacher(), now)).toBeNull()
    expect(await staffAttempt(db, ids.first, ADMIN, now)).toMatchObject({ counts: false, endKind: null, result: { points: '0' } })
    const attempts = (asking: { teacherId: string | null }) => studentAttempts(db, { studentId: again, examId: s.midterm }, asking, now)
    expect((await attempts(ADMIN)).map((a) => [a.id, a.counts, a.makeup])).toEqual([[ids.second, true, true], [ids.first, false, false]])
    expect((await attempts(teacher())).map((a) => a.id)).toEqual([ids.second])
    // The name above the attempts is the one of this student
    for (const [id, fullName] of [[sent, 'جمال'], [again, 'هاني']]) {
      expect(await attemptStudent(db, s.midterm, id, teacher())).toMatchObject({ fullName })
    }
    // Exactly the name and the class: nobody gets a number of the student from here
    for (const asking of [ADMIN, teacher()]) {
      expect(Object.keys((await attemptStudent(db, s.midterm, sent, asking))!).sort()).toEqual(['className', 'fullName'])
    }

    const other = await user('TEACHER')
    for (const teacherId of [other, sent, s.admin]) {
      expect(await staffAttempt(db, ids.sent, { teacherId }, now)).toBeNull()
      expect(await studentAttempts(db, { studentId: sent }, { teacherId }, now)).toEqual([])
    }
    for (const id of [randomUUID()]) expect(await staffAttempt(db, id, ADMIN, now)).toBeNull()

    // Withdrawn: the first one counts again (9.4)
    await saved(insist((confirmed) => withdrawMakeup(admin(s, '10:50'), { makeupId, confirmed })))
    expect((await attempts(ADMIN)).map((a) => [a.id, a.counts, a.endKind])).toEqual([[ids.second, false, 'WITHDRAWN'], [ids.first, true, null]])
    expect((await staffAttempt(db, ids.first, teacher(), at('10:51')))!.counts).toBe(true)
    expect(await staffAttempt(db, ids.second, teacher(), at('10:51'))).toBeNull()
  })

  it('a teacher loses the attempt of a student who left, and admin keeps it, also in the list of all exams', async () => {
    const x = await school(1)
    await published(x, 1)
    await published(x, 1, x.final)
    const [a] = x.students
    const one = await begin(a, x.midterm, at('09:00'))
    const two = await begin(a, x.final, at('09:30'))
    const teaches = { teacherId: x.teacher }
    const all = await studentAttempts(db, { studentId: a }, ADMIN, at('11:00'))
    expect(all.map((row) => [row.id, row.examType])).toEqual([[two.attemptId, 'FINAL'], [one.attemptId, 'MIDTERM']])
    expect(await studentAttempts(db, { studentId: a }, teaches, at('11:00'))).toHaveLength(2)
    await leaves(a, '2026-11-11')
    expect(await staffAttempt(db, one.attemptId, teaches, at('11:00'))).toBeNull()
    expect(await studentAttempts(db, { studentId: a }, teaches, at('11:00'))).toEqual([])
    expect(await studentAttempts(db, { studentId: a, examId: x.midterm }, ADMIN, at('11:00'))).toHaveLength(1)
  })

  it('has no phone number and no part of the ID number', async () => {
    const teaches = teacher()
    const all = [await list(teaches), await staffAttempt(db, ids.sent, teaches, now), await studentAttempts(db, { studentId: sent }, teaches, now)]
    const text = JSON.stringify(all)
    const { phoneNumber, idNumberHmac } = await db.user.findUniqueOrThrow({ where: { id: sent } })
    expect([text.includes(phoneNumber), text.includes(idNumberHmac), /phone|idNumber|last4/i.test(text)]).toEqual([false, false, false])
    expect(findSecrets(all, { idNumbers })).toEqual([])
  })
})

describe('the answers before the exam (18.8)', () => {
  it('by question with the class filter and pages, and of one attempt', async () => {
    const x = await school(22)
    await published(x, 1)
    const room = await newIntro(x.midterm, 1, { required: false })
    const terms = await newIntro(x.midterm, 0, { type: 'CHECKBOXES', boxes: ['أول', 'ثان'] })
    const attempts: string[] = []
    for (const [i, id] of x.students.entries()) {
      const intro = [{ id: terms, text: null, boxes: [1] }, { id: room, text: i === 0 ? '' : `<b>غرفة</b> ${i}`, boxes: [] }]
      attempts.push((await saved(startAttempt(student(id, at('09:00')), { examId: x.midterm, arrivedAt: at('09:00'), intro }))).attemptId)
    }
    const first = await introAnswerList(db, terms, { page: 1 })
    expect([first.items.length, first.total, first.pages]).toEqual([20, 22, 2])
    expect(first.items[0]).toEqual({
      attemptId: expect.any(String), studentId: expect.any(String), fullName: expect.any(String), className: expect.any(String),
      makeup: false, text: null, boxes: [1],
    })
    expect((await introAnswerList(db, room, { page: 2, classId: x.classId })).items).toHaveLength(1) // One left it empty
    expect((await introAnswerList(db, room, { page: 1, classId: s.classId })).total).toBe(0)
    expect(await introAnswersOf(db, attempts[1])).toEqual([
      { questionId: terms, text: null, boxes: [1], question: 'سؤال 0', type: 'CHECKBOXES', choices: ['أول', 'ثان'] },
      { questionId: room, text: '<b>غرفة</b> 1', boxes: [], question: 'سؤال 1', type: 'OPEN', choices: [] },
    ])
  })
})
