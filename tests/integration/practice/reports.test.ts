import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { openReportCount, reportPage } from '@/lib/db/queries/question-reports'
import { reportQuestion } from '@/lib/practice/report-question'
import { setReportsClosed } from '@/lib/practice/reports'
import { codes, entriesOf, member, saved, tally, user } from '../academics/world'
import { as, content, newQuestion, newVersion } from '../exams/world'
import { after, bank, banks, everythingOf, HOUR, made, NOW, questionsOf, resultOf, save, student } from './world'

const report = (id: string, practiceExamId: string, place: number, text = 'الإجابة خطأ', now = NOW) =>
  reportQuestion(student(id, now), { practiceExamId, place, text })
const open = (subjectId?: string, page = 1) => reportPage(db, { closed: false, subjectId }, page)
const closed = (subjectId?: string, page = 1) => reportPage(db, { closed: true, subjectId }, page)

/** A student with a submitted practice exam */
async function submitted(questions = 5) {
  const s = await banks(1, questions)
  const id = await made(s.student, s.subjects[0], NOW, { count: questions })
  await saved(save(s.student, id, [], true))
  return { ...s, subjectId: s.subjects[0], id, questions: await questionsOf(id) }
}
type Submitted = Awaited<ReturnType<typeof submitted>>

async function refused(s: Submitted, run: () => Promise<{ success: boolean }>, code: string) {
  const before = [await everythingOf(s.student), await db.auditLog.count()]
  expect(codes((await run()) as never)).toBe(code)
  expect([await everythingOf(s.student), await db.auditLog.count()]).toEqual(before)
}

describe('sending a report (Requirement 5)', () => {
  let s: Submitted
  beforeAll(async () => {
    s = await submitted()
  })

  it('saves the text for admin, and an entry with IDs only (8.1, 8.2)', async () => {
    const { data, entries } = await entriesOf(() => saved(report(s.student, s.id, 1, '  الخيار ب صحيح أيضًا\r\nانظر ص 5 ')))
    expect(data).toBeNull() // The browser knows a question only by its place, never by an ID of the bank
    const row = await db.questionReport.findFirstOrThrow({ where: { studentId: s.student } })
    expect(row).toMatchObject({ questionId: s.questions[0], version: 1, text: 'الخيار ب صحيح أيضًا\nانظر ص 5', createdAt: NOW, closedAt: null })
    expect(entries).toEqual([{
      userId: s.student, action: 'question_reported', details: { subjectId: s.subjectId, questionId: s.questions[0], reportIds: [row.id] },
    }])
    const result = await resultOf(s.student, s.id)
    expect(result?.state === 'SUBMITTED' && result.questions!.map(({ reported }) => reported)).toEqual([true, false, false, false, false])
  })

  it('changes nothing in the bank, and tells nobody else about it (5.7)', async () => {
    const mine = await submitted()
    const [question] = mine.questions
    // Another student of the class had the same question
    const { classId } = await db.classMembership.findUniqueOrThrow({ where: { id: mine.membershipId } })
    const other = await user('STUDENT')
    await member(other, { id: classId, name: '', o: {}, all: [] }, mine.offerings, '2025-09-01')
    const { id } = await db.practiceExam.create({
      data: {
        id: randomUUID(), studentId: other, subjectId: mine.subjectId, day: new Date('2026-11-01'), dayNumber: 40, questionCount: 5,
        createdAt: NOW, questions: { create: { place: 1, questionId: question, version: 1 } },
      },
    })
    await db.practiceExam.update({ where: { id }, data: { submittedAt: NOW, score: 0 } })
    const read = async () => [
      await db.question.findUnique({ where: { id: question }, include: { versions: true } }), await resultOf(other, id),
    ]
    const before = await read()
    await saved(report(mine.student, mine.id, 1))
    expect(await read()).toEqual(before)
    // It is still in new practice exams: the bank has exactly these five
    expect(await questionsOf(await made(mine.student, mine.subjectId, after(5)))).toContain(question)
    await saved(setReportsClosed(as(mine.admin, 'ADMIN', NOW), {
      questionId: question, closed: true, reportIds: (await db.questionReport.findMany({ where: { questionId: question } })).map((r) => r.id),
    }))
    expect(await read()).toEqual(before)
    expect((await resultOf(mine.student, mine.id))).toMatchObject({ questions: [{ reported: true }, {}, {}, {}, {}] })
  })

  it('refuses an empty, a too long and a broken text', async () => {
    for (const text of ['', ' \n ', '\u200f']) await refused(s, () => report(s.student, s.id, 2, text), 'questionReports.textRequired')
    await refused(s, () => report(s.student, s.id, 2, 'ا'.repeat(501)), 'questionBank.tooLong')
    for (const text of ['خطأ\0', 'خطأ\ud800']) await refused(s, () => report(s.student, s.id, 2, text), 'academics.staleData')
    await saved(report(s.student, s.id, 2, '😀'.repeat(500)))
  })

  it('takes one report for each version, also from another practice exam and at the same moment (5.4)', async () => {
    const outcomes = await Promise.all([0, 1, 2].map(() => report(s.student, s.id, 3)))
    expect(tally(outcomes)).toEqual({ saved: 1, 'questionReports.already': 2 })
    const next = await made(s.student, s.subjectId, after(1))
    await saved(save(s.student, next, [], true, after(1)))
    const place = 1 + (await questionsOf(next)).indexOf(s.questions[2])
    await refused(s, () => report(s.student, next, place, 'مرة أخرى', after(2)), 'questionReports.already')
    // Another version is another question for the reports
    await newVersion(s, s.questions[2], content())
    const newest = await made(s.student, s.subjectId, after(3))
    await saved(save(s.student, newest, [], true, after(3)))
    await saved(report(s.student, newest, 1 + (await questionsOf(newest)).indexOf(s.questions[2]), 'مرة أخرى', after(4)))
  })

  it('needs the details of an own submitted practice exam (5.5)', async () => {
    const other = await submitted()
    await refused(s, () => report(s.student, other.id, 1), 'auth.actionForbidden')
    await refused(s, () => report(s.student, randomUUID(), 1), 'auth.actionForbidden')
    await refused(s, () => report(s.student, s.id, 6), 'auth.actionForbidden')
    await refused(s, () => report(s.student, s.id, 5, 'خطأ', after(24 * HOUR)), 'practice.detailsGone')
    await refused(s, () => reportQuestion(as(s.admin, 'ADMIN', NOW), { practiceExamId: s.id, place: 5, text: 'خطأ' }), 'auth.actionForbidden')
    await saved(report(s.student, s.id, 5, 'خطأ', after(24 * HOUR - 1)))
  })

  it('takes 20 on one day in Hebron, also at the same moment (5.6)', async () => {
    const many = await submitted(25)
    for (let place = 1; place <= 17; place++) await saved(report(many.student, many.id, place))
    const outcomes = await Promise.all([18, 19, 20, 21, 22].map((place) => report(many.student, many.id, place)))
    expect(tally(outcomes)).toEqual({ saved: 3, 'questionReports.dayLimit': 2 })
    await refused(many, () => report(many.student, many.id, 25), 'questionReports.dayLimit')
    await saved(report(many.student, many.id, 25, 'خطأ', new Date('2026-11-01T22:00:00Z')))
  })

  it('saves nothing when the audit entry cannot be saved', async () => {
    const before = await everythingOf(s.student)
    await expect(reportQuestion({ ...student(s.student), ipAddress: '\0' }, { practiceExamId: s.id, place: 4, text: 'خطأ' })).rejects.toThrow()
    expect(await everythingOf(s.student)).toEqual(before)
  })
})

