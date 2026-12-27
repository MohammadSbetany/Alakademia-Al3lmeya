import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { addClassSubjectAction, removeClassSubjectAction } from '@/app/actions/classes'
import { addClassSubject, removeClassSubject, updateSubject, type Outcome } from '@/lib/academics'
import { fromColumn } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { loadClasses } from '@/lib/db/queries/academic-state'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, entriesOf, examEntriesOf, failsWithItsAuditEntry, klass, member, subject, unchanged, user, year,
  type TestClass,
} from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'

let admin: string
let thisYear: string
let lastYear: string
beforeAll(async () => {
  admin = await user('ADMIN')
  lastYear = await year(2029)
  thisYear = await year(2030)
})
const START = '2030-09-01'
const TODAY = '2030-10-01' // In semester 1
const FEBRUARY = '2031-02-10' // Semester 1 has ended

type Options = { students?: string[]; offeringId?: string | null; confirmed?: string[]; day?: string }

/** `key` is a subject with its semester, for example 'فقه@1' */
async function add(c: TestClass, key: string, { students = [], offeringId = null, confirmed = [], day = TODAY }: Options = {}) {
  const [name, number] = key.split('@')
  return addClassSubject(at(admin, day), {
    classId: c.id, subjectId: await subject(name), semester: number === '1' ? 'FIRST' : 'SECOND',
    offeringId, studentIds: students, confirmed,
  })
}
const linkOf = async (c: TestClass, offeringId: string) =>
  (await db.classSubject.findFirstOrThrow({ where: { classId: c.id, offeringId, removedAt: null } })).id
const remove = async (c: TestClass, offeringId: string, confirmed: string[] = [], day = TODAY) =>
  removeClassSubject(at(admin, day), { classSubjectId: await linkOf(c, offeringId), confirmed })

const enrollmentsOf = (studentId: string) =>
  db.enrollment.findMany({ where: { studentId }, include: { offering: { include: { subject: true } } } })
/** The warnings under each student's name; the group of the whole action is under '' */
const byStudent = (outcome: Outcome<unknown>) =>
  !outcome.success && 'warnings' in outcome
    ? Object.fromEntries(outcome.warnings.map((g) => [g.student?.id ?? '', g.warnings]))
    : codes(outcome)

