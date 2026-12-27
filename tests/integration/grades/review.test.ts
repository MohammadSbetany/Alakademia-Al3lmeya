import { describe, expect, it } from 'vitest'
import { endMembership, transferStudent } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { runChange } from '@/lib/academics/change'
import { db } from '@/lib/db'
import { gradesInClass, gradesOfStudent } from '@/lib/db/queries/student-grades'
import { withGradeEffects } from '@/lib/grades/effects'
import { lockSubjects } from '@/lib/grades/locks'
import { changePassMark, changePercentages, saveAdminGrade } from '@/lib/grades/operations'
import { recordRecitations, setRequiredHizb } from '@/lib/grades/recitations'
import { adminRow, teacherRow } from '@/lib/grades/staff-view'
import { ACTIVITIES } from '@/lib/grades'
import { at, codes, confirm, entriesOf, insist, klass, member, passed, saved, unchanged } from '../academics/world'
import {
  asAdmin, enter, factOf, fill, gradeExam, gradeSchool, newMakeup, NOW, parts, release, sit, transfer, undoTransfer, type School,
} from './world'

// The independent review of tasks 1 to 13 and 23. The expected numbers were calculated by hand from the requirements

const inClass = async (studentId: string, s: Pick<School, 'c'>, now = NOW) => gradesInClass(db, studentId, s.c.id, now)
const page = (studentId: string, now = NOW) => gradesOfStudent(db, studentId, now)
const entryOf = async (enrollmentId: string, part: string) => adminRow(await factOf(enrollmentId)).parts.find((p) => p.key === part)!.entry

describe('a hidden admin grade leaves no sign (12.3, 12.7, 14.5, 13.3)', () => {
  it('a grade from the old class stays visible behind it, also after two transfers', async () => {
    const first = await gradeSchool(1)
    const [second, third] = [await gradeSchool(0, ['a@1'], first), await gradeSchool(0, ['a@1'], first)]
    const [student] = first.students
    await sit(student.id, first.exams['a@1'].midterm, 10)
    const middle = await transfer(first, student, second, '2027-01-12')
    // The midterm of the new classes has no results yet
    for (const s of [second, third]) {
      await db.exam.update({ where: { id: s.exams['a@1'].midterm }, data: { startsAt: new Date('2027-06-21T09:00:00Z'), endsAt: new Date('2027-06-21T12:00:00Z') } })
    }
    const all = async (id: string, s: School) => JSON.stringify([await page(student.id), await inClass(student.id, s), teacherRow(await factOf(id))])
    const before = await all(middle.e['a@1'], second)
    expect(before).toContain('"grade":"20"')
    await saved(saveAdminGrade(asAdmin(first.admin), {
      enrollmentId: middle.e['a@1'], part: second.exams['a@1'].midterm, seen: await entryOf(middle.e['a@1'], second.exams['a@1'].midterm), seenResult: null, value: '33', confirmed: [],
    }))
    expect(await parts(middle.e['a@1'])).toContain('ADMIN 33/40')
    expect(await all(middle.e['a@1'], second)).toBe(before)

    const last = await transfer(second, middle, third, '2027-01-14')
    expect(await parts(last.e['a@1'])).toContain('MOVED 33/40')
    expect(JSON.stringify([await page(student.id), teacherRow(await factOf(last.e['a@1']))])).toContain('"grade":"20"')
    expect(JSON.stringify([await page(student.id), teacherRow(await factOf(last.e['a@1']))])).not.toContain('"grade":"33"')
  })
})

