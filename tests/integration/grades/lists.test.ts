import { clearCookies } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { refresh } from 'next/cache'
import { describe, expect, it, vi } from 'vitest'
import { logInAs } from '../setup/log-in'
import { tryAgainAction } from '@/app/actions/grades'
import { endEnrollment, type Outcome } from '@/lib/academics'
import { hebronDay } from '@/lib/academics/calendar'
import { recordYearResult, withdrawYearResult } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { loadStudents } from '@/lib/db/queries/academic-state'
import { loadFacts, loadStudentFacts } from '@/lib/db/queries/grade-facts'
import { readyEnrollments, waitingForResult } from '@/lib/db/queries/grade-lists'
import { resultsByHand } from '@/lib/db/queries/grade-changes'
import { ACTIVITIES, isReady, mainSituation, subjectOnlyChanges } from '@/lib/grades'
import { settleStudents, tryAgain } from '@/lib/grades/automatic'
import { releaseGrades } from '@/lib/grades/operations'
import { itIsAnAdminAction } from '../academics/action-checks'
import { codes, confirm, entriesOf, insist, klass, member, membershipsOf, saved, unchanged } from '../academics/world'
import { NOW as LATER, randomWorld } from './helpers/random-world'
import { asAdmin, asTeacher, enter, fill, gradeSchool, NOW, release, type School, type Student } from './world'

vi.mock('@/lib/db/queries/grade-facts', { spy: true })

const [A, B] = ['a@1', 'b@2']
const clock = () => NOW
const waitingRow = async (studentId: string) => {
  const row = (await waitingForResult(db, NOW)).find((x) => x.studentId === studentId)
  return row && { class: row.class.name, membershipId: row.membershipId, failed: row.failed.map((f) => f.fact.offering.subject), automaticFailed: row.automaticFailed }
}
const releaseAll = async (s: School, student: Student, keys = Object.keys(student.e)) => {
  for (const key of keys) await release(s, student.e[key]) // Without the work after the commit, as if the server stopped there
}
/** Single subjects: only the activities count, with 100% */
async function addSingle(s: School, studentId: string, value: string) {
  const other = await gradeSchool(0, ['c@2'])
  await db.exam.updateMany({ where: { offeringId: other.c.o['c@2'] }, data: { percentage: '0' } })
  await db.offering.update({ where: { id: other.c.o['c@2'] }, data: { activitiesPercentage: '100' } })
  const { id, enrollments } = await member(studentId, other.c, other.c.all, '2026-09-01', { kind: 'SUBJECT_ONLY', source: 'ADMIN' })
  const enrollmentId = enrollments[other.c.o['c@2']]
  await enter(s, enrollmentId, ACTIVITIES, value, '100')
  return { id, enrollmentId, c: other.c, subject: `${other.tag}c` }
}
const byHand = (s: School, id: string, result: 'PASSED' | 'STAYED') => (confirmed: string[]) =>
  recordYearResult(asAdmin(s.admin), { memberships: [{ id }], result, confirmed })

