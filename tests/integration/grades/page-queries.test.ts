import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { endMembership } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import {
  activitiesPage, adminGrades, adminRecitations, enrollmentPage, offeringHead, percentagesPage, recordGrades, releasePage, teacherGrades,
  teacherRecitations, type Viewer,
} from '@/lib/db/queries/grade-pages'
import { ACTIVITIES } from '@/lib/grades'
import { saveActivities } from '@/lib/grades/activities'
import { fillWithZero, releaseGrades, saveAdminGrade } from '@/lib/grades/operations'
import { changeSemesterRecitation, recordRecitations, setRequiredHizb } from '@/lib/grades/recitations'
import { at, insist, passed, saved } from '../academics/world'
import { findSecrets } from '../setup/no-secrets'
import { asAdmin, asTeacher, enter, fill, gradeSchool, gradeStudent, NOW, release, sit, transfer, type School } from './world'

const KEY = 'a@1'
const teacherOf = (s: School): Viewer => ({ id: s.teacher, role: 'TEACHER' })
const ADMIN: Viewer = { id: randomUUID(), role: 'ADMIN' }
const WRONG = ['x', '', randomUUID()]
/** Neither a phone number nor any part of an ID number. The world gives everybody 0599000000 and ****0000 */
const isClean = (data: unknown) => {
  expect(findSecrets(data)).toEqual([])
  expect(JSON.stringify(data)).not.toMatch(/0599|phone|idNumber|Last4|hmac/i)
}
const endTeaching = (s: School) =>
  db.teacherAssignment.updateMany({ where: { teacherId: s.teacher }, data: { endedOn: new Date('2027-06-01'), endedById: s.admin } })

describe('a teacher', () => {
  let s: School
  let ids: string[]
  beforeAll(async () => {
    s = await gradeSchool(2)
    ids = s.students.map(({ id }) => id)
    await fill(s, s.students[0], KEY, 10, 20, '15')
  })
  const grades = (teacherId = s.teacher, offeringId = s.c.o[KEY], students = ids) => teacherGrades(db, teacherId, offeringId, students, NOW)

  it('sees the parts and grades of the own offering, with fixed fields only (13.1, 13.3)', async () => {
    const found = await grades()
    expect(Object.keys(found).sort()).toEqual([...ids].sort())
    const { row, recitation } = found[ids[0]]
    expect(Object.keys(row).sort()).toEqual(['enrollmentId', 'grade', 'parts', 'passed', 'released', 'studentId'])
    expect(Object.keys(row.parts[0]).sort()).toEqual(['grade', 'key', 'moved', 'name', 'notCounted', 'notSubmitted', 'percentage'])
    expect(row.parts.map((p) => p.grade)).toEqual(['20', '40', '15'])
    expect(recitation).toEqual({ state: 'MISSING' })
    isClean(found)
  })

  it('gets nothing about a student of another offering, or one who left (13.3)', async () => {
    const other = await gradeSchool(1)
    expect(await grades(s.teacher, s.c.o[KEY], [other.students[0].id, 'x'])).toEqual({})
    // Also when both offerings have the same teacher
    const start = { startedOn: new Date('2026-09-01'), startedById: s.admin }
    await db.teacherAssignment.create({ data: { offeringId: other.c.o[KEY], teacherId: s.teacher, ...start } })
    expect(Object.keys(await grades(s.teacher, other.c.o[KEY], [other.students[0].id]))).toHaveLength(1)
    expect(await grades(s.teacher, s.c.o[KEY], [other.students[0].id])).toEqual({})
    const gone = await gradeStudent(s)
    await saved(endMembership(at(s.admin, '2026-12-01'), { membershipId: gone.membershipId, kind: 'LEFT', reason: 'x', endedOn: '2026-12-01' }))
    expect(await grades(s.teacher, s.c.o[KEY], [gone.id])).toEqual({})
    expect((await activitiesPage(db, teacherOf(s), s.c.o[KEY], NOW))!.rows.map((r) => r.id)).not.toContain(gone.e[KEY])
  })

  it('gets nothing without an open assignment, and the same for a wrong ID (14.3, 14.4)', async () => {
    const all = async (viewer: Viewer, id: string) => [
      await grades(viewer.id, id), await activitiesPage(db, viewer, id, NOW), await teacherRecitations(db, viewer.id, id, NOW), await offeringHead(db, viewer, id),
    ]
    const nothing = [{}, null, null, null]
    const other = await gradeSchool(1)
    for (const id of [other.c.o[KEY], ...WRONG]) expect(await all(teacherOf(s), id)).toEqual(nothing)
    expect(await all(teacherOf(other), other.c.o[KEY])).not.toContain(null)
    await endTeaching(other)
    expect(await all(teacherOf(other), other.c.o[KEY])).toEqual(nothing)
    // The role alone opens nothing
    expect(await all({ id: s.admin, role: 'TEACHER' }, s.c.o[KEY])).toEqual(nothing)
  })
})

