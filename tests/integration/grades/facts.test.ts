import { describe, expect, it } from 'vitest'
import { endMembership, transferStudent } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { loadFacts, loadStudentFacts } from '@/lib/db/queries/grade-facts'
import { ACTIVITIES, decimal, subjectGrade } from '@/lib/grades'
import { at, insist, klass, saved } from '../academics/world'
import {
  enter, factOf, fill, gradeExam, gradeSchool, newMakeup, NOW, parts, partsText, release, sit, transfer, undoTransfer,
} from './world'

describe('the facts of one enrollment', () => {
  it('have the offering, its exams in order, and exact numbers', async () => {
    const s = await gradeSchool(1, ['a@2'])
    const [student] = s.students
    const offeringId = s.c.o['a@2']
    const second = await gradeExam({ admin: s.admin, offeringId }, 'ADDITIONAL', '7.25', '2027-06-01')
    const third = await gradeExam({ admin: s.admin, offeringId }, 'ADDITIONAL', '0', '2027-07-01')
    await db.exam.update({ where: { id: third }, data: { createdAt: new Date('2027-01-01') } })
    await db.academicYear.update({ where: { id: s.yearId }, data: { passMark: 55 } })
    const attemptId = await sit(student.id, s.exams['a@2'].midterm, 10)
    const fact = await factOf(student.e['a@2'])
    await db.academicYear.update({ where: { id: s.yearId }, data: { passMark: 60 } })
    expect(fact).toMatchObject({
      studentId: student.id, membershipId: student.membershipId, classId: s.c.id, className: s.c.name, startedOn: '2026-09-01',
      endedOn: null, endKind: null, mistake: false, transferredFrom: null, transferredTo: false, releasedAt: null,
      offering: { id: offeringId, semester: 'SECOND', yearId: s.yearId, yearStart: '2026-09-01', semesterEnd: '2027-06-30', passMark: 55, activities: decimal('20') },
    })
    const { midterm, final } = s.exams['a@2']
    expect(fact.offering.exams.map((x) => [x.id, x.percentage, x.released, x.endDay])).toEqual([
      [midterm, decimal('40'), true, '2027-04-10'], [final, decimal('40'), true, '2027-06-10'],
      [second, decimal('7.25'), true, '2027-06-01'], [third, decimal('0'), false, '2027-07-01'],
    ])
    expect(fact.results.get(midterm)).toEqual({ kind: 'RESULT', attemptId, points: decimal('10'), total: decimal('20'), visible: true })
    expect(fact.results.get(final)).toMatchObject({ kind: 'NO_SUBMISSION', points: null, visible: true })
    expect(fact.results.get(third)).toMatchObject({ kind: 'NO_SUBMISSION', visible: false })
  })

  it('never have a cancelled or a demo exam (2.10, 9.12)', async () => {
    const s = await gradeSchool()
    const [student] = s.students
    await sit(student.id, await gradeExam({ admin: s.admin, offeringId: s.c.o['a@1'] }, 'DEMO', '0', '2026-10-01'), 20)
    await fill(s, student, 'a@1', 10, 20, '15')
    expect(await parts(student.e['a@1'])).toBe('RESULT 10/20, RESULT 20/20, ACTIVITIES 15/20')
    const { id } = await db.exam.update({ where: { id: s.exams['a@1'].midterm }, data: { cancelledAt: NOW } })
    expect(await parts(student.e['a@1'])).toBe('RESULT 20/20, ACTIVITIES 15/20')
    await db.exam.update({ where: { id }, data: { cancelledAt: null } })
    expect(await parts(student.e['a@1'])).toBe('RESULT 10/20, RESULT 20/20, ACTIVITIES 15/20')
  })

  it('have the last entry and the last decision of each part, and only the open release', async () => {
    const s = await gradeSchool()
    const [student] = s.students
    const e = student.e['a@1']
    const { midterm } = s.exams['a@1']
    await fill(s, student, 'a@1', 10, 20, '15')
    await enter(s, e, ACTIVITIES, '16.5')
    await enter(s, e, midterm, '30')
    expect(await parts(e)).toBe('ADMIN 30/40, RESULT 20/20, ACTIVITIES 16.5/20')
    await enter(s, e, midterm, null)
    expect((await factOf(e)).entered.get(midterm)).toMatchObject({ value: null, number: 2 })
    expect(await parts(e)).toBe('RESULT 10/20, RESULT 20/20, ACTIVITIES 16.5/20')

    await release(s, e)
    // The points of the release count, also when the exam gives others later (3.7)
    await db.examQuestion.updateMany({ where: { examId: midterm }, data: { points: 5 } })
    expect(await parts(e)).toBe('RESULT 10/20, RESULT 20/20, ACTIVITIES 16.5/20')
    expect(subjectGrade(await factOf(e))).toMatchObject({ final: true, value: decimal('76.5'), passed: true })
    await db.gradeRelease.updateMany({ where: { enrollmentId: e }, data: { endedAt: NOW, endedById: s.admin } })
    expect(await parts(e)).toBe('RESULT 5/10, RESULT 20/20, ACTIVITIES 16.5/20')
    await release(s, e)
    expect((await factOf(e)).used.get(midterm)).toMatchObject({ number: 2, points: decimal('5'), total: decimal('10') })
  })

  it('hide a result before the release, and behind an own makeup exam (3.3)', async () => {
    const s = await gradeSchool(2)
    const [one, two] = s.students
    const { midterm } = s.exams['a@1']
    for (const { id } of s.students) await sit(id, midterm, 20)
    expect(await parts(one.e['a@1'], new Date('2026-11-10T12:00:00Z'))).toBe('NO GRADE, NO GRADE, NO GRADE')
    const makeup = await newMakeup(s, one.id, midterm, '2027-06-19T09:00:00Z', '2027-06-21T09:00:00Z')
    await db.exam.update({ where: { id: midterm }, data: { releasedAt: new Date('2026-11-12T09:00:00Z') } })
    expect(await parts(one.e['a@1'])).toBe('NO GRADE, ZERO 0/20, NO GRADE')
    expect(await parts(two.e['a@1'])).toBe('RESULT 20/20, ZERO 0/20, NO GRADE')
    await sit(one.id, midterm, 10, { id: makeup, at: new Date('2027-06-19T10:00:00Z') })
    expect(await parts(one.e['a@1'], new Date('2027-06-23T09:00:00Z'))).toBe('RESULT 10/20, ZERO 0/20, NO GRADE')
    // It is open until its last millisecond
    const end = new Date('2027-06-21T09:00:00Z')
    expect((await factOf(one.e['a@1'], new Date(end.getTime() - 1))).openMakeups).toEqual([midterm])
    expect((await factOf(one.e['a@1'], end)).openMakeups).toEqual([])
    // A withdrawn one hides nothing
    const withdrawn = await newMakeup(s, two.id, midterm, '2027-06-19T09:00:00Z', '2027-06-21T09:00:00Z')
    expect((await factOf(two.e['a@1'])).openMakeups).toEqual([midterm])
    await db.examMakeup.update({ where: { id: withdrawn }, data: { withdrawnAt: NOW } })
    expect((await factOf(two.e['a@1'])).openMakeups).toEqual([])
  })
})

