import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createPracticeAction } from '@/app/actions/practice-exams'
import { setReportsClosedAction } from '@/app/actions/question-reports'
import { reportExamQuestionAction, reportQuestionAction } from '@/app/actions/report-question'
import { POST } from '@/app/api/practice-exams/[id]/answers/route'
import { db } from '@/lib/db'
import { codes, saved, user } from '../academics/world'
import { newAttempt, newExam, newQuestion, publish, putIn } from '../exams/world'
import { logIn } from '../setup/log-in'
import { answersRequest, banks, everythingOf, made, questionsOf, save } from './world'

// The table of §9 through the real actions and the route. The pages have their own tests

type Who = 'student' | 'other student' | 'teacher' | 'admin' | 'visitor' | 'deactivated'
const people: Partial<Record<Who, string>> = {}
let subjectId: string
let open: string
let done: string
let question: string
let reportId: string
let examId: string
let examQuestionId: string

beforeAll(async () => {
  const [mine, other] = [await banks(1, 5), await banks(1, 5)]
  const now = new Date()
  Object.assign(people, { student: mine.student, 'other student': other.student, admin: mine.admin, teacher: await user('TEACHER') })
  people.deactivated = await user('STUDENT')
  ;[subjectId] = mine.subjects
  await db.teacherAssignment.create({
    data: { offeringId: mine.offerings[0], teacherId: people.teacher!, startedOn: new Date('2025-09-01'), startedById: mine.admin },
  })
  done = await made(mine.student, subjectId, now)
  await saved(save(mine.student, done, [], true, now))
  open = await made(mine.student, subjectId, now)
  question = (await questionsOf(done))[1]
  // An exam with visible results, where the other student is not
  const HOUR = 3_600_000
  examId = await newExam(mine.offerings[0], { type: 'MIDTERM' })
  examQuestionId = await putIn(examId, await newQuestion({ subjectId, admin: mine.admin }))
  await publish(examId, { startsAt: new Date(now.getTime() - 50 * HOUR), endsAt: new Date(now.getTime() - 48 * HOUR) })
  await newAttempt(examId, mine.student, { startedAt: new Date(now.getTime() - 50 * HOUR), endsAt: new Date(now.getTime() - 49 * HOUR) })
  reportId = (await db.questionReport.create({
    data: { studentId: mine.student, questionId: question, version: 1, day: new Date('2026-11-01'), text: 'خطأ', createdAt: new Date('2026-11-01T08:00:00Z') },
  })).id
})
beforeEach(clearCookies)

async function become(who: Who) {
  if (who === 'visitor') return
  await logIn(people[who]!)
  if (who === 'deactivated') await db.user.update({ where: { id: people[who] }, data: { deactivatedAt: new Date() } })
}

const answers = async (submit: boolean) => {
  const response = await POST(answersRequest(open, { answers: [[1, 1]], submit }), { params: Promise.resolve({ id: open }) })
  const body = await response.json()
  expect(response.status).toBe(body.error === 'auth.actionForbidden' ? 403 : 200)
  return body
}
const ACTIONS: Record<string, () => Promise<unknown>> = {
  create: () => createPracticeAction({ id: randomUUID(), subjectId, count: '5', ends: open }),
  answer: () => answers(false),
  submit: () => answers(true),
  report: () => reportQuestionAction({ practiceExamId: done, place: 1, text: 'خطأ' }),
  'report from an exam': () => reportExamQuestionAction({ examId, questionId: examQuestionId, text: 'خطأ' }),
  'close reports': () => setReportsClosedAction({ questionId: question, reportIds: [reportId], closed: true }),
  'open reports': () => setReportsClosedAction({ questionId: question, reportIds: [reportId], closed: false }),
}
const ONLY_ADMIN = ['close reports', 'open reports']

const cases = Object.keys(ACTIONS).flatMap((action) =>
  (['other student', 'teacher', 'admin', 'visitor', 'deactivated', 'student'] as const).map((who) => [who, action] as const))

describe('who may do what', () => {
  const rows = async () => [await everythingOf(people.student!), await everythingOf(people['other student']!), await db.auditLog.count()]

  it.each(cases.filter(([who, action]) => who !== (ONLY_ADMIN.includes(action) ? 'admin' : 'student')))('%s: %s is refused', async (who, action) => {
    await become(who)
    const before = await rows()
    if (who === 'visitor' || who === 'deactivated') {
      expect(await redirectOf(ACTIONS[action])).toBe(who === 'visitor' ? '/login' : '/login?expired=1')
    } else {
      expect(codes((await ACTIONS[action]()) as never)).toBe('auth.actionForbidden')
    }
    expect(await rows()).toEqual(before)
  })

  it('the student and admin can do theirs', async () => {
    await become('student')
    for (const action of ['answer', 'report', 'report from an exam', 'submit']) expect([action, codes((await ACTIONS[action]()) as never)]).toEqual([action, 'saved'])
    open = await made(people.student!, subjectId, new Date())
    expect(codes((await ACTIONS.create()) as never)).toBe('saved')
    await become('admin')
    for (const action of ONLY_ADMIN) expect(codes((await ACTIONS[action]()) as never)).toBe('saved')
    expect((await db.auditLog.findMany({ where: { userId: people.admin } })).map(({ action }) => action).sort())
      .toEqual(['question_reports_closed', 'question_reports_reopened'])
  })
})