describe('a student who left', () => {
  it('sees no exam that came after that day, like in the list of own exams (brief, exam-taking 1.2)', async () => {
    const s = await gradeSchool()
    const [student] = s.students
    const exam = { admin: s.admin, offeringId: s.c.o['a@1'] }
    const early = await gradeExam(exam, 'ADDITIONAL', '5', '2026-10-10')
    const sat = await gradeExam(exam, 'ADDITIONAL', '5', '2026-12-01')
    await sit(student.id, sat, 10)
    await saved(endMembership(at(s.admin, '2026-11-20'), { membershipId: student.membershipId, kind: 'LEFT', reason: 'x', endedOn: '2026-11-20' }))
    const late = await gradeExam(exam, 'ADDITIONAL', '7.5', '2026-12-20')
    for (const [id, name] of [[early, 'مبكر'], [sat, 'مقدَّم'], [late, 'متأخر']]) await db.exam.update({ where: { id }, data: { name } })
    const text = JSON.stringify(await inClass(student.id, s))
    expect(text).toContain('مبكر')
    expect(text).toContain('مقدَّم')
    expect(text).not.toContain('متأخر')
    expect(text).not.toContain('7.5')
  })

  it('of a class that was a mistake after a shared subject moved there: the first class does not speak of another one (12.10)', async () => {
    const s = await gradeSchool()
    const [student] = s.students
    await sit(student.id, s.exams['a@1'].midterm, 10)
    const key = `${s.tag}a@1`
    const c = await klass(s.yearId, 1, [key], { [key]: s.c.o['a@1'] })
    const { membershipId } = await saved(insist((confirmed) => transferStudent(at(s.admin, '2027-01-12'), {
      membershipId: student.membershipId, classId: c.id, offeringIds: c.all, date: '2027-01-12', confirmed,
    })))
    await saved(insist((confirmed) => markAddedByMistake(at(s.admin, '2027-01-13'), { membershipId, confirmed })))
    expect(await inClass(student.id, { c })).toEqual([])
    expect(await inClass(student.id, s)).toMatchObject([{ view: { state: 'PARTIAL', grade: expect.stringContaining('20 من 40') } }])
  })
})

describe('an old page of an admin grade is refused (15.8, AS 20.10)', () => {
  it('when the percentage changed: "17 of 20" must not become 17 of 40', async () => {
    const s = await gradeSchool()
    const id = s.students[0].e['a@1']
    const seen = await entryOf(id, ACTIVITIES)
    await db.offering.update({ where: { id: s.c.o['a@1'] }, data: { activitiesPercentage: '40' } })
    const save = (page: string) => saveAdminGrade(asAdmin(s.admin), { enrollmentId: id, part: ACTIVITIES, seen: page, seenResult: null, value: '17', confirmed: [] })
    expect(codes(await unchanged(() => save(seen)))).toBe('academics.staleData')
    await saved(save(await entryOf(id, ACTIVITIES)))
  })
})

it('the entry of a new pass mark has the confirmed W52 of each student, without a name (AS 1.9, 15.2)', async () => {
  const s = await gradeSchool(2, ['a@1'], { start: 2033 })
  for (const student of s.students) {
    await fill(s, student, 'a@1', 10, 20, '15')
    await release(s, student.e['a@1'])
  }
  const [{ id, membershipId }] = s.students
  await passed(id, membershipId)
  const { entries } = await entriesOf(() => confirm('W49 W50 W52', (confirmed) =>
    changePassMark(asAdmin(s.admin), { academicYearId: s.yearId, seen: 60, passMark: '76', confirmed })))
  expect(entries).toMatchObject([{ action: 'pass_mark_changed', details: { warnings: [
    { code: 'W49', params: { count: 2 } }, { code: 'W50', params: { count: 2 } }, { code: 'W52', studentId: id, params: { label: 'PASSED' } },
  ] } }])
  expect(JSON.stringify(entries)).not.toContain('STUDENT')
})