describe('addClassSubject', () => {
  it('enrolls only the selected students, with one audit entry for the class and one for each student', async () => {
    const c = await klass(thisYear, 2, ['فقه@1'])
    const [a, b, left] = [await user('STUDENT'), await user('STUDENT'), await user('STUDENT')]
    const members = [await member(a, c, c.all, START), await member(b, c, c.all, START), await member(left, c, [], START)]
    const { data, entries } = await entriesOf(() => add(c, 'نحو@1', { students: [a, b, a] }))
    expect(data).toEqual({ success: true, data: { refused: [] } })

    const offering = await db.offering.findFirstOrThrow({
      where: { classSubjects: { some: { classId: c.id } }, subject: { name: 'نحو' } },
    })
    expect(offering).toMatchObject({ academicYearId: thisYear, semester: 'FIRST' })
    expect(Number(offering.activitiesPercentage)).toBe(20) // Beside 40 and 40 for the exams (grades 2.1)
    const rows = await db.enrollment.findMany({ where: { offeringId: offering.id }, include: { startAction: true } })
    expect(rows).toHaveLength(2)
    for (const [i, studentId] of [a, b].entries()) {
      const row = rows.find((r) => r.studentId === studentId)!
      expect(row).toMatchObject({
        membershipId: members[i].id, countedStudyYear: 2, countedYearSource: 'CLASS', endedOn: null,
        startAction: { studentId, recordedById: admin },
      })
      expect(fromColumn(row.startedOn)).toBe(TODAY)
    }
    expect(await enrollmentsOf(left)).toEqual([])

    const { subjectId, id: offeringId } = offering
    const link = await db.classSubject.findFirstOrThrow({ where: { offeringId } })
    expect(link.createdAt.toISOString().slice(0, 10)).toBe(TODAY)
    const exams = await examEntriesOf(offeringId, admin)
    expect(exams).toHaveLength(2)
    expect(entries).toHaveLength(5)
    expect(entries).toEqual(expect.arrayContaining(exams))
    expect(entries).toContainEqual({
      userId: admin, action: 'class_subject_added',
      details: { classId: c.id, offeringId, subjectId, semester: 'FIRST', warnings: [] },
    })
    for (const row of rows) {
      expect(entries).toContainEqual({
        userId: admin, action: 'enrollment_created',
        details: {
          actionId: row.startActionId, studentId: row.studentId, classId: c.id, offeringId, enrollmentId: row.id,
          countedStudyYear: 2, date: TODAY, warnings: [],
        },
      })
    }
  })

  it('uses an existing offering, also of a class of another study year', async () => {
    const [c, other] = [await klass(thisYear, 1, []), await klass(thisYear, 3, ['نحو@1'])]
    const before = await db.offering.count()
    expect(codes(await add(c, 'نحو@1', { offeringId: other.o['نحو@1'] }))).toBe('saved')
    expect(await db.offering.count()).toBe(before)
    expect(await linkOf(c, other.o['نحو@1'])).toEqual(expect.any(String))
  })

  it('refuses a subject of the same semester, and shows W3 for the other one', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const other = await klass(thisYear, 1, ['فقه@1'])
    const taken = { success: false, error: 'academics.subjectAlreadyInClass', field: 'subjectId' }
    expect(await unchanged(() => add(c, 'فقه@1'))).toEqual(taken)
    expect(await unchanged(() => add(c, 'فقه@1', { offeringId: other.o['فقه@1'] }))).toEqual(taken)
    await confirm('W3', (confirmed) => add(c, 'فقه@2', { confirmed }))
  })

  it('does not show W2 again when the other semester has more than 3 subjects', async () => {
    const c = await klass(thisYear, 1, ['أ@1', 'ب@1', 'ت@1', 'ث@1'])
    expect(codes(await add(c, 'ج@2'))).toBe('saved')
    expect(codes(await unchanged(() => add(c, 'ج@1')))).toBe('W2 W3')
  })

  it('refuses an offering that does not fit, a stopped subject, and IDs that do not exist', async () => {
    const [c, past] = [await klass(thisYear, 1, []), await klass(lastYear, 1, ['صرف@1'])]
    expect(codes(await unchanged(() => add(c, 'صرف@1', { offeringId: past.o['صرف@1'] })))).toBe('academics.offeringDoesNotFit')
    expect(codes(await unchanged(() => add(c, 'صرف@1', { offeringId: NOBODY })))).toBe('academics.staleData')
    expect(codes(await unchanged(() => add({ ...c, id: NOBODY }, 'صرف@1')))).toBe('academics.staleData')
    await updateSubject(at(admin, TODAY), { id: await subject('موقوفة'), stopped: true })
    expect(codes(await unchanged(() => add(c, 'موقوفة@1')))).toBe('academics.staleData')
  })

  it('refuses the whole request when a selected person is not in the class with a main membership', async () => {
    const [c, other] = [await klass(thisYear, 1, []), await klass(thisYear, 1, ['فقه@1'])]
    const [here, elsewhere, gone, single] = [
      await user('STUDENT'), await user('STUDENT'), await user('STUDENT'), await user('STUDENT'),
    ]
    await member(here, c, [], START)
    await member(elsewhere, other, [], START)
    await member(gone, c, [], START, { leftOn: '2030-09-20' })
    await member(single, c, [], START, { kind: 'SUBJECT_ONLY' })
    for (const wrong of [elsewhere, gone, single, admin, NOBODY]) {
      expect(codes(await unchanged(() => add(c, 'نحو@1', { students: [here, wrong] })))).toBe('academics.staleData')
    }
  })

  it('shows W2 and W4 for the class, and W1, W8 and W9 under the name of each student', async () => {
    const c = await klass(thisYear, 1, ['أ@1', 'ب@1', 'ت@1'])
    const twin = await klass(thisYear, 1, ['ث@1'])
    const [full, twice, inactive, none] = [
      await user('STUDENT'), await user('STUDENT'), await user('STUDENT'), await user('STUDENT'),
    ]
    await member(full, c, c.all, START)
    await member(twice, c, [], START)
    await member(twice, twin, twin.all, START, { kind: 'SUBJECT_ONLY', studyYear: 1 })
    await member(inactive, c, [], START)
    await db.user.update({ where: { id: inactive }, data: { deactivatedAt: new Date() } })
    await member(none, c, [], START)

    const students = [full, twice, inactive, none]
    const run = (confirmed: string[]) => add(c, 'ث@1', { students, confirmed, day: FEBRUARY })
    const w1 = { code: 'W1', params: { count: 4, semester: 'FIRST', subjects: ['أ', 'ب', 'ت', 'ث'].sort() } }
    const w8 = { code: 'W8', params: { subject: 'ث' } }
    const general = [{ code: 'W2', params: { count: 4, semester: 'FIRST' } }, { code: 'W4', params: { subject: 'ث' } }]
    const expected = { '': general, [full]: [w1], [twice]: [w8], [inactive]: [{ code: 'W9', params: {} }] }
    expect(byStudent(await unchanged(() => run([])))).toEqual(expected)

    const { entries } = await entriesOf(() => confirm('W1 W2 W4 W8 W9', run))
    const all = entries as { action: string; details: { studentId?: string; warnings: unknown } }[]
    const saved = all.filter(({ action }) => action !== 'exam_created') // The exams of the new offering have no warnings
    expect(all).toHaveLength(saved.length + 2)
    expect(Object.fromEntries(saved.map(({ details }) => [details.studentId ?? '', details.warnings]))).toEqual({
      ...expected, [none]: [],
    })
  })

  it('keeps the confirmation of the others when a student is taken out', async () => {
    const c = await klass(thisYear, 1, ['أ@1', 'ب@1', 'ت@1'])
    const [a, b] = [await user('STUDENT'), await user('STUDENT')]
    for (const id of [a, b]) await member(id, c, c.all, START)
    const seen = await add(c, 'ث@1', { students: [a, b] })
    if (seen.success || !('warnings' in seen)) throw new Error('no warning')
    const rest = seen.warnings.filter((g) => g.student?.id !== b).map((g) => g.fingerprint)
    // Still with the student, so the confirmation is not complete
    expect(codes(await unchanged(() => add(c, 'ث@1', { students: [a, b], confirmed: rest })))).toBe('W1 W1 W2')
    expect(codes(await add(c, 'ث@1', { students: [a], confirmed: rest }))).toBe('saved')
    expect(await enrollmentsOf(b)).toHaveLength(3)
  })

  it('leaves out a student who is in the offering already, and saves the others', async () => {
    const [c, other] = [await klass(thisYear, 1, []), await klass(thisYear, 1, ['نحو@1'])]
    const [inside, former, fresh] = [await user('STUDENT', 'أحمد'), await user('STUDENT'), await user('STUDENT')]
    await member(inside, c, [], START)
    await member(inside, other, other.all, START, { kind: 'SUBJECT_ONLY', studyYear: 1 })
    await member(former, c, [], START)
    await member(former, other, other.all, START, { kind: 'SUBJECT_ONLY', studyYear: 1, leftOn: '2030-09-20' })
    await member(fresh, c, [], START)
    const outcome = await add(c, 'نحو@1', { students: [inside, former, fresh], offeringId: other.o['نحو@1'] })
    const { fullName } = await db.user.findUniqueOrThrow({ where: { id: inside } })
    const refused = [{ studentId: inside, name: fullName, error: 'academics.alreadyInOffering' }]
    expect(outcome).toEqual({ success: true, data: { refused } })
    expect(await enrollmentsOf(inside)).toHaveLength(1)
    expect((await enrollmentsOf(former)).filter((e) => !e.endedOn)).toHaveLength(1)
    expect(await enrollmentsOf(fresh)).toHaveLength(1)
  })

  it('counts a repeat and a subject left out toward their own study year', async () => {
    const old = await klass(lastYear, 1, ['فقه@1', 'نحو@1'])
    const c = await klass(thisYear, 2, [])
    const student = await user('STUDENT')
    await member(student, old, [old.o['فقه@1']], '2029-09-01')
    // The year is over, so the student can be in the next class
    const { id } = await db.classMembership.findFirstOrThrow({ where: { studentId: student } })
    const { id: resultActionId } = await db.studentAction.create({ data: { studentId: student, createdAt: new Date() } })
    await db.classMembership.update({
      where: { id }, data: { result: 'PASSED', resultAt: new Date('2030-06-30T10:00:00Z'), resultActionId },
    })
    await db.classSubject.updateMany({ where: { classId: old.id }, data: { createdAt: new Date('2029-09-01T10:00:00Z') } })
    await member(student, c, [], START)
    for (const key of ['فقه@1', 'نحو@1', 'صرف@1']) {
      expect(codes(await add(c, key, { students: [student] }))).toBe('saved')
    }
    const counted = (await enrollmentsOf(student))
      .filter((e) => e.offering.academicYearId === thisYear)
      .map((e) => [e.offering.subject.name, e.countedStudyYear, e.countedYearSource])
    expect(new Map(counted.map(([name, ...rest]) => [name, rest]))).toEqual(
      new Map([['فقه', [1, 'REPEAT']], ['نحو', [1, 'LEFT_OUT']], ['صرف', [2, 'CLASS']]])
    )
  })

  it('saves nothing without its audit entries', async () => {
    const c = await klass(thisYear, 1, [])
    const student = await user('STUDENT')
    await member(student, c, [], START)
    const input = {
      classId: c.id, subjectId: await subject('فقه'), semester: 'FIRST' as const, offeringId: null,
      studentIds: [student], confirmed: [],
    }
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => addClassSubject(ctx, input))
  })

  it('adds a subject once when two admins do it at the same time', async () => {
    const c = await klass(thisYear, 1, [])
    const student = await user('STUDENT')
    await member(student, c, [], START)
    const outcomes = await Promise.all([1, 2, 3].map(() => add(c, 'فقه@1', { students: [student] })))
    expect(outcomes.map(codes).sort()).toEqual([
      'academics.subjectAlreadyInClass', 'academics.subjectAlreadyInClass', 'saved',
    ])
    expect(await enrollmentsOf(student)).toHaveLength(1)
  })

  it('warns the second of two admins who add a third and a fourth subject at the same time', async () => {
    const c = await klass(thisYear, 1, ['أ@1', 'ب@1'])
    const student = await user('STUDENT')
    await member(student, c, c.all, START)
    const outcomes = await Promise.all(['ت@1', 'ث@1'].map((key) => add(c, key, { students: [student] })))
    expect(outcomes.map(codes).sort()).toEqual(['W1 W2', 'saved'])
    expect(await enrollmentsOf(student)).toHaveLength(3)
  })
})