describe('students who wait for a decision (10.6, 10.12)', () => {
  it('a failed subject: class, subject and no automatic failure. After the decision the student is gone', async () => {
    const s = await gradeSchool(1, [A, B])
    const [student] = s.students
    await fill(s, student, A, 0, 10, '5')
    await fill(s, student, B, 20, 20, '20')
    await releaseAll(s, student, [A])
    expect(await waitingRow(student.id)).toBeUndefined()
    await releaseAll(s, student, [B])
    expect(await waitingRow(student.id)).toEqual({ class: s.c.name, membershipId: student.membershipId, failed: [`${s.tag}a`], automaticFailed: false })
    // Trying again changes nothing for a failed subject
    expect(await unchanged(() => tryAgain(asAdmin(s.admin), { studentId: student.id }))).toEqual({ success: true, data: null })
    await saved(insist(byHand(s, student.membershipId, 'STAYED')))
    expect(await waitingRow(student.id)).toBeUndefined()
  })

  it('the server stopped after the release: "try again" records the result and moves the student', async () => {
    const s = await gradeSchool(1, [B])
    const [student] = s.students
    const next = await klass((await gradeSchool(0, [], { start: 2027 })).yearId, 2, [`${s.tag}n@1`])
    await db.class.update({ where: { id: s.c.id }, data: { nextClassId: next.id } })
    await fill(s, student, B, 20, 20, '20')
    await releaseAll(s, student)
    expect(await waitingRow(student.id)).toMatchObject({ failed: [], automaticFailed: true })
    const { data, entries } = await entriesOf(() => tryAgain(asAdmin(s.admin), { studentId: student.id }))
    expect(data).toEqual({ success: true, data: null })
    expect((entries as { userId: null; details: object }[]).map((x) => [x.userId, x.details])).toEqual([
      [null, expect.objectContaining({ automatic: true })], [null, expect.objectContaining({ automatic: true })],
    ])
    expect(await membershipsOf(student.id)).toEqual([`${s.c.name} MAIN 2026-09-01 PASSED`, `${next.name} MAIN 2027-06-20`])
    expect(await waitingRow(student.id)).toBeUndefined()
    expect(await unchanged(() => tryAgain(asAdmin(s.admin), { studentId: student.id }))).toEqual({ success: true, data: null })
  })

  it('a student who left the last open subject is listed, because that is no change of a grade (C5)', async () => {
    const s = await gradeSchool(1, [A, B])
    const [student] = s.students
    await fill(s, student, B, 20, 20, '20')
    await releaseAll(s, student, [B])
    expect(await waitingRow(student.id)).toBeUndefined()
    await saved(insist((confirmed) =>
      endEnrollment(asAdmin(s.admin), { enrollmentId: student.e[A], kind: 'LEFT', endedOn: '2026-12-01', reason: 'سبب', confirmed })
    ))
    expect(await waitingRow(student.id)).toMatchObject({ class: s.c.name, automaticFailed: true })
  })

  it('an automatic result that admin withdrew is not recorded again by itself, but the student is listed (C6)', async () => {
    const s = await gradeSchool(1, [B])
    const [student] = s.students
    await fill(s, student, B, 20, 20, '20')
    await saved(insist((confirmed) =>
      releaseGrades(asAdmin(s.admin), { offerings: [{ offeringId: s.c.o[B], ready: [student.e[B]] }], confirmed })
    ))
    expect(await waitingRow(student.id)).toBeUndefined()
    await saved(insist((confirmed) => withdrawYearResult(asAdmin(s.admin), { membershipId: student.membershipId, confirmed })))
    expect(await membershipsOf(student.id)).toEqual([`${s.c.name} MAIN 2026-09-01`])
    expect(await waitingRow(student.id)).toMatchObject({ automaticFailed: true })
    expect(await saved(tryAgain(asAdmin(s.admin), { studentId: student.id }))).toEqual({ reason: 'NO_CLASS' })
    expect(await waitingRow(student.id)).toBeUndefined()
  })

  it('a missing or wrong result of single subjects, with their class', async () => {
    const s = await gradeSchool(1, [B])
    const [{ id: studentId }] = s.students
    const single = await addSingle(s, studentId, '80')
    await release(s, single.enrollmentId)
    expect(await waitingRow(studentId)).toEqual({ class: single.c.name, membershipId: single.id, failed: [], automaticFailed: true })
    await settleStudents([studentId], clock)
    expect(await waitingRow(studentId)).toBeUndefined()
    await enter(s, single.enrollmentId, ACTIVITIES, '10', '100')
    expect(await waitingRow(studentId)).toMatchObject({ automaticFailed: true })
    await saved(insist(byHand(s, single.id, 'STAYED')))
    expect(await waitingRow(studentId)).toBeUndefined()
  })
})