it('an exam that was cancelled during the release comes back with its present result, not with that of an earlier release (2.10)', async () => {
  const s = await gradeSchool()
  const [student] = s.students
  const id = student.e['a@1']
  const { midterm } = s.exams['a@1']
  await fill(s, student, 'a@1', 10, 20, '15')
  await release(s, id)
  await db.gradeRelease.updateMany({ where: { enrollmentId: id }, data: { endedAt: NOW, endedById: s.admin } })
  // A makeup exam after the first release, with all points
  await db.exam.update({ where: { id: midterm }, data: { releasedAt: new Date('2026-11-12T09:00:00Z') } })
  const makeup = await newMakeup(s, student.id, midterm, '2026-12-01T09:00:00Z', '2026-12-01T12:00:00Z')
  await sit(student.id, midterm, 20, { id: makeup, at: new Date('2026-12-01T09:00:00Z') })
  expect(await parts(id)).toContain('RESULT 20/20, RESULT 20/20')
  await db.exam.update({ where: { id: midterm }, data: { cancelledAt: NOW } })
  await release(s, id) // 55 من 60
  const restore = (confirmed: string[]) => runChange<null>(asAdmin(s.admin), async (c) => {
    await lockSubjects(c, { offeringIds: [s.c.o['a@1']] })
    return withGradeEffects<null>(c, { offeringId: s.c.o['a@1'] }, { confirmed, refresh: [midterm], recalculated: true }, async () => {
      await c.tx.exam.update({ where: { id: midterm }, data: { cancelledAt: null } })
      return { success: true, data: null }
    })
  }, null)
  await confirm('W49 W50', restore)
  expect(await parts(id)).toBe('RESULT 20/20, RESULT 20/20, ACTIVITIES 15/20')
})