describe('removeClassSubject', () => {
  it('ends the active enrollments, and keeps everything else', async () => {
    const c = await klass(thisYear, 1, ['فقه@1', 'نحو@1'])
    const other = await klass(thisYear, 2, ['فقه@1'], { 'فقه@1': c.o['فقه@1'] })
    const teacher = await user('TEACHER')
    await db.teacherAssignment.create({
      data: { offeringId: c.o['فقه@1'], teacherId: teacher, startedOn: new Date(START), startedById: admin },
    })
    const [a, b, neighbour] = [await user('STUDENT'), await user('STUDENT'), await user('STUDENT')]
    const mine = [await member(a, c, c.all, START), await member(b, c, c.all, START)]
    const theirs = await member(neighbour, other, other.all, START)
    const linkId = await linkOf(c, c.o['فقه@1'])

    const { entries } = await entriesOf(() =>
      confirm('W5', (confirmed) =>
        removeClassSubject(at(admin, TODAY), { classSubjectId: linkId, confirmed })
      )
    )
    const offeringId = c.o['فقه@1']
    const link = await db.classSubject.findUniqueOrThrow({ where: { id: linkId } })
    expect(link.removedAt?.toISOString().slice(0, 10)).toBe(TODAY)
    const ended = await db.enrollment.findMany({ where: { endedOn: { not: null }, offeringId }, include: { endAction: true } })
    expect(ended.map((e) => e.id).sort()).toEqual(mine.map((m) => m.enrollments[offeringId]).sort())
    for (const e of ended) {
      expect(e).toMatchObject({ endKind: 'SUBJECT_REMOVED', endAction: { studentId: e.studentId, recordedById: admin } })
      expect(fromColumn(e.endedOn!)).toBe(TODAY)
    }
    // The other subject, the other class, the memberships, the offering and its teacher
    expect(await db.enrollment.count({ where: { offeringId: c.o['نحو@1'], endedOn: null } })).toBe(2)
    expect(await db.enrollment.findUnique({ where: { id: theirs.enrollments[offeringId] } })).toMatchObject({ endedOn: null })
    expect(await db.classMembership.count({ where: { classId: c.id, endedOn: null } })).toBe(2)
    expect(await db.teacherAssignment.count({ where: { offeringId, endedOn: null } })).toBe(1)
    expect(await linkOf(other, offeringId)).toEqual(expect.any(String))

    expect(entries).toHaveLength(3)
    expect(entries).toContainEqual({
      userId: admin, action: 'class_subject_removed',
      details: {
        classId: c.id, offeringId, subjectId: link.subjectId, semester: 'FIRST',
        warnings: [{ code: 'W5', params: { count: 2 } }],
      },
    })
    for (const e of ended) {
      expect(entries).toContainEqual({
        userId: admin, action: 'enrollment_ended',
        details: {
          actionId: e.endActionId, studentId: e.studentId, classId: c.id, offeringId, enrollmentId: e.id,
          kind: 'SUBJECT_REMOVED', date: TODAY, membershipEnded: false,
        },
      })
    }
    // The removed subject stays in the history of the class (21.8)
    const state = (await loadClasses(db, [c.id])).get(c.id)!
    expect(state.links.filter((l) => l.removedAt).map((l) => l.offering.id)).toEqual([offeringId])
  })

  it('needs no warning without students, and keeps an offering that serves no class any more', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const gone = await user('STUDENT')
    await member(gone, c, c.all, START, { leftOn: '2030-09-20' })
    const before = await enrollmentsOf(gone)
    expect(codes(await remove(c, c.o['فقه@1']))).toBe('saved')
    expect(await db.offering.count({ where: { id: c.o['فقه@1'] } })).toBe(1)
    expect(await enrollmentsOf(gone)).toEqual(before)
    // It can be added again, also with the same offering
    expect(codes(await add(c, 'فقه@1', { offeringId: c.o['فقه@1'] }))).toBe('saved')
    expect(await db.classSubject.count({ where: { classId: c.id } })).toBe(2)
  })

  it('keeps completed enrollments after the end of the semester, with W4', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const student = await user('STUDENT')
    await member(student, c, c.all, START)
    const before = await enrollmentsOf(student)
    const { entries } = await entriesOf(() =>
      confirm('W4', (confirmed) => remove(c, c.o['فقه@1'], confirmed, FEBRUARY)))
    expect(await enrollmentsOf(student)).toEqual(before)
    const warnings = [{ code: 'W4', params: { subject: 'فقه' } }]
    expect(entries).toMatchObject([{ action: 'class_subject_removed', details: { warnings } }])
    // Without enrollments, the end of the semester does not matter
    const empty = await klass(thisYear, 1, ['فقه@1'])
    expect(codes(await remove(empty, empty.o['فقه@1'], [], FEBRUARY))).toBe('saved')
  })

  it('ends a subject-only membership that is empty now, and keeps one with another subject', async () => {
    const c = await klass(thisYear, 1, ['فقه@1', 'نحو@1', 'صرف@2'])
    const [empty, active, main] = [await user('STUDENT'), await user('STUDENT'), await user('STUDENT')]
    const only = { kind: 'SUBJECT_ONLY' as const, studyYear: 1, source: 'ADMIN' as const }
    const emptied = await member(empty, c, [c.o['فقه@1']], START, only)
    const kept = [
      await member(active, c, [c.o['فقه@1'], c.o['نحو@1']], START, only),
      await member(main, c, [c.o['فقه@1']], START),
    ]
    const { entries } = await entriesOf(() => confirm('W5', (confirmed) => remove(c, c.o['فقه@1'], confirmed)))
    const row = await db.classMembership.findUniqueOrThrow({ where: { id: emptied.id } })
    const enrollment = await db.enrollment.findFirstOrThrow({ where: { studentId: empty } })
    expect(row).toMatchObject({ endKind: 'SUBJECT_REMOVED', endActionId: enrollment.endActionId })
    expect(fromColumn(row.endedOn!)).toBe(TODAY)
    for (const { id } of kept) {
      expect(await db.classMembership.findUnique({ where: { id } })).toMatchObject({ endedOn: null })
    }
    const ended = (entries as { details: { studentId?: string; membershipEnded?: boolean } }[])
      .filter(({ details }) => details.studentId)
      .map(({ details }) => [details.studentId, details.membershipEnded])
    expect(new Map(ended as [string, boolean][])).toEqual(new Map([[empty, true], [active, false], [main, false]]))
  })

  it('keeps a subject-only membership with a completed subject', async () => {
    const c = await klass(thisYear, 1, ['فقه@1', 'صرف@2'])
    const student = await user('STUDENT')
    const { id } = await member(student, c, c.all, START, { kind: 'SUBJECT_ONLY', studyYear: 1 })
    await confirm('W5', (confirmed) => remove(c, c.o['صرف@2'], confirmed, FEBRUARY))
    expect(await db.classMembership.findUnique({ where: { id } })).toMatchObject({ endedOn: null })
  })

  it('does not accept a confirmation for an older number of students', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    await member(await user('STUDENT'), c, c.all, START)
    const seen = await remove(c, c.o['فقه@1'])
    if (seen.success || !('warnings' in seen)) throw new Error('no warning')
    await member(await user('STUDENT'), c, c.all, START)
    const confirmed = seen.warnings.map((g) => g.fingerprint)
    const outcome = await unchanged(() => remove(c, c.o['فقه@1'], confirmed))
    expect(outcome).toMatchObject({ warnings: [{ warnings: [{ code: 'W5', params: { count: 2 } }] }] })
  })

  it('answers that the data has changed for a removed subject or a wrong ID', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const classSubjectId = await linkOf(c, c.o['فقه@1'])
    const run = (id = classSubjectId) => removeClassSubject(at(admin, TODAY), { classSubjectId: id, confirmed: [] })
    // Also when both requests arrive at the same time
    expect((await Promise.all([run(), run()])).map(codes).sort()).toEqual(['academics.staleData', 'saved'])
    expect(codes(await unchanged(() => run()))).toBe('academics.staleData')
    expect(codes(await unchanged(() => run(NOBODY)))).toBe('academics.staleData')
  })

  it('does not touch the students of another class that gets the offering at the same time (5.15)', async () => {
    for (let i = 0; i < 10; i++) {
      const c = await klass(thisYear, 1, ['فقه@1'])
      const fresh = await klass(thisYear, 1, [])
      const student = await user('STUDENT')
      await member(student, fresh, [], START)
      const offeringId = c.o['فقه@1']
      const [added, removed] = await Promise.all([
        add(fresh, 'فقه@1', { students: [student], offeringId }), remove(c, offeringId),
      ])
      expect([codes(added), codes(removed)]).toEqual(['saved', 'saved'])
      expect((await enrollmentsOf(student)).map((e) => e.endedOn)).toEqual([null])
    }
  })

  it('saves nothing without its audit entries', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    await member(await user('STUDENT'), c, c.all, START)
    const seen = await remove(c, c.o['فقه@1'])
    const confirmed = !seen.success && 'warnings' in seen ? seen.warnings.map((g) => g.fingerprint) : []
    const classSubjectId = await linkOf(c, c.o['فقه@1'])
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => removeClassSubject(ctx, { classSubjectId, confirmed }))
  })

  it('ends the enrollments of 100 students at once, each with its own action', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    for (let i = 0; i < 100; i++) await member(await user('STUDENT'), c, c.all, START)
    const seen = await remove(c, c.o['فقه@1'])
    const confirmed = !seen.success && 'warnings' in seen ? seen.warnings.map((g) => g.fingerprint) : []
    const start = performance.now()
    expect(codes(await remove(c, c.o['فقه@1'], confirmed))).toBe('saved')
    expect(performance.now() - start).toBeLessThan(2_000)
    const ended = await db.enrollment.findMany({
      where: { offeringId: c.o['فقه@1'], endKind: 'SUBJECT_REMOVED' }, include: { endAction: true },
    })
    expect(ended).toHaveLength(100)
    expect(ended.every((e) => e.endAction?.studentId === e.studentId)).toBe(true)
  }, 30_000)
})

