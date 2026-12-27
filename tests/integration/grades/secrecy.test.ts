import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import ClassPage from '@/app/student/classes/[id]/page'
import GradesPage from '@/app/student/grades/page'
import { hebronDay } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { loadStudents } from '@/lib/db/queries/academic-state'
import { loadStudentFacts } from '@/lib/db/queries/grade-facts'
import { gradesInClass, gradesOfStudent } from '@/lib/db/queries/student-grades'
import { ACTIVITIES, isReady, studentGrades, subjectGrade, sum, type EnrollmentFact } from '@/lib/grades'
import { teacherRow } from '@/lib/grades/staff-view'
import { partialText, partName } from '@/lib/grades/student-view'
import { isEqualAfter } from '../exams/secrets'
import { logIn } from '../setup/log-in'
import {
  enter, fill, gradeExam, gradeSchool, newMakeup, NOW, release, sit, transfer, undoTransfer, type School, type Student,
} from './world'
import { ownerDb } from '../setup/owner-db'

// Design 10. A school in which almost everything about one student is hidden. Only hidden data changes, and every answer
// to the student must stay the same, byte for byte. Every later function that returns something to a student joins here.

const HOUR = 3_600_000
const fromNow = (hours: number) => new Date(NOW.getTime() + hours * HOUR)

let s: School
/** The class of a transfer that was undone */
let left: School
let me: Student, other: Student, third: Student
let drafts: { of: string; id: string }[]
/** Of my enrollment in this offering this exam is hidden */
let hidden: { key: string; exam: string }[]

beforeAll(async () => {
  s = await gradeSchool(3, ['a@1', 'b@1', 'c@2'])
  ;[me, other, third] = s.students
  left = await gradeSchool(0, ['b@1'], s)
  await transfer(s, me, left, '2027-01-12')
  await undoTransfer(s, me, '2027-01-13')

  // a: final. b: the results of the final exam come out in an hour. c: my own makeup exam is open
  await fill(s, me, 'a@1', 20, 10, '15')
  await fill(s, other, 'a@1', 10, 10, '9')
  await release(s, me.e['a@1'])
  await fill(s, me, 'b@1', 20, 10, '13')
  await fill(s, third, 'b@1', 20, 20, '20')
  await db.exam.update({ where: { id: s.exams['b@1'].final }, data: { startsAt: fromNow(-25), endsAt: fromNow(-23) } })
  await fill(s, me, 'c@2', 10, 20, '11')
  await db.exam.update({ where: { id: s.exams['c@2'].midterm }, data: { releasedAt: fromNow(-48) } })
  await newMakeup(s, me.id, s.exams['c@2'].midterm, fromNow(-1).toISOString(), fromNow(3).toISOString())
  hidden = [{ key: 'b@1', exam: s.exams['b@1'].final }, { key: 'c@2', exam: s.exams['c@2'].midterm }]

  // Admin prepares two exams, one of them after the release of a
  drafts = []
  for (const [of, share] of [['b@1', '15'], ['a@1', '0']]) {
    const id = await gradeExam({ admin: s.admin, offeringId: s.c.o[of] }, 'ADDITIONAL', share, '2027-06-25')
    await db.exam.update({ where: { id }, data: { publishedAt: null } })
    drafts.push({ of, id })
  }
})

let round = 0
/** The correct answers of the hidden exams, one more question right or wrong */
async function otherPoints() {
  round += 1
  const exams = hidden.map(({ exam }) => exam)
  await ownerDb.$transaction([
    ownerDb.$executeRaw`ALTER TABLE answer_keys DISABLE TRIGGER refuse_update`,
    ownerDb.$executeRaw`UPDATE answer_keys k SET correct_key = correct_key % 4 + 1 FROM exam_questions q
      WHERE q.question_id = k.question_id AND q.exam_id = ANY(${exams}::uuid[]) AND q.position <= ${(round % 2) + 1}`,
    ownerDb.$executeRaw`ALTER TABLE answer_keys ENABLE TRIGGER refuse_update`,
  ])
}
async function otherAdminGrades() {
  for (const { key, exam } of hidden) await enter(s, me.e[key], exam, round % 3 === 0 ? null : String((round % 13) * 3))
}
async function otherActivities() {
  for (const key of ['b@1', 'c@2']) await enter(s, me.e[key], ACTIVITIES, round % 4 === 3 ? null : String(20 - (round % 10)))
}
/** Everything that this student must not know now (12.3, 12.7, 14.5) */
async function change() {
  await otherPoints()
  await otherAdminGrades()
  await otherActivities()
  for (const { key, exam } of hidden) {
    await db.examResultDecision.create({
      data: {
        enrollmentId: me.e[key], offeringId: s.c.o[key], examId: exam, number: round, kind: 'KEPT', points: 0, total: 10 + round,
        decidedById: s.admin, decidedAt: NOW,
      },
    })
  }
  for (const { of, id } of drafts) {
    await db.exam.update({ where: { id }, data: { name: `مفاجئ ${round}`, ...(of === 'b@1' && { percentage: 5 * (1 + (round % 15)) }) } })
  }
  await enter(s, me.e['b@1'], drafts[0].id, String(round % 5), '5')
  // The other students
  await enter(s, other.e['a@1'], ACTIVITIES, String(round % 20))
  if (round === 2) await release(s, other.e['a@1'])
  if (round === 3) await sit(third.id, s.exams['a@1'].midterm, 10)
}
const hides = (ask: () => Promise<unknown>, by = change) => isEqualAfter(Array(4).fill(by), ask)

