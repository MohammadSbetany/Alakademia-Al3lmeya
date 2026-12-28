import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { examResults } from '@/lib/db/queries/exam-results'
import { practiceResult } from '@/lib/db/queries/practice-results'
import { reportPage } from '@/lib/db/queries/question-reports'
import { reportedInExam } from '@/lib/db/queries/report-question'
import { cancelExam } from '@/lib/exams'
import { reportExamQuestion, reportQuestion } from '@/lib/practice/report-question'
import { codes, entriesOf, insist, saved, tally, user } from '../academics/world'
import { addedByMistake, admin, leaves } from '../exam-taking/world'
import { as, content, newAttempt, newExam, newMakeup, newQuestions, newVersion, publish, published, putIn, school, T, type School } from '../exams/world'
import { everythingOf, made, save, student } from './world'

// 5.8: the report from the result of an exam. The exam ends on 2026-11-10 at 12:00 and is released 24 hours later.
// Both students of exam() took it

const RELEASE = T('11-11T12:00')
const LATER = T('11-12T09:00')
const MISSING = '00000000-0000-4000-8000-000000000000'

const took = (examId: string, id: string) => newAttempt(examId, id, { startedAt: T('11-10T09:00'), endsAt: T('11-10T10:00') })

async function exam(questions = 2) {
  const s = await school(2)
  const bank = await published(s, questions)
  const rows = await db.examQuestion.findMany({ where: { examId: s.midterm }, orderBy: { position: 'asc' } })
  for (const id of s.students) await took(s.midterm, id)
  return { ...s, bank, ids: rows.map(({ id }) => id), a: s.students[0], b: s.students[1] }
}
type Exam = Awaited<ReturnType<typeof exam>>

const report = (x: Pick<School, 'midterm'>, id: string, questionId: string, now = LATER, text = 'الإجابة خطأ') =>
  reportExamQuestion(student(id, now), { examId: x.midterm, questionId, text })

async function refused(studentId: string, run: () => Promise<unknown>, code = 'auth.actionForbidden') {
  const before = [await everythingOf(studentId), await db.auditLog.count()]
  const outcome = (await run()) as never
  expect(codes(outcome)).toBe(code)
  expect([await everythingOf(studentId), await db.auditLog.count()]).toEqual(before)
  return outcome
}