describe('a result by hand that does not fit the grades (10.10)', () => {
  it('of the main class: W53 with every subject of that year, W54 without a failed subject', async () => {
    const s = await gradeSchool(1, [A, B])
    const [student] = s.students
    const single = await addSingle(s, student.id, '80')
    const id = student.membershipId
    const first = await byHand(s, id, 'PASSED')([])
    const params = (outcome: Outcome<unknown>) =>
      !outcome.success && 'warnings' in outcome ? outcome.warnings.flatMap((g) => g.warnings).find((w) => w.code === 'W53')?.params : null
    expect(codes(first)).toBe('W13 W53')
    expect(params(first)).toEqual({ subjects: [`${s.tag}a`, `${s.tag}b`, single.subject] })
    expect(codes(await byHand(s, id, 'STAYED')([]))).toBe('W13 W53 W54')

    await release(s, single.enrollmentId)
    await fill(s, student, A, 0, 10, '5')
    await fill(s, student, B, 20, 20, '20')
    await releaseAll(s, student, [A])
    expect(params(await byHand(s, id, 'PASSED')([]))).toEqual({ subjects: [`${s.tag}b`] })
    await releaseAll(s, student, [B])
    expect(codes(await byHand(s, id, 'STAYED')([]))).toBe('W13') // The failed subject fits
    const { entries } = await entriesOf(() => confirm('W13', byHand(s, id, 'STAYED')))
    expect(entries).toMatchObject([{ userId: s.admin, details: { warnings: [{ code: 'W13' }] } }])
  })

  it('of the main class with only passed subjects', async () => {
    const s = await gradeSchool(1, [B])
    const [student] = s.students
    await fill(s, student, B, 20, 20, '20')
    await releaseAll(s, student)
    expect(codes(await byHand(s, student.membershipId, 'PASSED')([]))).toBe('W13')
    const { entries } = await entriesOf(() => confirm('W13 W54', byHand(s, student.membershipId, 'STAYED')))
    expect(entries).toMatchObject([{ details: { warnings: [{ code: 'W13' }, { code: 'W54', params: {} }] } }])
    // Back to what the grades say
    expect(codes(await byHand(s, student.membershipId, 'PASSED')([]))).toBe('saved')
  })

  it('of single subjects: only their own ones, and W54 when the grades say the other', async () => {
    const later = new Date('2027-07-05T09:00:00Z') // Completed, so admin may record it
    const s = await gradeSchool(1, [B])
    const [{ id: studentId }] = s.students
    const single = await addSingle(s, studentId, '80')
    const record = (result: 'PASSED' | 'STAYED') => (confirmed: string[]) =>
      recordYearResult(asAdmin(s.admin, later), { memberships: [{ id: single.id }], result, confirmed })
    const open = await record('STAYED')([])
    expect(open).toMatchObject({ warnings: [{ warnings: [{ code: 'W53', params: { subjects: [single.subject] } }] }] })
    expect(codes(open)).toBe('W53') // While the grades say nothing, only W53
    await release(s, single.enrollmentId)
    expect(codes(await record('STAYED')([]))).toBe('W54')
    expect(codes(await record('PASSED')([]))).toBe('saved')
  })
})

it('a whole class at once: every student gets the own warnings, with one read of the grades', async () => {
  const s = await gradeSchool(3, [A, B])
  const [good, fails, open] = s.students
  for (const x of [good, fails]) {
    await fill(s, x, A, x === good ? 20 : 0, x === good ? 20 : 10, '5')
    await fill(s, x, B, 20, 20, '20')
    await releaseAll(s, x)
  }
  const read = vi.mocked(loadStudentFacts).mockClear()
  const input = { memberships: s.students.map((x) => ({ id: x.membershipId })), result: 'STAYED' as const, confirmed: [] }
  const outcome = await unchanged(() => recordYearResult(asAdmin(s.admin), input))
  expect(read).toHaveBeenCalledOnce()
  if (outcome.success || !('warnings' in outcome)) throw new Error('no warnings')
  const codesOf = (id: string) => outcome.warnings.filter((g) => g.student?.id === id).flatMap((g) => g.warnings.map((w) => w.code)).sort()
  expect([good, fails, open].map((x) => codesOf(x.id))).toEqual([['W13', 'W54'], ['W13'], ['W13', 'W53', 'W54']])
})

