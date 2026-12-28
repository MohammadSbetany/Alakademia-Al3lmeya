import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import ClassPage from '@/app/student/classes/[id]/page'
import GradesPage from '@/app/student/grades/page'
import { getStudentClassOfferings } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { gradesInClass } from '@/lib/db/queries/student-grades'
import { ACTIVITIES } from '@/lib/grades'
import { messages, semesterRecitationResult } from '@/lib/i18n'
import { at, insist, klass, member, passed, saved } from '../academics/world'
import { markAsMistake } from '../lectures/world'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { enter, fill, gradeSchool, release, NOW, transfer, type School, type Student } from './world'

const texts = messages.grades
const recitation = messages.semesterRecitation
const { semester: semesters, studyYear: years } = messages.academics

beforeEach(() => {
  clearCookies()
  // Only the date: the database needs the real timers. All exams of the school are over then
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
})

/** The HTML as this student sees it */
async function page(student: Pick<Student, 'id'>) {
  await logIn(student.id)
  return renderToStaticMarkup(await GradesPage())
}

const noAverage = (label: string) => new RegExp(`${label}: <span[^>]*>${texts.partNone}</span>`)

const recite = (s: School, student: Student, semester: 'FIRST' | 'SECOND', result: 'PASSED' | 'NOT_PASSED', more = {}) =>
  db.semesterRecitation.create({
    data: {
      studentId: student.id, academicYearId: s.yearId, classId: s.c.id, semester, studyYear: 1, hizbNumbers: [1, 2], result,
      recitedOn: new Date('2027-01-05'), recordedById: s.admin, createdAt: new Date(), ...more,
    },
  })

let s: School
let me: Student

beforeAll(async () => {
  s = await gradeSchool(2, ['a@1', 'b@2'])
  ;[me] = s.students
  const other = s.students[1]
  await fill(s, me, 'a@1', 10, 20, '15')
  await fill(s, other, 'a@1', 20, 20, '20')
  await release(s, me.e['a@1'])
  await release(s, other.e['a@1'])
  await recite(s, me, 'FIRST', 'PASSED')
  await recite(s, other, 'SECOND', 'NOT_PASSED')
})

describe('"علاماتي"', () => {
  it('is refused to every other role and to a visitor', async () => {
    for (const role of ['ADMIN', 'TEACHER'] as const) {
      await logInAs(role)
      expect(await redirectOf(GradesPage)).toBe('/403')
    }
    clearCookies()
    expect(await redirectOf(GradesPage)).toBe('/login')
  })

  it('says that there are no grades yet', async () => {
    const { id } = await logInAs('STUDENT')
    const body = await page({ id })
    expect(body).toContain(texts.none)
    expect(body).not.toContain(texts.overall)
  })

  it('has the newest semester first, the parts, and the recitation or that there is none', async () => {
    const body = await page(me)
    expect(body.indexOf(semesters.SECOND)).toBeLessThan(body.indexOf(semesters.FIRST))
    expect(body.indexOf(semesters.SECOND)).toBeGreaterThan(-1)
    expect(body).toContain(texts.overallLater)
    // Semester 2 has no final grade yet: words, and nothing that looks like a grade of zero (9.6)
    const second = body.slice(body.indexOf(semesters.SECOND), body.indexOf(semesters.FIRST))
    expect(second).toMatch(noAverage(texts.semesterGrade))
    expect(body).not.toContain('المواد المحسوبة: 0')
    expect(body).toContain(`${texts.semesterGrade}: <bdi`) // Semester 1
    expect(body).toContain('15 من 20') // The activities of a
    expect(body).toContain(texts.notSubmitted) // b: nothing submitted
    expect(body).toContain(texts.passed)
    expect(body).toContain(semesterRecitationResult([1, 2], 'PASSED'))
    expect(body).toContain(`${recitation.title}: ${recitation.none}`)
    // Nothing of another student or of staff, and no ID
    expect(body).not.toContain('<bdi>100</bdi>')
    expect(body).not.toContain(recitation.NOT_PASSED)
    expect(body).not.toContain(me.e['a@1'])
    expect(body).not.toContain(s.exams['a@1'].final)
    expect(findSecrets(body)).toEqual([])
  })

  it('has no number and no "partial" for the year and the semester before the first final grade (9.6, 9.7)', async () => {
    const own = await gradeSchool(1, ['a@1'])
    const [student] = own.students
    vi.setSystemTime(new Date('2026-10-01T09:00:00Z')) // Before the first exam
    const before = await page(student)
    expect(before).toContain(texts.none)
    // The activities are entered, but not released: the page stays the same (14.5)
    await enter(own, student.e['a@1'], ACTIVITIES, '15')
    for (const body of [before, await page(student)]) {
      expect(body).toMatch(noAverage(texts.yearGrade))
      expect(body).toMatch(noAverage(texts.semesterGrade))
      expect(body).not.toContain(texts.partialAverage)
    }
  })

  it('does not show a cancelled recitation, and shows one without a grade in that semester', async () => {
    const own = await gradeSchool(1)
    const [student] = own.students
    await recite(own, student, 'FIRST', 'PASSED', { cancelledAt: new Date() })
    await recite(own, student, 'SECOND', 'NOT_PASSED')
    const body = await page(student)
    expect(body).not.toContain(`: ${recitation.PASSED}`)
    expect(body).toContain(`: ${recitation.NOT_PASSED}`)
    expect(body).toContain(semesters.SECOND)
    // A class that was a mistake does not show through its recitation
    await markAsMistake(student.membershipId)
    expect(await page(student)).not.toContain(`: ${recitation.NOT_PASSED}`)
  })

  it('has the overall grade with the names of its years', async () => {
    const own = await gradeSchool(1)
    const [student] = own.students
    await fill(own, student, 'a@1', 10, 20, '15')
    await release(own, student.e['a@1'])
    await passed(student.id, student.membershipId)
    const body = await page(student)
    expect(body).toContain('<bdi>75</bdi>')
    expect(body).toContain(texts.overallYears.replace('{years}', years[1]))
    expect(body).toContain(texts.onlySemester.replace('{semester}', semesters.FIRST))
    expect(body).not.toContain(texts.overallLater)
  })

  it('marks a repeat and keeps the older result under the earlier ones', async () => {
    const first = await gradeSchool(1)
    const [student] = first.students
    await fill(first, student, 'a@1', 10, 10, '10')
    await release(first, student.e['a@1'])
    await passed(student.id, student.membershipId)
    const again = await gradeSchool(0, ['a@1'], { start: 2027, tag: first.tag })
    const { enrollments } = await member(student.id, again.c, again.c.all, '2027-09-01')
    const before = await page(student)
    expect(before).toContain(texts.repeated)
    expect(before).not.toContain(texts.earlier)
    const id = enrollments[again.c.o['a@1']]
    for (const exam of Object.values(again.exams['a@1'])) await enter(again, id, exam, '30')
    await enter(again, id, ACTIVITIES, '18')
    await release(again, id)
    const after = await page(student)
    expect(after).toContain(texts.repeated)
    expect(after).toContain(texts.earlier)
    expect(after).toContain(first.c.name)
    expect(after).toContain('2026-2027')
  })
})

