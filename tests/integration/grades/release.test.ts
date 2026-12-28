import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { endMembership } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { gradesInClass } from '@/lib/db/queries/student-grades'
import { ACTIVITIES, isReady, pendingResults, subjectGrade } from '@/lib/grades'
import { saveActivities } from '@/lib/grades/activities'
import { settleStudents } from '@/lib/grades/automatic'
import { totalText } from '@/lib/grades/student-view'
import { changePassMark, endRelease, fillWithZero, releaseGrades } from '@/lib/grades/operations'
import { messages } from '@/lib/i18n'
import { at, codes, confirm, entriesOf, failsWithItsAuditEntry, fingerprints, insist, passed, saved, tally, unchanged } from '../academics/world'
import {
  asAdmin, asTeacher, enter, factOf, fill, gradeExam, gradeSchool, gradeStudent, NOW, parts, sit, transfer, type School, type Student,
} from './world'

vi.mock('@/lib/grades/automatic', () => ({ settleStudents: vi.fn(async () => {}) }))
beforeEach(() => vi.mocked(settleStudents).mockClear())

const A = 'a@1'
const stale = { success: false, error: 'academics.staleData' }
const forbidden = { success: false, error: 'auth.actionForbidden', field: undefined }
const release = (s: School, ready: string[], ctx = asAdmin(s.admin), key = A) => (confirmed: string[]) =>
  releaseGrades(ctx, { offerings: [{ offeringId: s.c.o[key], ready }], confirmed })
const end = (s: School, enrollmentIds: string[], ctx = asAdmin(s.admin)) => (confirmed: string[]) => endRelease(ctx, { enrollmentIds, confirmed })
const zero = (s: School, missing: Record<string, string[]>, ctx = asAdmin(s.admin)) => fillWithZero(ctx, { offeringId: s.c.o[A], missing, confirmed: [] })
const idOf = (student: Student) => student.e[A]
/** What the student gets on the page of the class */
const sees = async (s: School, student: Student) => {
  const [{ view }] = await gradesInClass(db, student.id, s.c.id, NOW)
  return view && 'grade' in view ? [view.state, view.grade, view.passed] : view
}
/** The grade of staff, for example ['75', true] */
const grade = async (student: Student) => {
  const e = await factOf(idOf(student))
  return [totalText(subjectGrade(e), 60), subjectGrade(e).final]
}
const openReleases = (student: Student) => db.gradeRelease.count({ where: { enrollmentId: idOf(student), endedAt: null } })

/** Two are ready with 75, the third one has no activities grade */
async function two() {
  const s = await gradeSchool(3)
  const [a, b, c] = s.students
  for (const student of [a, b]) await fill(s, student, A, 10, 20, '15')
  await sit(c.id, s.exams[A].midterm, 10)
  return { s, a, b, c }
}