describe('the form of the activities', () => {
  it('has every student with the exact saved value, which saveActivities() takes back (4.6, 4.9)', async () => {
    const s = await gradeSchool(4)
    const [one, two, three, four] = s.students
    await enter(s, four.e[KEY], ACTIVITIES, '17.25')
    await enter(s, one.e[KEY], ACTIVITIES, '17.5')
    await fill(s, two, KEY, 20, 20, '17.25')
    await release(s, two.e[KEY])
    for (const viewer of [teacherOf(s), ADMIN]) {
      const page = (await activitiesPage(db, viewer, s.c.o[KEY], NOW))!
      expect(page.percentage).toBe('20')
      const of = (id: string) => page.rows.find((r) => r.id === id)
      expect(of(one.e[KEY])).toMatchObject({ value: '35/2', text: '17.5', released: false, className: s.c.name })
      // No field any more, so the same text as on every other page (5.5)
      expect(of(two.e[KEY])).toMatchObject({ text: '17.3', released: true })
      expect(of(three.e[KEY])).toMatchObject({ value: null, text: '' })
      expect(of(four.e[KEY])).toMatchObject({ value: '69/4', text: '17.25', released: false }) // In a field: what was typed
      expect(page.rows.map((r) => r.name)).toEqual(page.rows.map((r) => r.name).sort())
      isClean(page)
    }
    const page = (await activitiesPage(db, teacherOf(s), s.c.o[KEY], NOW))!
    const grades = page.rows.filter((r) => !r.released).map((r) => ({ id: r.id, value: '12', seen: [r.value] }))
    expect(await saved(saveActivities(asTeacher(s.teacher), { offeringId: s.c.o[KEY], percentage: page.percentage, grades }))).toMatchObject({ saved: true })
  })

  it('says 0 when the activities do not count (4.12)', async () => {
    const s = await gradeSchool(1)
    await db.offering.update({ where: { id: s.c.o[KEY] }, data: { activitiesPercentage: 0 } })
    expect(await activitiesPage(db, ADMIN, s.c.o[KEY], NOW)).toMatchObject({ percentage: '0', rows: [{ value: null, text: '' }] })
  })
})

