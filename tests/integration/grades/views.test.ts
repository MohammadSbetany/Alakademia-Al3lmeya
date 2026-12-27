import { describe, expect, it } from 'vitest'
import { endMembership, transferStudent } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { gradesInClass, gradesOfStudent } from '@/lib/db/queries/student-grades'
import type { StudentSubject } from '@/lib/grades/student-view'
import { at, insist, klass, member, passed, saved, user } from '../academics/world'
import { enter, fill, gradeSchool, NOW, release, sit, transfer, undoTransfer, type School, type Student } from './world'

const short = (view: StudentSubject | null) => {
  if (!view) return 'nothing'
  return view.state === 'MOVED' ? 'MOVED' : `${view.state} ${view.grade ?? '-'}`
}
const inClass = async (student: Pick<Student, 'id'>, s: School) =>
  (await gradesInClass(db, student.id, s.c.id, NOW)).map((x) => `${x.subject.replace(/^\d+/, '')}: ${short(x.view)}`)
const partial = (sum: string, of: string) => `PARTIAL علامة جزئية: ${sum} من ${of} حتى الآن`

describe('"علاماتي"', () => {
  it('has the averages of the final grades, and only the own ones (9.8, 9.9)', async () => {
    const s = await gradeSchool(2)
    const [me, other] = s.students
    await fill(s, me, 'a@1', 10, 20, '15')
    await fill(s, other, 'a@1', 20, 20, '20')
    expect(await gradesOfStudent(db, me.id, NOW)).toMatchObject({
      overall: null, years: [{ grade: null, partial: true, semesters: [{ counted: 0, of: 1, subjects: [{ className: s.c.name, view: { state: 'PARTIAL', passed: null } }] }] }],
    })
    await release(s, me.e['a@1'])
    await release(s, other.e['a@1'])
    await passed(me.id, me.membershipId)
    const page = await gradesOfStudent(db, me.id, NOW)
    expect(page).toMatchObject({
      overall: '75', finishedYears: [1], years: [{ grade: '75', partial: false, onlySemester: 'FIRST', semesters: [{ grade: '75', counted: 1, of: 1 }] }],
    })
    // Texts for the page, without an ID, a person or a time
    expect(JSON.stringify(page)).not.toMatch(/[0-9a-f]{8}-|T\d\d:|ADMIN|attempt/)
  })

  it('is empty for a student without a subject, and for somebody who is no student', async () => {
    const nothing = { overall: null, finishedYears: [], years: [] }
    expect(await gradesOfStudent(db, await user('STUDENT'), NOW)).toEqual(nothing)
    expect(await gradesOfStudent(db, await user('TEACHER'), NOW)).toEqual(nothing)
    expect(await gradesOfStudent(db, crypto.randomUUID(), NOW)).toEqual(nothing)
  })
})

describe('the grades in one class (12.6)', () => {
  it('stay there after a transfer, a repeat and leaving', async () => {
    const s = await gradeSchool(1, ['a@1', 'b@2'])
    const [student] = s.students
    await fill(s, student, 'a@1', 10, 10, '10')
    await release(s, student.e['a@1'])
    await sit(student.id, s.exams['b@2'].midterm, 10)
    await enter(s, student.e['b@2'], 'activities', '12')
    expect(await inClass(student, s)).toEqual(['a: FINAL 50', `b: ${partial('20', '80')}`]) // Nothing submitted in the final

    const to = await gradeSchool(0, ['b@2'], s)
    const moved = await transfer(s, student, to, '2027-04-20', ['b@2'])
    expect(await inClass(student, s)).toEqual(['a: FINAL 50', 'b: MOVED'])
    expect((await inClass(student, to))[0]).toBe(`b: ${partial('20', '80')}`)
    // 8.9: the activities, and no 0 for what was not submitted
    await saved(endMembership(at(s.admin, '2027-06-20'), { membershipId: moved.membershipId, kind: 'LEFT', reason: 'x', endedOn: '2027-06-20' }))
    expect(await inClass(student, to)).toEqual([`b: ${partial('32', '60')}`])

    const again = await gradeSchool(0, ['a@1'], { studyYear: 1, start: 2027, tag: s.tag })
    await member(student.id, again.c, again.c.all, '2027-09-01')
    expect((await inClass(student, s))[0]).toBe('a: FINAL 50')
  })

  it('go back when the transfer is undone, and a mistake shows nothing (8.7, 8.10)', async () => {
    const s = await gradeSchool()
    const [student] = s.students
    await fill(s, student, 'a@1', 10, 20, '15')
    const to = await gradeSchool(0, ['a@1'], s)
    await transfer(s, student, to, '2027-01-12')
    expect(await inClass(student, s)).toEqual(['a: MOVED'])
    await undoTransfer(s, student, '2027-01-13')
    expect(await inClass(student, s)).toEqual([`a: ${partial('60', '80')}`])
    // The hidden activities of the first class do not show in the one that the student left
    expect(await inClass(student, to)).toEqual(['a: PARTIAL -'])
    await transfer(s, student, await gradeSchool(0, ['a@1'], s), '2027-01-14')
    expect(await inClass(student, to)).toEqual(['a: PARTIAL -'])
    await undoTransfer(s, student, '2027-01-14')
    await saved(insist((confirmed) => markAddedByMistake(at(s.admin, '2027-01-14'), { membershipId: student.membershipId, confirmed })))
    expect(await inClass(student, s)).toEqual([])
    expect((await gradesOfStudent(db, student.id, NOW)).years).toEqual([])
  })

  it('go to the new class when both share the offering (8.6)', async () => {
    const s = await gradeSchool()
    const [student] = s.students
    await fill(s, student, 'a@1', 10, 20, '15')
    const key = `${s.tag}a@1`
    const c = await klass(s.yearId, 1, [key], { [key]: s.c.o['a@1'] })
    await saved(insist((confirmed) => transferStudent(at(s.admin, '2027-01-12'), {
      membershipId: student.membershipId, classId: c.id, offeringIds: c.all, date: '2027-01-12', confirmed,
    })))
    expect(await inClass(student, s)).toEqual(['a: MOVED'])
    expect(await inClass(student, { ...s, c })).toEqual([`a: ${partial('60', '80')}`])
  })

  it('are never those of another student or of another class', async () => {
    const s = await gradeSchool(1)
    const other = await gradeSchool(1)
    await fill(s, s.students[0], 'a@1', 10, 20, '15')
    expect(await inClass(other.students[0], s)).toEqual([])
    expect(await inClass(s.students[0], other)).toEqual([])
    expect(await gradesInClass(db, s.students[0].id, crypto.randomUUID(), NOW)).toEqual([])
  })
})