/** The HTML that the browser of the student gets */
async function htmlOf(page: () => Promise<React.ReactNode>) {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  try {
    await logIn(me.id)
    return renderToStaticMarkup(await page())
  } finally {
    vi.useRealTimers()
  }
}

const facts = () => loadStudentFacts(db, [me.id], NOW)
const answers: Record<string, () => Promise<unknown>> = {
  '"علاماتي"': () => gradesOfStudent(db, me.id, NOW),
  'the HTML of "علاماتي"': () => htmlOf(GradesPage),
  'the HTML of the page of the class': () => htmlOf(() => ClassPage({ params: Promise.resolve({ id: s.c.id }) })),
  'the page of the class': () => gradesInClass(db, me.id, s.c.id, NOW),
  'the class of an undone transfer': () => gradesInClass(db, me.id, left.c.id, NOW),
  'classes that are not the own ones': async () => [
    await gradesInClass(db, me.id, randomUUID(), NOW), await gradesInClass(db, other.id, left.c.id, NOW),
  ],
}

describe('nothing changes for a student when only hidden data changes', () => {
  it.each(Object.entries(answers))('%s', async (_name, ask) => expect(await hides(ask)).toBe(true))

  it('and the pages are not empty', async () => {
    expect(JSON.stringify(await gradesOfStudent(db, me.id, NOW))).toContain('"grade":"75","passed":true')
    expect(await gradesInClass(db, me.id, s.c.id, NOW)).toMatchObject([
      { view: { state: 'FINAL', grade: '75' } },
      { view: { state: 'PARTIAL', grade: expect.stringContaining('40 من 40'), parts: [{ grade: '40' }, { grade: null }, { grade: null }] } },
      { view: { state: 'PARTIAL', grade: expect.stringContaining('40 من 40'), parts: [{ grade: null }, { grade: '40' }, { grade: null }] } },
    ])
    expect(await gradesInClass(db, me.id, left.c.id, NOW)).toHaveLength(1)
  })

  const percent = (e: EnrollmentFact) => { const g = subjectGrade(e); return Number((g.value.n * 1000n) / g.value.d) }
  it.each<[string, () => Promise<unknown>]>([
    ['the sum of staff', async () => (await facts()).map((e) => partialText(subjectGrade(e).parts))],
    ['ready for the release', async () => (await facts()).map((e) => isReady(e))],
    ['the number of missing parts', async () => (await facts()).map((e) => subjectGrade(e).missing.length)],
    ['the names of all parts, with the draft', async () => (await facts()).map((e) => subjectGrade(e).parts.map(partName))],
    ['only the order of the subjects', async () => (await facts()).sort((a, b) => percent(b) - percent(a)).map((e) => e.offering.subject)],
    ['the row of a teacher', async () => (await facts()).map(teacherRow)],
    ['the number of an entry', async () => (await facts()).map((e) => [...e.entered.values()].map((x) => x.number))],
    ['the total of the percentages', async () => (await facts()).map((e) => sum(subjectGrade(e).parts.map((p) => p.percentage)))],
    ['the calculated averages', async () => studentGrades((await loadStudents(db, [me.id])).get(me.id)!, await facts(), hebronDay(NOW))],
  ])('the test finds a mistake: %s', async (_name, ask) => expect(await hides(ask)).toBe(false))
})

describe('nothing changes for a teacher before the results of an exam are released (13.2, 13.3)', () => {
  const rows = async () => (await facts()).map(teacherRow)
  const hiddenExams = async () => { await otherPoints(); await otherAdminGrades() }

  it('the rows of an offering', async () => {
    expect(await hides(rows, hiddenExams)).toBe(true)
    expect(JSON.stringify(await rows())).toContain('"grade":"15"') // The activities of a
  })
  it('the activities are there at once', async () => expect(await hides(rows, otherActivities)).toBe(false))
  it('the test finds a mistake: the points of staff', async () => {
    expect(await hides(async () => (await facts()).map((e) => subjectGrade(e).value), hiddenExams)).toBe(false)
  })
})