describe('closing reports (Requirement 6)', () => {
  const close = (admin: string, questionId: string, reportIds: string[], isClosed = true, now = after(HOUR)) =>
    setReportsClosed(as(admin, 'ADMIN', now), { questionId, reportIds, closed: isClosed })

  it('closes the ones that admin saw, once, and opens them again', async () => {
    const s = await submitted()
    const [question, unrelated] = s.questions
    await saved(report(s.student, s.id, 1))
    // Later than the first one, because the page shows the oldest first
    await saved(report(s.student, s.id, 2, undefined, after(1)))
    const [entry] = (await open(s.subjectId)).items
    const seen = entry.reports.map(({ id }) => id)
    // It arrived later
    const late = await db.questionReport.create({
      data: { studentId: await user('STUDENT'), questionId: question, version: 1, day: new Date('2026-11-01'), text: 'لاحقًا', createdAt: after(2) },
    })
    expect((await openReportCount(db))).toBeGreaterThanOrEqual(2)

    const other = await user('ADMIN')
    const { data, entries } = await entriesOf(() => Promise.all([close(s.admin, question, seen), close(other, question, seen)]))
    expect(tally(data)).toEqual({ saved: 2 })
    expect(entries).toMatchObject([{ action: 'question_reports_closed', details: { subjectId: s.subjectId, questionId: question, reportIds: seen } }])
    expect((await open(s.subjectId)).items.map((e) => [e.questionId, e.reports.map(({ id }) => id)])).toEqual([
      [unrelated, [expect.any(String)]], [question, [late.id]],
    ])
    expect((await closed(s.subjectId)).items).toMatchObject([
      { questionId: question, open: 1, reports: [{ id: seen[0], closedAt: after(HOUR), closedBy: expect.stringMatching(/^ADMIN/) }] },
    ])

    const again = await entriesOf(() => saved(close(s.admin, question, seen, false)))
    expect(again.entries).toMatchObject([{ userId: s.admin, action: 'question_reports_reopened', details: { reportIds: seen } }])
    expect((await closed(s.subjectId)).items).toEqual([])
    expect((await open(s.subjectId)).items[0]).toMatchObject({ questionId: question, open: 2 })
  })

  it('writes the IDs of the database to the audit log, also when they arrive in capital letters (8.2)', async () => {
    const s = await banks(1, 0)
    // Capital letters hide the ID from recordChange(), which then takes the long group of digits for a phone number
    const questionId = await newQuestion({ subjectId: s.subjects[0], admin: s.admin }, content(), { id: 'abcdef01-2345-4678-9abc-123456789012' })
    const { id } = await db.questionReport.create({
      data: { studentId: s.student, questionId, version: 1, day: new Date('2026-11-01'), text: 'خطأ', createdAt: NOW },
    })
    for (const isClosed of [true, false]) {
      const { entries } = await entriesOf(() => saved(close(s.admin, questionId.toUpperCase(), [id.toUpperCase()], isClosed)))
      expect(entries).toMatchObject([{ details: { subjectId: s.subjects[0], questionId, reportIds: [id] } }])
    }
  })

  it('refuses IDs that do not belong together, and everybody except admin', async () => {
    const s = await submitted()
    await saved(report(s.student, s.id, 1))
    await saved(report(s.student, s.id, 2))
    const [a, b] = (await open(s.subjectId)).items.map((e) => ({ question: e.questionId, report: e.reports[0].id }))
    await refused(s, () => close(s.admin, a.question, [a.report, b.report]), 'academics.staleData')
    await refused(s, () => close(s.admin, a.question, [randomUUID()]), 'academics.staleData')
    for (const role of ['STUDENT', 'TEACHER'] as const) {
      const id = role === 'STUDENT' ? s.student : await user(role)
      await refused(s, () => setReportsClosed(as(id, role, NOW), { questionId: a.question, reportIds: [a.report], closed: true }), 'auth.actionForbidden')
    }
  })

  it('saves nothing when the audit entry cannot be saved', async () => {
    const s = await submitted()
    await saved(report(s.student, s.id, 1))
    const before = await everythingOf(s.student)
    const input = { questionId: s.questions[0], reportIds: before.reports.map(({ id }) => id), closed: true }
    await expect(setReportsClosed({ ...as(s.admin, 'ADMIN', NOW), ipAddress: '\0' }, input)).rejects.toThrow()
    expect(await everythingOf(s.student)).toEqual(before)
  })
})