describe('admin', () => {
  it('sees all students of an offering in pages of 20, those who left at the end (13.4, 13.7)', async () => {
    const s = await gradeSchool(21)
    const [gone, mistake] = s.students
    await fill(s, gone, KEY, 10, 10, '10')
    await saved(endMembership(at(s.admin, '2026-12-15'), { membershipId: gone.membershipId, kind: 'LEFT', reason: 'x', endedOn: '2026-12-15' }))
    await saved(insist((confirmed) => markAddedByMistake(at(s.admin, '2027-06-15'), { membershipId: mistake.membershipId, confirmed })))
    const first = (await adminGrades(db, s.c.o[KEY], 1, NOW))!
    expect([first.students.length, first.page, first.pages]).toEqual([20, 1, 2])
    expect(first.students.slice(0, 19).every((x) => x.row.state === 'NOT_READY')).toBe(true)
    const last = (await adminGrades(db, s.c.o[KEY], 99, NOW))!
    expect([last.students.length, last.page]).toEqual([1, 2])
    expect([first.students[19], last.students[0]].map((x) => x.row.state).sort()).toEqual(['ENDED', 'MISTAKE'])
    expect(first.percentages).toMatchObject({ total: '100', isFull: true, parts: [{ percentage: '40' }, { percentage: '40' }, { key: ACTIVITIES, percentage: '20' }] })
    isClean([first, last])
    for (const id of WRONG) expect([await adminGrades(db, id, 1, NOW), await percentagesPage(db, id, NOW)]).toEqual([null, null])
  })

  it('sees source, person, time and all earlier values of one student (13.4)', async () => {
    const s = await gradeSchool(1)
    const [student] = s.students
    const id = student.e[KEY]
    const { midterm } = s.exams[KEY]
    await sit(student.id, midterm, 10)
    await sit(student.id, s.exams[KEY].final, 20)
    await saved(saveActivities(asTeacher(s.teacher, new Date('2027-06-15T09:00:00Z')), { offeringId: s.c.o[KEY], percentage: '20', grades: [{ id, value: '12', seen: [null] }] }))
    await enter(s, id, ACTIVITIES, '17')
    const partOf = async (key: string) => (await enrollmentPage(db, id, NOW))!.parts.find((p) => p.key === key)!
    const names = Object.fromEntries((await db.user.findMany({ where: { id: { in: [s.admin, s.teacher] } } })).map((u) => [u.id, u.fullName]))
    expect(await partOf(ACTIVITIES)).toMatchObject({
      source: 'ACTIVITIES', grade: '17', entered: true, examResult: null,
      history: [
        { source: 'ACTIVITIES', grade: '17 من 20', by: names[s.admin], at: NOW },
        { source: 'ACTIVITIES', grade: '12 من 20', by: names[s.teacher], at: new Date('2027-06-15T09:00:00Z') },
      ],
    })
    // Nobody saved the result of an exam before a release
    expect(await partOf(midterm)).toMatchObject({ source: 'RESULT', points: '10 من 20', entered: false, examResult: null, history: [] })
    await release(s, id)
    expect((await partOf(midterm)).history).toMatchObject([{ source: 'RESULT', grade: '10 من 20', by: names[s.admin] }])
    expect((await enrollmentPage(db, id, NOW))!.releases).toMatchObject([{ releasedBy: names[s.admin], endedAt: null, endedBy: null }])

    // What the page shows goes back to saveAdminGrade(), also the result behind the admin grade
    const later = asAdmin(s.admin, new Date(NOW.getTime() + 1000))
    const save = async (value: string) => {
      const { entry, result } = await partOf(midterm)
      return saved(insist((confirmed) => saveAdminGrade(later, { enrollmentId: id, part: midterm, seen: entry, seenResult: result, value, confirmed })))
    }
    await save('35')
    const behind = await partOf(midterm)
    expect(behind).toMatchObject({ source: 'ADMIN', grade: '35', entered: true, examResult: { source: 'RESULT', points: '10 من 20' } })
    expect(behind.history.map((h) => h.grade)).toEqual(['35 من 40', '10 من 20'])
    await save('')
    expect((await partOf(midterm)).history[0]).toMatchObject({ source: null, grade: null })
    isClean(await enrollmentPage(db, id, NOW))
    for (const wrong of WRONG) expect(await enrollmentPage(db, wrong, NOW)).toBeNull()
  })

  it('finds the old class of a moved grade (8.5)', async () => {
    const s = await gradeSchool(1)
    const [student] = s.students
    await sit(student.id, s.exams[KEY].midterm, 10)
    const to = await gradeSchool(0, [KEY], s)
    const moved = await transfer(s, student, to, '2027-01-12')
    const page = (await enrollmentPage(db, moved.e[KEY], NOW))!
    expect(page.movedFrom).toEqual({ id: student.e[KEY], className: s.c.name })
    expect(page.parts[0]).toMatchObject({ source: 'MOVED', movedFrom: s.c.name, points: '10 من 20' })
    expect(await enrollmentPage(db, student.e[KEY], NOW)).toMatchObject({ row: { state: 'ENDED' }, endedOn: '2027-01-12', movedFrom: null })
  })
})

describe('the release page', () => {
  it('has the three numbers, the missing parts, and what the operations take back (6.2, 6.5)', async () => {
    const s = await gradeSchool(3)
    const [ready, missing, final] = s.students
    const offeringId = s.c.o[KEY]
    await fill(s, ready, KEY, 10, 20, '15')
    await fill(s, final, KEY, 10, 20, '15')
    await release(s, final.e[KEY])
    await sit(missing.id, s.exams[KEY].midterm, 10)
    const find = async (extra = {}) => (await releasePage(db, { classId: s.c.id, ready: false, page: 1, ...extra }, NOW)).offerings
    const [row] = await find()
    expect(row).toMatchObject({
      id: offeringId, total: '100', isFull: true, classes: [s.c.name], released: 1,
      ready: [{ enrollmentId: ready.e[KEY], className: s.c.name }],
      notReady: [{ enrollmentId: missing.e[KEY], missing: [{ key: ACTIVITIES }] }], // The final has 0: nothing submitted
    })
    isClean(row)
    expect(await find({ ready: true })).toHaveLength(1)
    expect(await find({ semester: 'SECOND' })).toEqual([])
    expect(await find({ academicYearId: randomUUID() })).toEqual([])
    expect(await find({ classId: randomUUID() })).toEqual([])

    await saved(insist((confirmed) => releaseGrades(asAdmin(s.admin), {
      offerings: [{ offeringId, ready: row.ready.map((x) => x.enrollmentId) }], confirmed,
    })))
    expect(await find({ ready: true })).toEqual([])
    await saved(insist((confirmed) => fillWithZero(asAdmin(s.admin), {
      offeringId, missing: Object.fromEntries(row.notReady.map((x) => [x.enrollmentId, x.missing.map((p) => p.key)])), confirmed,
    })))
    expect((await find({ ready: true }))[0]).toMatchObject({ released: 2, notReady: [], ready: [{ enrollmentId: missing.e[KEY] }] })
  })

  it('has 10 offerings on a page of the release, because each has the names of all its students (13.7)', async () => {
    const keys = Array.from({ length: 12 }, (_, i) => `صفحة${i}@1`)
    const many = await gradeSchool(1, keys)
    const at = (page: number) => releasePage(db, { classId: many.c.id, ready: false, page }, NOW)
    const [first, second] = [await at(1), await at(2)]
    expect([first.offerings.length, second.offerings.length, first.pages]).toEqual([10, 2, 2])
    expect(new Set([...first.offerings, ...second.offerings].map(({ id }) => id))).toEqual(new Set(many.c.all))
  })
})