describe('reporting a question of a released exam (5.8)', () => {
  let x: Exam
  beforeAll(async () => {
    x = await exam()
  })

  it('saves the text for admin with the exam, an entry with IDs only, and changes no result', async () => {
    const results = () => examResults(db, [x.midterm], [x.a, x.b], LATER)
    const before = [await results(), await db.question.findUnique({ where: { id: x.bank[0] }, include: { versions: true } })]
    const { entries } = await entriesOf(() => saved(report(x, x.a, x.ids[0], LATER, '  الخيار ب صحيح أيضًا ')))
    const row = await db.questionReport.findFirstOrThrow({ where: { studentId: x.a } })
    expect(row).toMatchObject({ questionId: x.bank[0], version: 1, examId: x.midterm, text: 'الخيار ب صحيح أيضًا', createdAt: LATER, closedAt: null })
    expect(entries).toEqual([{
      userId: x.a, action: 'question_reported',
      details: { subjectId: x.subjectId, questionId: x.bank[0], reportIds: [row.id], examId: x.midterm },
    }])
    expect([await results(), await db.question.findUnique({ where: { id: x.bank[0] }, include: { versions: true } })]).toEqual(before)
    // In the same list as the practice reports, and only the own page says that it was sent
    expect((await reportPage(db, { closed: false, subjectId: x.subjectId }, 1)).items).toMatchObject([
      { questionId: x.bank[0], open: 1, reports: [{ examId: x.midterm, seen: null }] },
    ])
    expect(await reportedInExam(db, x.midterm, x.a)).toEqual([x.ids[0]])
    expect(await reportedInExam(db, x.midterm, x.b)).toEqual([])
  })

  it('comes with the release, not a millisecond before', async () => {
    for (const now of [T('11-10T08:00'), T('11-10T09:30'), T('11-10T12:30'), new Date(RELEASE.getTime() - 1)]) {
      await refused(x.a, () => report(x, x.a, x.ids[1], now))
      await refused(x.b, () => report(x, x.b, x.ids[1], now))
    }
    await saved(report(x, x.b, x.ids[1], RELEASE))
  })

  it('gives one answer for an exam of others, a draft, a removed question and IDs that do not exist', async () => {
    const other = await exam(1)
    const draft = await newExam(x.offeringId)
    const inDraft = await putIn(draft, x.bank[1])
    const removed = await putIn(x.midterm, (await newQuestions(x, 1))[0], { state: 'REMOVED' })
    const answers = [
      await refused(x.a, () => report(other, x.a, other.ids[0])),
      await refused(x.a, () => report({ midterm: draft }, x.a, inDraft)),
      await refused(x.a, () => report(x, x.a, inDraft)),
      await refused(x.a, () => report(x, x.a, other.ids[0])),
      await refused(x.a, () => report(x, x.a, removed)),
      // The ID in the bank is not accepted either
      await refused(x.a, () => report(x, x.a, x.bank[1])),
      await refused(x.a, () => report(x, x.a, MISSING)),
      await refused(x.a, () => report({ midterm: MISSING }, x.a, x.ids[1])),
    ]
    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1)
    for (const [role, id] of [['ADMIN', x.admin], ['TEACHER', x.teacher]] as const) {
      await refused(x.a, () => reportExamQuestion(as(id, role, LATER), { examId: x.midterm, questionId: x.ids[1], text: 'خطأ' }))
    }
    const stranger = await user('STUDENT')
    await refused(stranger, () => report(x, stranger, x.ids[1]))
  })

  it('is only for a student who took the exam: without an attempt the answer is the one for an exam of others', async () => {
    const s = await school(1)
    await published(s, 1)
    const { id } = await db.examQuestion.findFirstOrThrow({ where: { examId: s.midterm } })
    const missed = await refused(s.students[0], () => report(s, s.students[0], id))
    expect(missed).toEqual(await refused(s.students[0], () => report(x, s.students[0], x.ids[0])))
  })

  it('refuses the texts that a practice report refuses', async () => {
    for (const [text, code] of [
      [' \n ', 'questionReports.textRequired'], ['ا'.repeat(501), 'questionBank.tooLong'], ['خطأ\0', 'academics.staleData'],
    ]) await refused(x.a, () => report(x, x.a, x.ids[1], LATER, text), code)
  })
})

it('follows the result: not with an open makeup exam, nor while cancelled or after "added by mistake", but after leaving', async () => {
  const x = await exam(3)
  await newMakeup(x, x.a, T('11-12T08:00'), T('11-12T12:00'))
  await refused(x.a, () => report(x, x.a, x.ids[0], T('11-12T11:59')))
  await saved(report(x, x.a, x.ids[0], T('11-12T12:00')))
  await leaves(x.a, '2026-11-12')
  await saved(report(x, x.a, x.ids[1], T('11-13T09:00')))
  await addedByMistake(x.a)
  await refused(x.a, () => report(x, x.a, x.ids[2], T('11-13T09:00')))
  await saved(insist((list) => cancelExam(admin(x, '13:00'), { examId: x.midterm, confirmed: list })))
  await refused(x.b, () => report(x, x.b, x.ids[0], T('11-13T09:00')))
})