describe('the list for admin (6.1 to 6.3)', () => {
  it('shows the question as it is now, and the version that the student saw when it is another one', async () => {
    const s = await submitted()
    await saved(report(s.student, s.id, 1, 'نص الإبلاغ'))
    const seen = await db.questionVersion.findFirstOrThrow({ where: { questionId: s.questions[0], number: 1 } })
    expect((await open(s.subjectId)).items[0].reports[0].seen).toBeNull()
    // Only the correct answer changes, so only the correct answer shows the difference
    await newVersion(s, s.questions[0], { text: seen.text, options: seen.options, correct: 3, difficulty: 'HARD' })
    await db.question.update({ where: { id: s.questions[0] }, data: { hiddenAt: NOW } })
    const { fullName } = await db.user.findUniqueOrThrow({ where: { id: s.student } })
    expect((await open(s.subjectId)).items).toEqual([{
      questionId: s.questions[0], subjectId: s.subjectId, subject: expect.any(String), text: seen.text, options: seen.options,
      correct: 3, difficulty: 'HARD', hidden: true, open: 1,
      reports: [{
        id: expect.any(String), examId: null, text: 'نص الإبلاغ', student: fullName, createdAt: NOW, closedAt: null, closedBy: null,
        seen: { text: seen.text, options: seen.options, correct: 1 },
      }],
    }])
  })

  it('has 20 questions on a page, the oldest open report first, and filters by subject', async () => {
    const s = await banks(1, 0)
    const ids = await bank({ subjectId: s.subjects[0], admin: s.admin }, 25)
    await db.questionReport.createMany({
      data: ids.map((questionId, i) => ({ studentId: s.student, questionId, version: 1, day: new Date('2026-10-01'), text: 'خطأ', createdAt: after(-i - HOUR) })),
    })
    // A newer second report does not move a question
    await db.questionReport.create({
      data: { studentId: await user('STUDENT'), questionId: ids[24], version: 1, day: new Date('2026-11-01'), text: 'خطأ', createdAt: NOW },
    })
    const [first, second] = [await open(s.subjects[0]), await open(s.subjects[0], 2)]
    expect([first.total, first.pages, first.items.length, second.items.length]).toEqual([25, 2, 20, 5])
    expect([...first.items, ...second.items].map((e) => e.questionId)).toEqual(ids.toReversed())
    expect((await open()).total).toBe(await openReportCount(db))
    expect(await open(randomUUID())).toMatchObject({ items: [], total: 0 })

    await saved(closeAll(s.admin, ids[3], after(2)))
    await saved(closeAll(s.admin, ids[9], after(3)))
    expect((await closed(s.subjects[0])).items.map((e) => e.questionId)).toEqual([ids[9], ids[3]])
  })
  const closeAll = async (admin: string, questionId: string, now: Date) => {
    const reportIds = (await db.questionReport.findMany({ where: { questionId } })).map(({ id }) => id)
    return setReportsClosed(as(admin, 'ADMIN', now), { questionId, reportIds, closed: true })
  }
})