describe('calculated by hand', () => {
  it('a third of the points, a total of 79.17%, and the pass mark at the limit (5.1, 5.4 to 5.6)', async () => {
    const s = await gradeSchool(1, ['a@1'], { start: 2034 })
    const [student] = s.students
    const id = student.e['a@1']
    const { midterm, final } = s.exams['a@1']
    await db.examQuestion.updateMany({ where: { examId: midterm, position: 1 }, data: { points: 1 } })
    await db.examQuestion.updateMany({ where: { examId: midterm, position: 2 }, data: { points: 2 } })
    await fill(s, student, 'a@1', 10, 20, '17')
    await release(s, id)
    const usual = { activities: '20', exams: { [midterm]: '40', [final]: '40' } }
    const wanted = { activities: '20', exams: { [midterm]: '30', [final]: '29.17' } }
    await saved(insist((confirmed) => changePercentages(asAdmin(s.admin), { offeringId: s.c.o['a@1'], seen: usual, wanted, confirmed })))
    // 1/3 × 30 = 10, 29.17, 17: 56.17
    const [{ view }] = await inClass(student.id, s)
    expect(view).toMatchObject({ grade: '56.2 من 79.17', passed: false, parts: [{ grade: '10' }, { grade: '29.17' }, { grade: '17' }] })
    const mark = (seen: number, passMark: string) => saved(insist((confirmed) => changePassMark(asAdmin(s.admin), { academicYearId: s.yearId, seen, passMark, confirmed })))
    await mark(60, '56')
    expect((await inClass(student.id, s))[0].view).toMatchObject({ passed: true })
    // 1/3 × 40 + 2/3 of … : 40/3 + 29.17 + 17 = 59.5033…, so a pass mark of 60 fails and shows 59.5
    await saved(insist((confirmed) => changePercentages(asAdmin(s.admin), { offeringId: s.c.o['a@1'], seen: wanted, wanted: { ...wanted, exams: { [midterm]: '40', [final]: '29.17' } }, confirmed })))
    await mark(56, '60')
    expect((await inClass(student.id, s))[0].view).toMatchObject({ grade: '59.5 من 89.17', passed: false })
  })

  it('a repeat in the next year, a transfer, and the averages (Requirement 9)', async () => {
    const s = await gradeSchool(1, ['a@1', 'b@1', 'c@2'])
    const [me] = s.students
    await fill(s, me, 'a@1', 10, 10, '10') // 50
    await fill(s, me, 'b@1', 20, 10, '15') // 75
    await fill(s, me, 'c@2', 10, 20, '19.96')
    const to = await gradeSchool(0, ['c@2'], s)
    const moved = await transfer(s, me, to, '2027-06-12', ['c@2']) // 20 + 40 + 19.96 = 79.96
    for (const id of [me.e['a@1'], me.e['b@1'], moved.e['c@2']]) await release(s, id)
    await passed(me.id, moved.membershipId)
    // (62.5 + 79.96) / 2 = 71.23
    expect(await page(me.id)).toMatchObject({ overall: '71.2', years: [{ studyYear: 1, grade: '71.2', partial: false, semesters: [{ grade: '80' }, { grade: '62.5' }] }] })

    // Year 2: a again with 80, and d in the second semester with 60
    const next = await gradeSchool(0, ['a@1', 'd@2'], { studyYear: 2, start: 2027, tag: s.tag })
    const { id, enrollments } = await member(me.id, { ...next.c, id: next.c.id }, [next.c.o['d@2']], '2027-09-01')
    const single = await member(me.id, next.c, [next.c.o['a@1']], '2027-09-01', { kind: 'SUBJECT_ONLY', source: 'REPEAT', studyYear: 1 }).catch(() => null)
    const repeat = single?.enrollments[next.c.o['a@1']]
    expect(repeat).toBeTruthy()
    const e = { 'a@1': repeat!, 'd@2': enrollments[next.c.o['d@2']] }
    const again = { id: me.id, membershipId: id, e }
    await db.exam.updateMany({ where: { offeringId: { in: next.c.all } }, data: { startsAt: new Date('2027-11-10T09:00:00Z'), endsAt: new Date('2027-11-10T12:00:00Z') } })
    await fill(next, again, 'a@1', 20, 20, '0')
    await fill(next, again, 'd@2', 10, 10, '20')
    const later = new Date('2028-06-20T09:00:00Z')
    expect((await page(me.id, later)).years.find((y) => y.studyYear === 1)).toMatchObject({ grade: '71.2' }) // 9.3
    await release(s, e['a@1'], later)
    await release(s, e['d@2'], later)
    await passed(me.id, id)
    const { overall, years } = await page(me.id, later)
    // Year 1: ((80 + 75) / 2 + 79.96) / 2 = 78.73. Year 2: 60, of the second semester. Overall 69.365
    expect(overall).toBe('69.4')
    expect(years).toMatchObject([
      { studyYear: 2, grade: '60', semesters: [{ semester: 'SECOND', grade: '60' }] },
      { studyYear: 1, grade: '78.7', partial: false, semesters: [{ grade: '80' }, { grade: '77.5', subjects: expect.arrayContaining([expect.objectContaining({ repeated: true, earlier: [expect.objectContaining({ view: expect.objectContaining({ grade: '50' }) })] })]) }] },
    ])

    // Admin corrects the final grade of the past year (7.7): 20 + 40 + 9.96 = 69.96
    const seen = await entryOf(moved.e['c@2'], ACTIVITIES)
    await saved(insist((confirmed) => saveAdminGrade(asAdmin(s.admin, later), {
      enrollmentId: moved.e['c@2'], part: ACTIVITIES, seen, seenResult: null, value: '9.96', confirmed,
    })))
    // Year 1: (77.5 + 69.96) / 2 = 73.73. Overall 66.865
    const after = await page(me.id, later)
    expect(after.overall).toBe('66.9')
    expect(after.years).toMatchObject([{ grade: '60' }, { grade: '73.7', semesters: [{ grade: '70' }, { grade: '77.5' }] }])
  })
})

it('a semester recitation belongs to the first class again after a transfer was undone (11.3)', async () => {
  const s = await gradeSchool()
  const [student] = s.students
  await saved(setRequiredHizb(asAdmin(s.admin), { studyYear: 1, semester: 'FIRST', seen: [], numbers: [1] }))
  const to = await gradeSchool(0, ['a@1'], s)
  await transfer(s, student, to, '2026-12-12')
  await undoTransfer(s, student, '2026-12-13')
  const record = (classId: string) => recordRecitations(asAdmin(s.admin), {
    classId, semester: 'FIRST', recitedOn: '2027-01-02', hizb: [1], results: [{ studentId: student.id, result: 'NOT_PASSED' }],
  })
  const before = JSON.stringify(await page(student.id))
  expect(codes(await unchanged(() => record(to.c.id)))).toBe('academics.staleData')
  await saved(record(s.c.id))
  expect(JSON.stringify(await page(student.id))).toBe(before) // 11.11
  await enter(s, student.e['a@1'], ACTIVITIES, '1')
})
