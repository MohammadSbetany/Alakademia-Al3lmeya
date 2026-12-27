import '../setup/next-mocks'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  endMembership, getAddStudentsPage, getClassStudents, getPlacementPage, getResultsPage, getSingleSubjectPage, getAcademicYear, getStudentClass, getStudentClasses, getStudentRecord, getStudentSubjects, getTeacherOffering, getTeacherOfferings, getTeacherRecitation, getTransferPage, transferStudent,
} from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { at, insist, klass, member, saved, user, year, type TestClass } from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'
const TODAY = '2031-02-10' // Semester 1 ended on January 15
const [FIQH, HADITH, NAHW] = ['فقه@1', 'حديث@2', 'نحو@2']
const REASON = 'سبب سري'

let admin: string
let [lastYear, thisYear] = ['', '']
beforeAll(async () => {
  // Only the date: the database needs the real timers
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T09:00:00Z`) })
  admin = await user('ADMIN', 'مدير')
  lastYear = await year(2029)
  thisYear = await year(2030)
})
afterAll(() => void vi.useRealTimers())

const assign = (offeringId: string, teacherId: string, endedOn?: string) =>
  db.teacherAssignment.create({
    data: {
      offeringId, teacherId, startedById: admin, startedOn: new Date(START),
      ...(endedOn && { endedOn: new Date(endedOn), endedById: admin }),
    },
  })
const recite = (studentId: string, result: 'PASSED' | 'NOT_PASSED', day: string, cancelledAt?: Date) =>
  db.year3Recitation.create({
    data: {
      id: crypto.randomUUID(), studentId, result, recitedOn: new Date(day), recordedById: admin,
      createdAt: new Date(day), cancelledAt,
    },
  })
const recordResult = async (studentId: string, id: string, result: 'PASSED' | 'STAYED') => {
  const action = await db.studentAction.create({ data: { studentId, createdAt: new Date() } })
  await db.classMembership.update({ where: { id }, data: { result, resultAt: new Date(), resultActionId: action.id } })
}
const leave = (membershipId: string) =>
  saved(endMembership(at(admin, TODAY), { membershipId, kind: 'REMOVED', reason: REASON, endedOn: TODAY }))
const mark = (membershipId: string) =>
  saved(markAddedByMistake(at(admin, TODAY), { membershipId, confirmed: [] }))

/** The names of all keys, also inside, so a new field cannot be sent by accident */
const keysOf = (value: unknown): string[] => {
  const keys = new Set<string>()
  JSON.stringify(value, (key, inner) => {
    if (!/^\d*$/.test(key) && inner !== undefined) keys.add(key)
    return inner
  })
  return [...keys].sort()
}

describe('teacher', () => {
  let teacher: string
  let [a, b] = [{} as TestClass, {} as TestClass]
  beforeEach(async () => {
    teacher = await user('TEACHER')
    a = await klass(thisYear, 1, [FIQH, HADITH])
    b = await klass(thisYear, 2, [HADITH], a.o)
  })
  const student = async (name: string, c: TestClass, offeringIds = c.all) => {
    const s = await user('STUDENT', name)
    return { s, ...(await member(s, c, offeringIds, START)) }
  }
  const namesOf = async (query: Record<string, unknown> = {}) =>
    (await getTeacherOffering(teacher, a.o[HADITH], query))!.students.map((row) => row.name.replace(/ \d+$/, ''))

  it('sees the offerings with an open assignment, the latest year first, with the number of students', async () => {
    const old = await klass(lastYear, 1, [NAHW])
    await assign(old.o[NAHW], teacher)
    await assign(a.o[HADITH], teacher)
    await assign(a.o[FIQH], teacher, '2030-10-01') // Ended
    await assign(a.o[FIQH], await user('TEACHER')) // Another teacher
    await student('أحمد', a)
    await student('بلال', b)
    await leave((await student('جمال', a)).id)

    const page = await getTeacherOfferings(teacher, {})
    expect(page).toEqual({
      offerings: [
        {
          id: a.o[HADITH], subject: 'حديث', semester: 'SECOND', year: '2030-2031', students: 2,
          classes: [{ name: a.name, studyYear: 1 }, { name: b.name, studyYear: 2 }].sort((x, y) => (x.name < y.name ? -1 : 1)),
        },
        {
          id: old.o[NAHW], subject: 'نحو', semester: 'SECOND', year: '2029-2030', students: 0,
          classes: [{ name: old.name, studyYear: 1 }],
        },
      ],
      page: 1,
      pages: 1,
    })
    const nobody = { offerings: [], page: 1, pages: 1 }
    expect(await getTeacherOfferings(await user('TEACHER'), { page: 'x' })).toEqual(nobody)
  })

  it('sees the students whose enrollment did not end early, and only their name and class', async () => {
    await assign(a.o[HADITH], teacher)
    const [ahmad, bilal] = [await student('أحمد', a), await student('بلال', b)]
    await student('خالد', a, [a.o[FIQH]]) // Does not take this subject
    await leave((await student('جمال', a)).id)
    await mark((await student('داود', a)).id)
    const finished = await student('هاني', a)
    await recordResult(finished.s, finished.id, 'PASSED')

    const page = (await getTeacherOffering(teacher, a.o[HADITH], {}))!
    expect(page.students).toEqual([
      { id: ahmad.s, name: expect.stringMatching(/^أحمد/), className: a.name },
      { id: bilal.s, name: expect.stringMatching(/^بلال/), className: b.name },
      { id: finished.s, name: expect.stringMatching(/^هاني/), className: a.name },
    ])
    expect(page.classes.map((c) => c.id).sort()).toEqual([a.id, b.id].sort())
    expect(page).toMatchObject({ id: a.o[HADITH], subject: 'حديث', semester: 'SECOND', year: '2030-2031' })
    expect(keysOf(page)).toEqual(
      ['className', 'classes', 'id', 'name', 'page', 'pages', 'search', 'semester', 'students', 'subject', 'subjectId', 'year']
    )
  })

  it('searches by name, but never by phone number, and filters by class', async () => {
    await assign(a.o[HADITH], teacher)
    await student('أحمد علي', a)
    await student('علي حسن', b)
    await student('سعيد', a)
    expect(await namesOf({ q: ' علي ' })).toEqual(['أحمد علي', 'علي حسن'])
    expect(await namesOf({ q: 'علي', class: b.id })).toEqual(['علي حسن'])
    expect(await namesOf({ class: a.id })).toEqual(['أحمد علي', 'سعيد'])
    // Every test user has this number
    for (const q of ['0599000000', '0599', '%', '_', 'لا أحد']) expect(await namesOf({ q })).toEqual([])
    // Values that no form sends count as not given
    const wrong = [{ q: ['علي'] }, { q: 'ا'.repeat(101) }, { class: NOBODY }, { class: 'x' }, { class: [a.id] }, { page: '-1' }]
    for (const query of wrong) expect(await namesOf(query)).toHaveLength(3)
    expect(await namesOf({ q: '\u0000' })).toBeInstanceOf(Array)
  })

  it('has 20 students per page', async () => {
    await assign(a.o[HADITH], teacher)
    for (let i = 0; i < 21; i++) await student('طالب', a)
    const [first, second] = [
      await getTeacherOffering(teacher, a.o[HADITH], {}), await getTeacherOffering(teacher, a.o[HADITH], { page: '2' }),
    ]
    expect([first!.students.length, second!.students.length, second!.page, second!.pages]).toEqual([20, 1, 2, 2])
    expect(new Set([...first!.students, ...second!.students].map((row) => row.id)).size).toBe(21)
    expect((await getTeacherOffering(teacher, a.o[HADITH], { page: '9' }))!.page).toBe(2)
  })

  it('sees only the recitation in use of a student of the offering', async () => {
    await assign(a.o[HADITH], teacher)
    const { s } = await student('أحمد', a)
    expect(await getTeacherRecitation(teacher, a.o[HADITH], s)).toEqual({
      name: expect.stringMatching(/^أحمد/), recitation: null,
    })
    await recite(s, 'NOT_PASSED', '2030-10-01')
    await recite(s, 'PASSED', '2030-11-01')
    await recite(s, 'NOT_PASSED', '2030-12-01', new Date())
    const found = await getTeacherRecitation(teacher, a.o[HADITH], s)
    expect(found!.recitation).toEqual({ result: 'PASSED', recitedOn: '2030-11-01' })
    expect(keysOf(found)).toEqual(['name', 'recitation', 'recitedOn', 'result'])
  })

  it('gets the same answer for a wrong ID, a forbidden one and a text that is no ID', async () => {
    await assign(a.o[HADITH], teacher)
    await assign(a.o[FIQH], teacher, '2030-10-01')
    const [{ s }, stranger, left] = [await student('أحمد', a), await student('بلال', a, [a.o[FIQH]]), await student('جمال', a)]
    await leave(left.id)
    for (const id of [a.o[FIQH], a.id, NOBODY, 'x', '', '\u0000']) {
      expect(await getTeacherOffering(teacher, id, {})).toBeNull()
      expect(await getTeacherRecitation(teacher, id, s)).toBeNull()
    }
    for (const id of [stranger.s, left.s, admin, teacher, NOBODY, 'x', '', '\u0000']) {
      expect(await getTeacherRecitation(teacher, a.o[HADITH], id)).toBeNull()
    }
    // Another teacher, and a person of another role
    for (const id of [await user('TEACHER'), s, admin]) {
      expect(await getTeacherOffering(id, a.o[HADITH], {})).toBeNull()
      expect(await getTeacherRecitation(id, a.o[HADITH], s)).toBeNull()
      expect((await getTeacherOfferings(id, {})).offerings).toEqual([])
    }
  })
})

describe('student', () => {
  let s: string
  beforeEach(async () => {
    s = await user('STUDENT')
  })
  const classesOf = async (id = s) =>
    (await getStudentClasses(id)).map((c) => [c.name, c.label, ...c.subjects].join(' '))
  const currentOf = async (id = s) =>
    (await getStudentSubjects(id))!.semesters.flatMap((semester) =>
      semester.subjects.map((x) => `${semester.semester} ${x.subject} ${x.className}${x.repeatOf ? ` إعادة ${x.repeatOf}` : ''}`)
    )

  it('sees every class once with one label, the newest year first', async () => {
    const [old, repeated] = [await klass(lastYear, 1, [FIQH]), await klass(thisYear, 1, [FIQH, HADITH])]
    const [single, wrong] = [await klass(thisYear, 2, [NAHW, 'صرف@2']), await klass(thisYear, 1, [HADITH])]
    const { id } = await member(s, old, old.all, '2029-09-01')
    await recordResult(s, id, 'STAYED')
    await member(s, repeated, repeated.all, START, { leftOn: '2030-10-01' })
    await member(s, repeated, repeated.all, '2030-11-01')
    await member(s, single, [single.o[NAHW]], '2030-12-01', { kind: 'SUBJECT_ONLY' })
    await mark((await member(s, wrong, wrong.all, '2030-12-02', { kind: 'SUBJECT_ONLY' })).id)
    const other = await user('STUDENT')
    await member(other, wrong, wrong.all, START)

    expect(await getStudentClasses(s)).toEqual([
      // Only the class with single subjects has them in the list (17.4)
      { id: single.id, name: single.name, studyYear: 2, year: '2030-2031', label: 'CURRENT', subjects: ['نحو'] },
      { id: repeated.id, name: repeated.name, studyYear: 1, year: '2030-2031', label: 'CURRENT', subjects: [] },
      { id: old.id, name: old.name, studyYear: 1, year: '2029-2030', label: 'STAYED', subjects: [] },
    ])
    expect(await getStudentClass(s, repeated.id)).toEqual({
      id: repeated.id, name: repeated.name, studyYear: 1, year: '2030-2031', label: 'CURRENT', subjects: ['حديث', 'فقه'],
    })
    // Marked as a mistake, a class of another student, unknown, and no ID
    for (const id of [wrong.id, old.o[FIQH], NOBODY, 'x', '', '\u0000']) expect(await getStudentClass(s, id)).toBeNull()
    expect(await getStudentClass(other, repeated.id)).toBeNull()
    expect(await getStudentClasses(NOBODY)).toEqual([])
    expect(await getStudentClass(NOBODY, old.id)).toBeNull()
    expect(await classesOf(await user('STUDENT'))).toEqual([])
  })

  it('sees the class that was left with its subjects, but no action, reason or person', async () => {
    const a = await klass(thisYear, 1, [HADITH, NAHW])
    const b = await klass(thisYear, 1, [HADITH, 'صرف@2'], a.o)
    const { id } = await member(s, a, a.all, START)
    const input = { membershipId: id, classId: b.id, offeringIds: [], date: TODAY, singles: [] }
    const moved = await saved(insist((confirmed) => transferStudent(at(admin, TODAY), { ...input, confirmed })))
    expect((await getStudentClass(s, a.id))!.subjects).toEqual(['حديث', 'نحو']) // One of them moved to the new class
    expect((await getStudentClass(s, b.id))!.subjects).toEqual(['حديث'])
    await leave(moved.membershipId)
    expect((await classesOf()).sort()).toEqual([`${a.name} LEFT`, `${b.name} LEFT`].sort())

    await recite(s, 'PASSED', '2030-11-01')
    const everything = [
      await getStudentClasses(s), await getStudentClass(s, a.id), await getStudentClass(s, b.id), await getStudentSubjects(s),
    ]
    const text = JSON.stringify(everything)
    for (const secret of [REASON, 'مدير', 'REMOVED', 'TRANSFERRED', admin, id, '0599000000', '0000"']) {
      expect(text).not.toContain(secret)
    }
    expect(keysOf(everything)).toEqual([
      'id', 'label', 'leftOut', 'name', 'recitation', 'recitedOn', 'result', 'semesters', 'studyYear', 'subjects', 'year',
    ])
  })

  it('sees the current subjects by semester, and no class that was left or has a result', async () => {
    const [current, left] = [await klass(thisYear, 2, [FIQH, HADITH, NAHW]), await klass(thisYear, 1, ['صرف@2'])]
    const finished = await klass(thisYear, 3, ['بلاغة@2'])
    const next = await klass(await year(2031), 3, [FIQH])
    await member(s, current, current.all, START)
    await member(s, next, next.all, TODAY, { kind: 'SUBJECT_ONLY', source: 'ADMIN', studyYear: 2 })
    await leave((await member(s, left, left.all, START, { kind: 'SUBJECT_ONLY', source: 'ADMIN' })).id)
    const { id } = await member(s, finished, finished.all, START, { kind: 'SUBJECT_ONLY', source: 'ADMIN' })
    await recordResult(s, id, 'PASSED')

    // Semester 1 of this year has ended, and the next year has not started
    expect((await getStudentSubjects(s))!.semesters).toEqual([
      {
        year: '2030-2031', semester: 'SECOND', startsOn: '2031-02-01', endsOn: '2031-06-30',
        subjects: [
          { subject: 'حديث', className: current.name, repeatOf: null },
          { subject: 'نحو', className: current.name, repeatOf: null },
        ],
      },
      {
        year: '2031-2032', semester: 'FIRST', startsOn: '2031-09-01', endsOn: '2032-01-15',
        subjects: [{ subject: 'فقه', className: next.name, repeatOf: 2 }], // Taken in semester 1
      },
    ])
  })

  it('sees repeats with their year, subjects left out and the recitation in use', async () => {
    const [old, now] = [await klass(lastYear, 1, [HADITH, 'عقيدة@1']), await klass(thisYear, 2, [HADITH, NAHW])]
    const { id } = await member(s, old, [old.o[HADITH]], '2029-09-01')
    await recordResult(s, id, 'PASSED')
    await member(s, now, now.all, START, { source: 'REPEAT', studyYear: 1 })
    await recite(s, 'PASSED', '2030-10-01')
    await recite(s, 'NOT_PASSED', '2030-11-01')
    const page = (await getStudentSubjects(s))!
    expect(await currentOf()).toEqual([`SECOND حديث ${now.name} إعادة 1`, `SECOND نحو ${now.name}`])
    expect(page.leftOut).toEqual([{ subject: 'عقيدة', studyYear: 1 }])
    expect(page.recitation).toEqual({ result: 'NOT_PASSED', recitedOn: '2030-11-01' })
    expect(keysOf(page)).toEqual([
      'className', 'endsOn', 'leftOut', 'recitation', 'recitedOn', 'repeatOf', 'result', 'semester', 'semesters',
      'startsOn', 'studyYear', 'subject', 'subjects', 'year',
    ])
  })

  it('has empty lists without a class', async () => {
    expect(await getStudentSubjects(s)).toEqual({ semesters: [], leftOut: [], recitation: null })
    expect(await getStudentSubjects(NOBODY)).toBeNull()
  })
})

describe('an ID in capital letters', () => {
  // The database finds it, but in the code it is not equal to the ID of a row
  it('gives the same page as in small letters', async () => {
    const c = await klass(thisYear, 1, [FIQH, HADITH])
    const next = await klass(await year(2040), 2, [HADITH])
    await db.class.update({ where: { id: c.id }, data: { nextClassId: next.id } })
    const [s, passed] = [await user('STUDENT'), await user('STUDENT')]
    await member(s, c, c.all, START)
    await recordResult(passed, (await member(passed, c, c.all, START)).id, 'PASSED')
    const pages = {
      getAddStudentsPage: (id: string) => getAddStudentsPage(id, {}, ''),
      getClassStudents: (id: string) => getClassStudents(id, {}, ''),
      getResultsPage: (id: string) => getResultsPage(id, {}),
      getStudentClass: (id: string) => getStudentClass(s, id),
    }
    const ofStudent = {
      getStudentRecord,
      getTransferPage: (id: string) => getTransferPage(id, { class: next.id }),
      getSingleSubjectPage: (id: string) => getSingleSubjectPage(id, {}),
      getPlacementPage: (id: string) => getPlacementPage(id, {}),
    }
    const cases = [[thisYear, { getAcademicYear }], [c.id, pages], [s, ofStudent], [passed, ofStudent]] as const
    for (const [id, views] of cases) {
      for (const [name, view] of Object.entries(views)) {
        const small = await view(id)
        expect([name, small]).not.toEqual([name, null])
        expect([name, await view(id.toUpperCase()).catch(String)]).toEqual([name, small])
      }
    }
  })
})