describe('releaseGrades', () => {
  it('for the ready students, without the one that admin took out (6.4, 6.8)', async () => {
    const { s, a, b, c } = await two()
    expect(await sees(s, a)).toEqual(['PARTIAL', 'علامة جزئية: 60 من 80 حتى الآن', null])
    const before = [await sees(s, b), await sees(s, c)]
    const { data, entries } = await entriesOf(() => confirm('W47', release(s, [idOf(a)])))
    expect(data).toEqual({ released: 1 })
    expect(entries).toEqual([{ userId: s.admin, action: 'subject_grade_released', details: {
      studentId: a.id, enrollmentId: idOf(a), offeringId: s.c.o[A], classId: s.c.id, grade: '75', passed: true,
      warnings: [{ code: 'W47', params: { count: 1 } }],
    } }])
    expect(await sees(s, a)).toEqual(['FINAL', '75', true])
    expect([await sees(s, b), await sees(s, c)]).toEqual(before)
    expect(vi.mocked(settleStudents).mock.calls).toEqual([[[a.id], expect.any(Function)]])
  })

  it('writes down the points, so a corrected exam changes nothing by itself (3.7), but the next release has them', async () => {
    const { s, a } = await two()
    await confirm('W47', release(s, [idOf(a)]))
    await db.examQuestion.updateMany({ where: { examId: s.exams[A].midterm, position: 1 }, data: { points: 30 } })
    expect(await parts(idOf(a))).toBe('RESULT 10/20, RESULT 20/20, ACTIVITIES 15/20')
    await confirm('W51', end(s, [idOf(a)]))
    await confirm('W47', release(s, [idOf(a)]))
    expect([await parts(idOf(a)), await grade(a)]).toEqual(['RESULT 30/40, RESULT 20/20, ACTIVITIES 15/20', ['85', true]])
    expect(pendingResults(await factOf(idOf(a)))).toEqual([])
  })

  it('W46 and W48, for several offerings in one action, each with its own warnings (6.1)', async () => {
    const s = await gradeSchool(1, [A, 'b@2'])
    const same = await gradeSchool(1, [A], s)
    const [student] = s.students
    await fill(s, student, A, 10, 20, '15')
    await fill(s, student, 'b@2', 20, 20, '20')
    await fill(same, same.students[0], A, 0, 10, '5')
    await db.exam.update({ where: { id: s.exams[A].midterm }, data: { percentage: '30' } })
    // An exam outside the site has only the admin grade (3.5)
    const extra = await gradeExam({ admin: s.admin, offeringId: s.c.o['b@2'] }, 'ADDITIONAL', '10', '2027-06-25')
    await enter(s, student.e['b@2'], extra, '10', '10')
    const input = { offerings: [
      { offeringId: s.c.o[A], ready: [idOf(student)] }, { offeringId: s.c.o['b@2'], ready: [student.e['b@2']] },
      { offeringId: same.c.o[A], ready: [idOf(same.students[0])] },
    ] }
    const run = (confirmed: string[]) => releaseGrades(asAdmin(s.admin), { ...input, confirmed })
    const name = `${s.tag}a`
    const first = await run([])
    const groups = 'warnings' in first ? first.warnings.map(({ student: x, warnings }) => [x!.name, warnings]) : []
    expect(new Map(groups as [string, unknown][])).toEqual(new Map<string, unknown>([
      [`${name} (${s.c.name})`, [{ code: 'W46', params: { total: '90' } }]],
      [`${s.tag}b`, [
        { code: 'W46', params: { total: '110' } }, { code: 'W48', params: { exam: expect.any(String), subject: `${s.tag}b` } },
      ]],
    ]))
    const { data, entries } = await entriesOf(() => confirm('W46 W46 W48', run))
    expect(data).toEqual({ released: 3 })
    const details = (entries as { details: { offeringId: string } }[]).map((x) => x.details)
    expect(details.find((x) => x.offeringId === s.c.o[A])).toMatchObject({ grade: '70 من 90', warnings: [{ code: 'W46' }] })
    expect(details.find((x) => x.offeringId === same.c.o[A])).toMatchObject({ grade: '25', passed: false, warnings: [] })
    // One student, two subjects
    expect(vi.mocked(settleStudents).mock.calls[0][0].toSorted()).toEqual([student.id, same.students[0].id].sort())
  })

  it('W56 for a draft, for example of an exam on paper, and W48 again when it is published', async () => {
    const s = await gradeSchool(1)
    const [student] = s.students
    const { midterm, final } = s.exams[A]
    await sit(student.id, final, 20)
    await enter(s, idOf(student), midterm, '30.25', '40')
    await enter(s, idOf(student), ACTIVITIES, '20')
    const draft = { startsAt: null, endsAt: null, publishedAt: null }
    const { startsAt, publishedAt } = await db.exam.findUniqueOrThrow({ where: { id: midterm } })
    await db.exam.update({ where: { id: midterm }, data: draft })
    const run = release(s, [idOf(student)])
    const shown = await run([])
    const params = { exam: messages.exams.type.MIDTERM, subject: `${s.tag}a` }
    expect(shown).toMatchObject({ warnings: [{ warnings: [{ code: 'W56', params }] }] })
    // Published after admin read the warning, and its results are not out: another warning, and nothing is released
    const later = new Date(NOW.getTime() + 86_400_000)
    await db.exam.update({ where: { id: midterm }, data: { startsAt, endsAt: later, publishedAt } })
    expect(await unchanged(() => run(fingerprints(shown)))).toMatchObject({ warnings: [{ warnings: [{ code: 'W48', params }] }] })
    await db.exam.update({ where: { id: midterm }, data: draft })
    const { data, entries } = await entriesOf(() => confirm('W56', run))
    expect(data).toEqual({ released: 1 })
    // The grade that was entered by hand counts, and 90.25 has one decimal, halves up (5.5)
    expect(entries).toMatchObject([{ details: { grade: '90.3', passed: true, warnings: [{ code: 'W56' }] } }])
    expect(await sees(s, student)).toEqual(['FINAL', '90.3', true])
  })

  it('an exam with 0% gives no warning, published or a draft: it is no part of the grade', async () => {
    const s = await gradeSchool(1)
    const [student] = s.students
    await fill(s, student, A, 10, 20, '15')
    const exam = () => gradeExam({ admin: s.admin, offeringId: s.c.o[A] }, 'ADDITIONAL', '0', '2027-06-25')
    await exam()
    await db.exam.update({ where: { id: await exam() }, data: { startsAt: null, endsAt: null, publishedAt: null } })
    expect(await release(s, [idOf(student)])([])).toEqual({ success: true, data: { released: 1 } })
    expect(await sees(s, student)).toEqual(['FINAL', '75', true])
  })

  it('nobody ready (6.7)', async () => {
    const s = await gradeSchool(1)
    for (const offerings of [[], [{ offeringId: s.c.o[A], ready: [] }]]) {
      expect(await unchanged(() => releaseGrades(asAdmin(s.admin), { offerings, confirmed: [] }))).toMatchObject({ error: 'grades.nothingReady' })
    }
  })

  it('sent twice, or by two admins at once, releases once (15.8)', async () => {
    const { s, a, b } = await two()
    const run = release(s, [idOf(a), idOf(b)])
    const confirmed = fingerprints(await run([]))
    const other = release(s, [idOf(a), idOf(b)], asAdmin((await gradeSchool(0)).admin))
    const answers = await Promise.all([run(confirmed), other(confirmed)])
    expect(answers.map((x) => x.success && x.data.released).sort()).toEqual([0, 2])
    expect([await openReleases(a), await openReleases(b)]).toEqual([1, 1])
    expect(await unchanged(() => run([]))).toEqual({ success: true, data: { released: 0 } })
    expect(settleStudents).toHaveBeenCalledOnce()
  })

  it('refuses when a shown student is not ready any more, and never releases one that was not shown', async () => {
    const { s, a, b, c } = await two()
    const other = await gradeSchool(1)
    await fill(other, other.students[0], A, 20, 20, '20')
    // Not ready, of another offering, and nobody
    for (const wrong of [idOf(c), idOf(other.students[0]), randomUUID()]) {
      expect(await unchanged(() => release(s, [idOf(a), wrong])([])), wrong).toMatchObject(stale)
    }
    expect(await unchanged(() => release(s, [idOf(a), idOf(a)])([]))).toMatchObject(stale)
    const confirmed = fingerprints(await release(s, [idOf(a)])([]))
    // The third one is ready now, so the confirmed warning is not true any more. Admin did not see this student
    await enter(s, idOf(c), ACTIVITIES, '3')
    expect(await saved(release(s, [idOf(a)])(confirmed))).toEqual({ released: 1 })
    expect([await openReleases(b), await openReleases(c)]).toEqual([0, 0])
    await enter(s, idOf(b), ACTIVITIES, null)
    expect(await unchanged(() => release(s, [idOf(b), idOf(c)])([]))).toMatchObject(stale)
  })

  it('not for a student who left, or who was added by mistake (8.8, 8.10)', async () => {
    const { s, a, b } = await two()
    await saved(endMembership(at(s.admin, '2027-01-12'), { membershipId: a.membershipId, kind: 'LEFT', reason: 'x', endedOn: '2027-01-12' }))
    await saved(insist((confirmed) => markAddedByMistake(at(s.admin, '2027-01-12'), { membershipId: b.membershipId, confirmed })))
    for (const student of [a, b]) expect(await unchanged(() => release(s, [idOf(student)])([]))).toMatchObject(stale)
  })

  it('a student who joins later has the same action, and the others stay as they are (6.9). Also in a past year (6.11)', async () => {
    const s = await gradeSchool(1, [A], { start: 2024 })
    const [a] = s.students
    await fill(s, a, A, 10, 20, '15')
    await saved(release(s, [idOf(a)])([]))
    const [before] = await db.gradeRelease.findMany({ where: { enrollmentId: idOf(a) } })
    const late = await gradeStudent(s)
    await fill(s, late, A, 20, 20, '20')
    expect(await saved(release(s, [idOf(a), idOf(late)])([]))).toEqual({ released: 1 })
    expect(await db.gradeRelease.findMany({ where: { enrollmentId: idOf(a) } })).toEqual([before])
    expect(await grade(late)).toEqual(['100', true])
  })

  it('with moved grades, also after a second release (8.1)', async () => {
    const first = await gradeSchool(1)
    const second = await gradeSchool(0, [A], first)
    await fill(first, first.students[0], A, 10, 20, '15')
    const next = await transfer(first, first.students[0], second, '2027-01-12')
    await saved(release(second, [idOf(next)])([]))
    expect(await parts(idOf(next))).toBe('MOVED 10/20, MOVED 20/20, MOVED 15/20')
    expect((await factOf(idOf(next))).used.get(second.exams[A].final)).toMatchObject({ movedFromId: first.students[0].e[A], attemptId: null })
    expect(await grade(next)).toEqual(['75', true])
  })

  it('has limits, is only for admin, and saves nothing without its entries (6.1, 15.5)', async () => {
    const { s, a, b } = await two()
    const ids = (count: number) => Array.from({ length: count }, () => randomUUID())
    const many = [idOf(a), ...ids(1000)]
    expect(await unchanged(() => release(s, many)([]))).toMatchObject(stale)
    const offerings = [{ offeringId: s.c.o[A], ready: [idOf(a)] }, ...ids(60).map((offeringId) => ({ offeringId, ready: [] }))]
    expect(await unchanged(() => releaseGrades(asAdmin(s.admin), { offerings, confirmed: [] }))).toMatchObject(stale)
    expect(codes(await unchanged(() => releaseGrades(asAdmin(s.admin), { offerings: offerings.slice(0, 60), confirmed: [] })))).toBe('W47')

    const student = { ...asTeacher(a.id), actor: { id: a.id, role: 'STUDENT' as const } }
    for (const ctx of [asTeacher(s.teacher), student]) {
      for (const ready of [[idOf(a)], [], many]) expect(await unchanged(() => release(s, ready, ctx)([]))).toEqual(forbidden)
    }
    const confirmed = fingerprints(await release(s, [idOf(a), idOf(b)])([]))
    await failsWithItsAuditEntry(asAdmin(s.admin), (ctx) => release(s, [idOf(a), idOf(b)], ctx)(confirmed))
    expect(settleStudents).not.toHaveBeenCalled()
  })
})