describe('after a transfer', () => {
  it('the grades of the old class come along, through two transfers, and go back when it is undone (8.1, 8.7)', async () => {
    const first = await gradeSchool(1)
    const [second, third] = [await gradeSchool(0, ['a@1'], first), await gradeSchool(0, ['a@1'], first)]
    const [student] = first.students
    const old = student.e['a@1']
    await fill(first, student, 'a@1', 10, 20, '15')
    const moved = await transfer(first, student, second, '2027-01-12')
    const again = await transfer(second, moved, third, '2027-01-14')
    const fact = await factOf(again.e['a@1'])
    expect(partsText(fact)).toBe('MOVED 10/20, MOVED 20/20, MOVED 15/20')
    expect(fact.transferredFrom?.transferredFrom?.id).toBe(old)
    expect([fact.transferredTo, fact.transferredFrom!.transferredTo]).toEqual([false, true])
    expect((await loadStudentFacts(db, [student.id], NOW)).map((x) => x.id).sort()).toEqual([old, moved.e['a@1'], again.e['a@1']].sort())

    // A correction in the first class still arrives, and a grade of the new class goes first (8.1, 8.4)
    await enter(first, old, first.exams['a@1'].midterm, '30')
    await enter(third, again.e['a@1'], ACTIVITIES, '9')
    expect(await parts(again.e['a@1'])).toBe('MOVED 30/40, MOVED 20/20, ACTIVITIES 9/20')
    await undoTransfer(second, moved, '2027-01-15')
    const back = await factOf(moved.e['a@1'])
    expect([back.endedOn, back.transferredTo]).toEqual([null, false])
    expect(partsText(back)).toBe('MOVED 30/40, MOVED 20/20, MOVED 15/20')
    // The link to the third class stays in the database, but it is no transfer any more
    await saved(endMembership(at(first.admin, '2027-01-15'), { membershipId: moved.membershipId, kind: 'LEFT', reason: 'x', endedOn: '2027-01-14' }))
    expect(await factOf(moved.e['a@1'])).toMatchObject({ endedOn: '2027-01-14', transferredTo: false })
  })

  it('a shared offering keeps the enrollment and its grades (8.6)', async () => {
    const s = await gradeSchool(1)
    const [student] = s.students
    await fill(s, student, 'a@1', 10, 20, '15')
    const key = `${s.tag}a@1`
    const c = await klass(s.yearId, 1, [key], { [key]: s.c.o['a@1'] })
    await saved(insist((confirmed) => transferStudent(at(s.admin, '2027-01-12'), {
      membershipId: student.membershipId, classId: c.id, offeringIds: c.all, date: '2027-01-12', confirmed,
    })))
    const facts = await loadStudentFacts(db, [student.id], NOW)
    expect(facts).toMatchObject([{ id: student.e['a@1'], className: c.name, endedOn: null, transferredFrom: null }])
    expect(partsText(facts[0])).toBe('RESULT 10/20, RESULT 20/20, ACTIVITIES 15/20')
  })
})