describe('the semester recitation', () => {
  it('is on the pages of the teacher and of admin, by the main class (11.6, 11.7, 11.9)', async () => {
    const s = await gradeSchool(2)
    const [one, two] = s.students
    const offeringId = s.c.o[KEY]
    const page = async () => (await teacherRecitations(db, s.teacher, offeringId, NOW))!
    expect((await page()).groups).toMatchObject([{ classId: s.c.id, hizb: null, students: [{ recorded: null }, { recorded: null }] }])
    await saved(setRequiredHizb(asAdmin(s.admin), { studyYear: 1, semester: 'FIRST', seen: [], numbers: [3, 4] }))
    const [group] = (await page()).groups
    await saved(recordRecitations(asTeacher(s.teacher), {
      classId: group.classId, semester: (await page()).offering.semester, recitedOn: '2027-06-01', hizb: group.hizb!,
      results: [{ studentId: one.id, result: 'NOT_PASSED' }],
    }))
    expect((await page()).groups[0].students.find((x) => x.id === one.id)!.recorded).toEqual({ hizb: [3, 4], result: 'NOT_PASSED', recitedOn: '2027-06-01' })
    expect((await teacherGrades(db, s.teacher, offeringId, [one.id, two.id], NOW))[one.id].recitation).toEqual({ state: 'RECORDED', hizb: [3, 4], result: 'NOT_PASSED' })
    expect((await adminGrades(db, offeringId, 1, NOW))!.students.map((x) => x.recitation.state).sort()).toEqual(['MISSING', 'RECORDED'])
    isClean(await page())

    const admin = async () => (await adminRecitations(db, s.c.id, 'FIRST', NOW))!
    const [entry] = (await admin()).students.find((x) => x.id === one.id)!.entries
    await saved(changeSemesterRecitation(asAdmin(s.admin), {
      id: entry.id, seen: { result: entry.result, recitedOn: entry.recitedOn }, result: 'PASSED', recitedOn: '2027-06-02',
    }))
    expect((await admin()).students.find((x) => x.id === one.id)).toMatchObject({
      recorded: { result: 'PASSED' }, entries: [{ result: 'PASSED', cancelled: false, changes: [{ result: 'NOT_PASSED', recitedOn: '2027-06-01' }] }],
    })
    expect(await adminRecitations(db, s.c.id, 'SECOND', NOW)).toMatchObject({ hizb: null, started: true, students: [{ entries: [] }, { entries: [] }] })
    expect((await adminRecitations(db, s.c.id, 'SECOND', new Date('2026-12-01T09:00:00Z')))!.started).toBe(false)
    isClean(await admin())
    for (const id of WRONG) expect(await adminRecitations(db, id, 'FIRST', NOW)).toBeNull()

    // A teacher learns neither who recorded a result nor its old values
    expect(JSON.stringify([await page(), await teacherGrades(db, s.teacher, offeringId, [one.id], NOW)])).not.toMatch(/TEACHER|ADMIN|changes|by"/)
  })
})

describe('the academic record (13.5)', () => {
  it('has the averages, every enrollment and the recitations of one student', async () => {
    const s = await gradeSchool(1, ['a@1', 'b@2'])
    const [student] = s.students
    await fill(s, student, 'a@1', 10, 10, '10')
    await release(s, student.e['a@1'])
    await enter(s, student.e['b@2'], ACTIVITIES, '12')
    const record = (await recordGrades(db, student.id, NOW))!
    expect(record).toMatchObject({
      overall: null, finishedYears: [], recitations: [],
      years: [{ studyYear: 1, partial: true, grade: '50', semesters: [
        { semester: 'SECOND', grade: null, counted: 0, of: 1, subjects: [{ countingId: null, latestId: student.e['b@2'] }] },
        { semester: 'FIRST', grade: '50', counted: 1, of: 1, subjects: [{ countingId: student.e['a@1'], earlierIds: [] }] },
      ] }],
    })
    expect(Object.keys(record.rows).sort()).toEqual(Object.values(student.e).sort())
    isClean(record)
    await fill(s, student, 'b@2', 20, 20, '20')
    await release(s, student.e['b@2'])
    await passed(student.id, student.membershipId)
    expect(await recordGrades(db, student.id, NOW)).toMatchObject({ overall: '75', finishedYears: [1] })
    for (const id of WRONG) expect(await recordGrades(db, id, NOW)).toBeNull()
  })
})