describe('fillWithZero', () => {
  it('saves an admin grade of 0 for each missing part, and the student sees nothing of it (6.6)', async () => {
    const { s, c } = await two()
    await db.exam.update({ where: { id: s.exams[A].final }, data: { startsAt: new Date('2027-06-19T20:00:00Z'), endsAt: new Date('2027-06-19T22:00:00Z') } })
    const { final } = s.exams[A]
    const before = await sees(s, c)
    const { data, entries } = await entriesOf(() => saved(zero(s, { [idOf(c)]: [ACTIVITIES, final] })))
    expect(data).toEqual({ students: 1 })
    const details = { studentId: c.id, enrollmentId: idOf(c), offeringId: s.c.o[A], classId: s.c.id, old: null, oldOutOf: null, new: '0', missing: true, warnings: [] }
    expect(entries).toHaveLength(2)
    for (const [part, outOf] of [[ACTIVITIES, '20'], [final, '40']]) {
      expect(entries).toContainEqual({ userId: s.admin, action: 'admin_grade_saved', details: { ...details, part, outOf } })
    }
    expect([await sees(s, c), isReady(await factOf(idOf(c)))]).toEqual([before, true])
    // Sent twice
    expect(await unchanged(() => zero(s, { [idOf(c)]: [ACTIVITIES, final] }))).toEqual({ success: true, data: { students: 1 } })
    await saved(insist(release(s, [idOf(c)])))
    expect(await sees(s, c)).toEqual(['FINAL', '20', false])
    // A result that comes out later waits for admin (3.7)
    await sit(c.id, final, 20)
    expect(pendingResults(await factOf(idOf(c), new Date('2027-06-22T09:00:00Z'))).map((x) => x.part.key)).toEqual([final])
  })

  it('refuses other missing parts than the shown ones, and other students (15.8)', async () => {
    const { s, a, c } = await two()
    const other = await gradeSchool(1)
    const good = { [idOf(c)]: [ACTIVITIES] }
    for (const wrong of [
      {}, { [idOf(c)]: [] }, { [idOf(c)]: [ACTIVITIES, s.exams[A].final] }, { [idOf(c)]: [s.exams[A].final] },
      { ...good, [randomUUID()]: [ACTIVITIES] }, { ...good, [idOf(other.students[0])]: [ACTIVITIES] },
      Object.fromEntries(Array.from({ length: 1001 }, () => [randomUUID(), [ACTIVITIES]])),
    ]) expect(await unchanged(() => zero(s, wrong))).toMatchObject(stale)
    expect(await unchanged(() => zero(s, good, asTeacher(s.teacher)))).toEqual(forbidden)
    await failsWithItsAuditEntry(asAdmin(s.admin), (ctx) => zero(s, good, ctx))
    // Somebody entered the grade of the first one in the meantime. It stays
    await saved(zero(s, { [idOf(a)]: [ACTIVITIES], ...good }))
    expect(await parts(idOf(a))).toBe('RESULT 10/20, RESULT 20/20, ACTIVITIES 15/20')
    await saved(endMembership(at(s.admin, '2027-01-12'), { membershipId: a.membershipId, kind: 'LEFT', reason: 'x', endedOn: '2027-01-12' }))
    expect(await unchanged(() => zero(s, { [idOf(a)]: [ACTIVITIES] }))).toMatchObject(stale)
  })
})