it('a class that was a mistake is marked, and nothing comes from it (8.10)', async () => {
  const s = await gradeSchool()
  const [student] = s.students
  await saved(insist((confirmed) => markAddedByMistake(at(s.admin, '2026-10-01'), { membershipId: student.membershipId, confirmed })))
  expect(await factOf(student.e['a@1'])).toMatchObject({ mistake: true, endKind: 'MISTAKE' })
})

it('loads many students with the same number of queries, in the order of the IDs', async () => {
  const s = await gradeSchool(4, ['a@1', 'b@2'])
  let queries = 0
  const counting = new Proxy(db, {
    get(target, key) {
      if (key === '$queryRaw' || key === 'enrollment') queries += 1
      const value = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const load = async (students: typeof s.students) => {
    queries = 0
    const facts = await loadStudentFacts(counting, students.map((x) => x.id), NOW)
    expect(facts.map((x) => x.id).sort()).toEqual(students.flatMap((x) => Object.values(x.e)).sort())
    return queries
  }
  expect(await load(s.students)).toBe(await load([s.students[0]]))
  const ids = s.students.map((x) => x.e['b@2'])
  expect((await loadFacts(db, [ids[2], ids[0], ids[2]], NOW)).map((x) => x.id)).toEqual([ids[2], ids[0], ids[2]])
  expect(await loadFacts(db, [], NOW)).toEqual([])
})