describe('tryAgainAction', () => {
  itIsAnAdminAction(tryAgainAction, () => ({ studentId: randomUUID() }), [{ studentId: 'x' }, { studentId: null }, { confirmed: ['x'] }])

  it('runs with the input of the form, and gives the reason to admin', async () => {
    const s = await gradeSchool(1, [B])
    const [student] = s.students
    await fill(s, student, B, 20, 20, '20')
    await releaseAll(s, student)
    clearCookies()
    await logInAs('ADMIN')
    // The real day: both exams are in the future, but the final grade has its points
    vi.mocked(refresh).mockClear()
    expect(await tryAgainAction({ studentId: student.id, confirmed: [] })).toEqual({ success: true, data: { reason: 'NO_CLASS' } })
    expect(refresh).toHaveBeenCalledOnce()
    expect(await membershipsOf(student.id)).toEqual([`${s.c.name} MAIN 2026-09-01 PASSED`])
  })

  it('is refused in the operation too, and an unknown student is old data', async () => {
    const s = await gradeSchool(1, [B])
    const [{ id: studentId }] = s.students
    const run = (ctx: ReturnType<typeof asAdmin>, id = studentId) => unchanged(() => tryAgain(ctx, { studentId: id }))
    expect(codes(await run(asTeacher(s.teacher)))).toBe('auth.actionForbidden')
    expect(codes(await run({ ...asAdmin(studentId), actor: { id: studentId, role: 'STUDENT' } }))).toBe('auth.actionForbidden')
    expect(codes(await run(asAdmin(s.teacher)))).toBe('auth.actionForbidden') // Not an admin in the database
    expect(codes(await run({ ...asAdmin(s.admin), actor: 'automatic' }))).toBe('auth.actionForbidden')
    expect(codes(await run(asAdmin(s.admin), randomUUID()))).toBe('academics.staleData')
    await db.user.update({ where: { id: s.admin }, data: { deactivatedAt: NOW } })
    expect(codes(await run(asAdmin(s.admin)))).toBe('auth.actionForbidden')
  })
})

// The last one, because `unchanged` reads every row of the database
it('the lists are the same as a search over all students (13.6)', async () => {
  await randomWorld(11, 250)
  for (const now of [LATER, NOW]) {
    const all = (await db.enrollment.findMany({ select: { id: true }, orderBy: { id: 'asc' } })).map(({ id }) => id)
    const ready = (await loadFacts(db, all, now)).filter((e) => isReady(e)).map((e) => e.id)
    expect(ready.length).toBeGreaterThan(20)
    expect((await readyEnrollments(db, now)).map((e) => e.id)).toEqual(ready)

    const ids = (await db.user.findMany({ where: { role: 'STUDENT' }, select: { id: true } })).map(({ id }) => id)
    const [states, facts] = [await loadStudents(db, ids), Map.groupBy(await loadStudentFacts(db, ids, now), (f) => f.studentId)]
    const hand = await resultsByHand(db, ids)
    const found = ids.flatMap((id) => {
      const [s, own] = [states.get(id)!, facts.get(id) ?? []]
      const { state } = mainSituation(s, own, hebronDay(now))
      const automaticFailed = state === 'PASSED' || subjectOnlyChanges(s, own, hand).length > 0
      return state === 'WAITS' || automaticFailed ? [`${id} ${state === 'WAITS'} ${automaticFailed}`] : []
    })
    const list = await waitingForResult(db, now)
    expect(list.map((x) => `${x.studentId} ${x.failed.length > 0} ${x.automaticFailed}`).sort()).toEqual(found.sort())
    for (const end of [' true false', ' false true']) expect([end, found.some((text) => text.endsWith(end))]).toEqual([end, true])
  }

  // All of them at once: every result that the grades give, and nothing else. In groups, so with few reads
  const ids = (await db.user.findMany({ where: { role: 'STUDENT' }, select: { id: true } })).map(({ id }) => id)
  const [states, facts] = [await loadStudents(db, ids), Map.groupBy(await loadStudentFacts(db, ids, LATER), (f) => f.studentId)]
  const hand = await resultsByHand(db, ids)
  const results = async () => new Map((await db.classMembership.findMany({ select: { id: true, result: true } })).map((m) => [m.id, m.result]))
  const expected = await results()
  const changed = ids.flatMap((id) => {
    const [s, own] = [states.get(id)!, facts.get(id) ?? []]
    const main = mainSituation(s, own, hebronDay(LATER))
    const singles = subjectOnlyChanges(s, own, hand).map((x) => ({ id: x.membershipId, to: x.to }))
    return [...singles, ...(main.state === 'PASSED' ? [{ id: main.membership.id, to: 'PASSED' as const }] : [])]
  })
  for (const { id, to } of changed) expected.set(id, to)
  expect(changed.length).toBeGreaterThan(20)
  const read = vi.mocked(loadStudentFacts).mockClear()
  await settleStudents(ids, () => LATER)
  expect(read.mock.calls.length).toBeLessThan(changed.length / 5)
  expect(await results()).toEqual(expected)
}, 120_000)