it('the entry of a second release has the present grade, not the one of the first release (15.2)', async () => {
  const { s, a } = await two()
  await confirm('W47', release(s, [idOf(a)]))
  await confirm('W51', end(s, [idOf(a)]))
  // The question that the student had right is worth less now: 5 of 15 points, so 13.33 + 40 + 15
  await db.examQuestion.updateMany({ where: { examId: s.exams[A].midterm, position: 1 }, data: { points: 5 } })
  await saved(insist((confirmed) => changePassMark(asAdmin(s.admin), { academicYearId: s.yearId, seen: 60, passMark: '70', confirmed })))
  const { entries } = await entriesOf(() => confirm('W47', release(s, [idOf(a)])))
  expect(entries).toMatchObject([{ action: 'subject_grade_released', details: { grade: '68.3', passed: false } }])
  expect(await sees(s, a)).toEqual(['FINAL', '68.3', false])
})

describe('endRelease', () => {
  it('makes the grades partial again, after W51 and W52 (6.10)', async () => {
    const { s, a, b } = await two()
    await confirm('W47', release(s, [idOf(a), idOf(b)]))
    await passed(a.id, a.membershipId)
    vi.mocked(settleStudents).mockClear()
    const run = end(s, [idOf(a)])
    expect(await run([])).toMatchObject({ warnings: [
      { student: null, warnings: [{ code: 'W51', params: { count: 1 } }] }, { student: { id: a.id }, warnings: [{ code: 'W52' }] },
    ] })
    const { entries } = await entriesOf(() => confirm('W51 W52', run))
    expect(entries).toEqual([{ userId: s.admin, action: 'subject_grade_release_ended', details: {
      studentId: a.id, enrollmentId: idOf(a), offeringId: s.c.o[A], classId: s.c.id, old: '75', new: 'علامة جزئية: 75 من 100 حتى الآن',
      warnings: [{ code: 'W51', params: { count: 1 } }, { code: 'W52', params: { label: 'PASSED' } }],
    } }])
    // The activities are hidden again
    expect([await sees(s, a), await sees(s, b)]).toEqual([['PARTIAL', 'علامة جزئية: 60 من 80 حتى الآن', null], ['FINAL', '75', true]])
    expect(await db.gradeRelease.findFirst({ where: { enrollmentId: idOf(a) } })).toMatchObject({ endedAt: NOW, endedById: s.admin })
    expect(vi.mocked(settleStudents).mock.calls).toEqual([[[a.id], expect.any(Function)]])
    // Sent twice. The other one of the request still ends
    expect(await unchanged(() => run([]))).toEqual({ success: true, data: null })
    await confirm('W51', end(s, [idOf(a), idOf(b)]))
    expect([await openReleases(a), await openReleases(b)]).toEqual([0, 0])
  })

  it('opens the activities grade for the teacher again (6.10, 4.2)', async () => {
    const { s, a } = await two()
    const save = () => saveActivities(asTeacher(s.teacher), {
      offeringId: s.c.o[A], percentage: '20', grades: [{ id: idOf(a), value: '18', seen: ['15/1'] }],
    })
    await confirm('W47', release(s, [idOf(a)]))
    expect(await unchanged(save)).toMatchObject({ data: { released: [{ id: idOf(a) }] } })
    await confirm('W51', end(s, [idOf(a)]))
    expect(await save()).toMatchObject({ data: { values: { [idOf(a)]: '18/1' }, released: [] } })
    expect(await grade(a)).toEqual([expect.stringContaining('78'), false])
  })

  it('refuses a wrong ID and a teacher, and saves nothing without its entry', async () => {
    const { s, a } = await two()
    await confirm('W47', release(s, [idOf(a)]))
    for (const wrong of [[], [idOf(a), randomUUID()], Array.from({ length: 1001 }, () => randomUUID())]) {
      expect(await unchanged(() => end(s, wrong)([]))).toMatchObject(stale)
    }
    expect(await unchanged(() => end(s, [idOf(a)], asTeacher(s.teacher))([]))).toEqual(forbidden)
    const confirmed = fingerprints(await end(s, [idOf(a)])([]))
    await failsWithItsAuditEntry(asAdmin(s.admin), (ctx) => end(s, [idOf(a)], ctx)(confirmed))
    const answers = await Promise.all([end(s, [idOf(a)])(confirmed), end(s, [idOf(a)])(confirmed)])
    expect(tally(answers)).toEqual({ saved: 2 })
    expect(await db.auditLog.count({ where: { action: 'subject_grade_release_ended', details: { path: ['enrollmentId'], equals: idOf(a) } } })).toBe(1)
  })
})