describe('Server Actions', () => {
  describe('addClassSubjectAction', () => {
    const valid = () => ({
      classId: NOBODY, subjectId: NOBODY, semester: 'FIRST', offeringId: null, studentIds: [], confirmed: [],
    })
    itIsAnAdminAction(addClassSubjectAction, valid, [
      { classId: 'x' }, { semester: 1 }, { offeringId: undefined }, { studentIds: ['x'] }, { studentIds: NOBODY },
      { confirmed: 'x' }, { startedOn: TODAY },
    ])

    it('saves and refreshes the page', async () => {
      const c = await klass(await year(2090), 1, []) // The action uses the real date
      await logInAs('ADMIN')
      const input = { ...valid(), classId: c.id, subjectId: await subject('فقه') }
      expect(await addClassSubjectAction(input)).toEqual({ success: true, data: { refused: [] } })
      expect(refresh).toHaveBeenCalledTimes(1)
    })
  })

  describe('removeClassSubjectAction', () => {
    itIsAnAdminAction(removeClassSubjectAction, () => ({ classSubjectId: NOBODY, confirmed: [] }), [
      { classSubjectId: 'x' }, { confirmed: null },
    ])

    it('saves and refreshes the page', async () => {
      const c = await klass(thisYear, 1, ['فقه@1']) // Without students, the date does not matter
      await logInAs('ADMIN')
      const input = { classSubjectId: await linkOf(c, c.o['فقه@1']), confirmed: [] }
      expect(codes(await removeClassSubjectAction(input))).toBe('saved')
      expect(refresh).toHaveBeenCalledTimes(1)
    })
  })
})