describe('one report for each student, version and place (5.4)', () => {
  it('also when it was sent three times at once. No place tells that the question is also in the other', async () => {
    const x = await exam(5)
    expect(tally(await Promise.all([0, 1, 2].map(() => report(x, x.a, x.ids[0]))))).toEqual({ saved: 1, 'questionReports.already': 2 })

    const id = await made(x.a, x.subjectId, LATER)
    await saved(save(x.a, id, [], true, LATER))
    const { place, questionId } = await db.practiceQuestion.findFirstOrThrow({ where: { practiceExamId: id, questionId: { not: x.bank[0] } } })
    const fromPractice = { practiceExamId: id, place, text: 'خطأ' }
    const inExam = x.ids[x.bank.indexOf(questionId)]
    const inPractice = async () => {
      const result = await practiceResult(db, x.a, id, LATER)
      return result?.state === 'SUBMITTED' && result.questions!.flatMap(({ reported }, index) => (reported ? [index + 1] : []))
    }
    // The question that was reported in the exam is one of the five here
    expect(await inPractice()).toEqual([])
    await saved(reportQuestion(student(x.a, LATER), fromPractice))
    expect(await inPractice()).toEqual([place])
    expect(await reportedInExam(db, x.midterm, x.a)).toEqual([x.ids[0]])
    await saved(report(x, x.a, inExam))
    expect((await reportedInExam(db, x.midterm, x.a)).sort()).toEqual([x.ids[0], inExam].sort())
    expect(await inPractice()).toEqual([place])
    await refused(x.a, () => reportQuestion(student(x.a, LATER), fromPractice), 'questionReports.already')

    // Nor does another exam with the same question
    const second = await newExam(x.offeringId)
    const again = await putIn(second, x.bank[0])
    await publish(second)
    await took(second, x.a)
    expect(await reportedInExam(db, second, x.a)).toEqual([])
    await saved(report({ midterm: second }, x.a, again))
    expect(await reportedInExam(db, second, x.a)).toEqual([again])
    await saved(report(x, x.b, x.ids[0]))
  })

  it('the database itself keeps one, also without an exam, and never moves a report to another exam', async () => {
    const x = await exam(1)
    const add = (examId: string | null) => db.questionReport.create({
      data: { studentId: x.a, questionId: x.bank[0], version: 1, examId, day: new Date('2026-11-12'), text: 'خطأ', createdAt: LATER },
    })
    for (const examId of [null, x.midterm]) {
      const answers = await Promise.allSettled([1, 2, 3, 4].map(() => add(examId)))
      expect(answers.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
      for (const answer of answers) if (answer.status === 'rejected') expect(answer.reason).toMatchObject({ code: 'P2002' })
    }
    const { id } = await db.questionReport.findFirstOrThrow({ where: { studentId: x.a, examId: null } })
    await expect(db.questionReport.update({ where: { id }, data: { examId: x.midterm } })).rejects.toThrow('History cannot be deleted or rewritten')
  })

  it('a correction in this exam is another version, and admin sees the one that the student saw', async () => {
    const x = await exam(1)
    await saved(report(x, x.a, x.ids[0]))
    const fixed = content()
    const version = await newVersion(x, x.bank[0], fixed, x.midterm)
    await db.examQuestion.update({ where: { id: x.ids[0] }, data: { version } })
    expect(await reportedInExam(db, x.midterm, x.a)).toEqual([])
    await saved(report(x, x.a, x.ids[0], T('11-12T10:00')))
    const [{ reports }] = (await reportPage(db, { closed: false, subjectId: x.subjectId }, 1)).items
    expect(reports.map(({ seen }) => seen?.text ?? null)).toEqual([null, fixed.text])
  })
})

it('counts with the practice reports of the day (5.6)', async () => {
  const x = await exam(3)
  const bank = await newQuestions(x, 18)
  await db.questionReport.createMany({
    data: bank.map((questionId) => ({ studentId: x.a, questionId, version: 1, day: new Date('2026-11-12'), text: 'خطأ', createdAt: LATER })),
  })
  expect(tally(await Promise.all(x.ids.map((id) => report(x, x.a, id))))).toEqual({ saved: 2, 'questionReports.dayLimit': 1 })
})

it('saves nothing when the audit entry cannot be saved', async () => {
  const x = await exam(1)
  const ctx = { ...student(x.a, LATER), ipAddress: '\0' }
  await expect(reportExamQuestion(ctx, { examId: x.midterm, questionId: x.ids[0], text: randomUUID() })).rejects.toThrow()
  expect((await everythingOf(x.a)).reports).toEqual([])
})