describe('the grades on the class page (12.6)', () => {
  const classPage = (id: string) => () => ClassPage({ params: Promise.resolve({ id }) })
  async function inClass(student: Pick<Student, 'id'>, of: School) {
    await logIn(student.id)
    return renderToStaticMarkup(await classPage(of.c.id)())
  }

  it('are those of this class, also after a repeat', async () => {
    const first = await gradeSchool(1)
    const [student] = first.students
    await fill(first, student, 'a@1', 10, 10, '10')
    await release(first, student.e['a@1'])
    await passed(student.id, student.membershipId)
    const again = await gradeSchool(0, ['a@1'], { start: 2027, tag: first.tag })
    await member(student.id, again.c, again.c.all, '2027-09-01')
    const body = await inClass(student, first)
    expect(body).toContain(texts.inClass)
    expect(body).toContain('<bdi>50</bdi>')
    expect(body).toContain(texts.failed)
    expect(findSecrets(body)).toEqual([])
  })

  it('say that the grades of a moved subject are in another class', async () => {
    const from = await gradeSchool(1)
    const [student] = from.students
    await fill(from, student, 'a@1', 10, 10, '10')
    const to = await gradeSchool(0, ['a@1'], from)
    await transfer(from, student, to, '2027-01-12')
    const body = await inClass(student, from)
    expect(body).toContain(texts.movedAway)
    expect(body).not.toContain('من 20')
    expect(await inClass(student, to)).toContain('20 من 40')
  })

  it('say nothing of a later class that was a mistake', async () => {
    const from = await gradeSchool(1)
    const [student] = from.students
    await fill(from, student, 'a@1', 10, 10, '10')
    const key = `${from.tag}a@1`
    const c = await klass(from.yearId, 1, [key], { [key]: from.c.o['a@1'] }) // The same offering
    const { membershipId } = await transfer(from, student, { ...from, c: { ...c, o: { 'a@1': c.o[key] } } }, '2027-01-12')
    expect(await inClass(student, from)).toContain(texts.movedAway)
    await saved(insist((confirmed) => markAddedByMistake(at(from.admin, '2027-01-13'), { membershipId, confirmed })))
    expect(await inClass(student, from)).not.toContain(texts.movedAway)
    // The page of the mistaken class is closed, and what it reads would be empty
    expect(await redirectOf(classPage(c.id))).toBe('/403')
    expect(await getStudentClassOfferings(student.id, c.id)).toEqual([])
    expect(await gradesInClass(db, student.id, c.id, NOW)).toEqual([])
  })

  it('show nothing of the class of another student', async () => {
    const own = await gradeSchool(1)
    const other = await gradeSchool(1)
    await logIn(own.students[0].id)
    for (const id of [other.c.id, crypto.randomUUID()]) expect(await redirectOf(classPage(id))).toBe('/403')
  })
})
