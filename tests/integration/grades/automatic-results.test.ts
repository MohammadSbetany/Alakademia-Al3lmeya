import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runChange } from '@/lib/academics/change'
import { recordYearResult } from '@/lib/academics/year-results'
import { db } from '@/lib/db'
import * as facts from '@/lib/db/queries/grade-facts'
import { ACTIVITIES, partsOf } from '@/lib/grades'
import { settleResults, settleStudents } from '@/lib/grades/automatic'
import { lockSubjects } from '@/lib/grades/locks'
import { endRelease, releaseGrades, saveAdminGrade } from '@/lib/grades/operations'
import { entryKey, resultKeyOf } from '@/lib/grades/staff-view'
import { confirm, entriesOf, insist, member, membershipsOf, saved, unchanged } from '../academics/world'
import { waitingForLocks } from '../setup/locks'
import { ownerDb } from '../setup/owner-db'
import { asAdmin, enter, factOf, fill, gradeSchool, gradeStudent, NOW, release, type School, type Student } from './world'

vi.mock('@/lib/db/queries/grade-facts', { spy: true })
afterEach(() => vi.restoreAllMocks())

const [A, B] = ['a@1', 'b@2']
const clock = () => NOW
const byAction = (a: unknown, b: unknown) => ((a as Entry).action < (b as Entry).action ? -1 : 1)
type Entry = { action: string }

/** The real release, with everything that runs after its commit */
const releaseOf = (s: School, key: string, students: Student[]) => saved(insist((confirmed) =>
  releaseGrades(asAdmin(s.admin), { offerings: [{ offeringId: s.c.o[key], ready: students.map((x) => x.e[key]) }], confirmed })
))
/** An admin grade by the real operation, from the page as it is now. `part`: the ID of an exam, or the activities */
const setGrade = async (s: School, enrollmentId: string, value: string, part = ACTIVITIES) => {
  const e = await factOf(enrollmentId)
  const input = { enrollmentId, part, seen: entryKey(e, part), seenResult: resultKeyOf(e, partsOf(e.offering).find((p) => p.key === part)!), value }
  return saved(insist((confirmed) => saveAdminGrade(asAdmin(s.admin), { ...input, confirmed })))
}
const resultOf = async (membershipId: string) => (await db.classMembership.findUniqueOrThrow({ where: { id: membershipId } })).result
const byHand = (s: School, id: string, result: 'PASSED' | 'STAYED') =>
  saved(insist((confirmed) => recordYearResult(asAdmin(s.admin), { memberships: [{ id }], result, confirmed })))
/** Adds a single subject of another class. Only the activities count there, with 100% */
async function addSingle(s: School, student: Student, key = 'c@2') {
  const other = await gradeSchool(0, [key])
  await db.exam.updateMany({ where: { offeringId: other.c.o[key] }, data: { percentage: '0' } })
  await db.offering.update({ where: { id: other.c.o[key] }, data: { activitiesPercentage: '100' } })
  const { id, enrollments } = await member(student.id, other.c, other.c.all, '2026-09-01', { kind: 'SUBJECT_ONLY', source: 'ADMIN' })
  return { school: other, key, membershipId: id, enrollmentId: enrollments[other.c.o[key]] }
}
const releaseSingle = ({ school, key, enrollmentId }: Awaited<ReturnType<typeof addSingle>>) => saved(insist((confirmed) =>
  releaseGrades(asAdmin(school.admin), { offerings: [{ offeringId: school.c.o[key], ready: [enrollmentId] }], confirmed })
))

describe('the result of the main class', () => {
  it('is recorded once with the last release, as an automatic change (7.9, 10.1, 15.3)', async () => {
    const s = await gradeSchool(1, [A, B])
    const [student] = s.students
    for (const key of [A, B]) await fill(s, student, key, 20, 20, '20')
    await releaseOf(s, A, [student])
    expect(await resultOf(student.membershipId)).toBeNull() // Only semester 1 (10.7)
    const { entries } = await entriesOf(() => releaseOf(s, B, [student]))
    expect(entries.toSorted(byAction)).toMatchObject([
      { userId: s.admin, action: 'subject_grade_released' },
      { userId: null, action: 'year_result_recorded', details: {
        studentId: student.id, membershipId: student.membershipId, old: null, new: 'PASSED', warnings: [{ code: 'W13' }], automatic: true,
      } },
    ])
    expect(await resultOf(student.membershipId)).toBe('PASSED')
    await unchanged(() => settleStudents([student.id, student.id], clock))
  })

  it('a failed subject, a missing grade and a subject without a release give none (10.6)', async () => {
    const s = await gradeSchool(3, [A, B])
    const [fails, missing, open] = s.students
    await fill(s, fails, A, 0, 10, '5')
    await fill(s, fails, B, 20, 20, '20')
    await fill(s, missing, B, 20, 20, '20')
    for (const key of [A, B]) await fill(s, open, key, 20, 20, '20')
    await releaseOf(s, A, [fails])
    await releaseOf(s, B, [fails, missing, open])
    for (const x of s.students) expect(await resultOf(x.membershipId)).toBeNull()
    // The failed subject is corrected: 0 + 20 + 20 is not enough, but an admin grade for the midterm is (7.9)
    await setGrade(s, fails.e[A], '40', s.exams[A].midterm)
    expect(await resultOf(fails.membershipId)).toBe('PASSED')
  })

  it('does not change after a later change of a grade (7.8)', async () => {
    const s = await gradeSchool(1, [B])
    const [student] = s.students
    await fill(s, student, B, 10, 20, '5')
    await releaseOf(s, B, [student])
    expect(await resultOf(student.membershipId)).toBe('PASSED')
    await setGrade(s, student.e[B], '0') // 60 is still enough
    await confirm('W51 W52', (confirmed) => endRelease(asAdmin(s.admin), { enrollmentIds: [student.e[B]], confirmed }))
    expect(await resultOf(student.membershipId)).toBe('PASSED')
  })

  it('of admin stays, also when the grades say something else', async () => {
    const s = await gradeSchool(1, [B])
    const [student] = s.students
    await byHand(s, student.membershipId, 'STAYED')
    await fill(s, student, B, 20, 20, '20')
    const { entries } = await entriesOf(() => releaseOf(s, B, [student]))
    expect(entries).toMatchObject([{ action: 'subject_grade_released' }])
    expect(await resultOf(student.membershipId)).toBe('STAYED')
  })

  it('waits for the subjects with other classes too (10.1)', async () => {
    const s = await gradeSchool(1, [B])
    const [student] = s.students
    const single = await addSingle(s, student)
    await fill(s, student, B, 20, 20, '20')
    await releaseOf(s, B, [student])
    expect(await resultOf(student.membershipId)).toBeNull()
    await setGrade(s, single.enrollmentId, '100')
    await releaseSingle(single)
    expect(await membershipsOf(student.id)).toEqual([
      `${s.c.name} MAIN 2026-09-01 PASSED`, `${single.school.c.name} SUBJECT_ONLY 2026-09-01 PASSED`,
    ])
  })
})

describe('the result of single subjects (10.11)', () => {
  it('is recorded before the end of the semester, changes and is withdrawn with the grade', async () => {
    const s = await gradeSchool(1, [B])
    const [student] = s.students
    const single = await addSingle(s, student)
    await setGrade(s, single.enrollmentId, '100')
    const entries = [
      await entriesOf(() => releaseSingle(single)),
      await entriesOf(() => setGrade(s, single.enrollmentId, '25')),
      await entriesOf(() => saved(insist((confirmed) => endRelease(asAdmin(s.admin), { enrollmentIds: [single.enrollmentId], confirmed })))),
    ].map((x) => x.entries.find((entry) => (entry as Entry).action.startsWith('year_result')))
    expect(entries).toMatchObject([
      { userId: null, action: 'year_result_recorded', details: { membershipId: single.membershipId, old: null, new: 'PASSED', automatic: true } },
      { userId: null, action: 'year_result_changed', details: { old: 'PASSED', new: 'STAYED', automatic: true } },
      { userId: null, action: 'year_result_withdrawn', details: { old: 'STAYED', automatic: true } },
    ])
    expect(await resultOf(single.membershipId)).toBeNull()
  })

  it('is withdrawn for every student of a group, each with the own audit entry', async () => {
    const s = await gradeSchool(2, [B])
    const singles = [await addSingle(s, s.students[0]), await addSingle(s, s.students[1])]
    for (const single of singles) {
      await setGrade(s, single.enrollmentId, '100')
      await releaseSingle(single)
    }
    await db.gradeRelease.updateMany({
      where: { enrollmentId: { in: singles.map((x) => x.enrollmentId) } }, data: { endedAt: NOW, endedById: s.admin },
    })
    const { entries } = await entriesOf(() => settleStudents(s.students.map((x) => x.id), clock))
    const withdrawn = singles.map((x, i) => ({
      userId: null, action: 'year_result_withdrawn',
      details: expect.objectContaining({ studentId: s.students[i].id, membershipId: x.membershipId, old: 'PASSED' }),
    }))
    expect(entries).toHaveLength(2)
    expect(entries).toEqual(expect.arrayContaining(withdrawn))
    for (const x of singles) expect(await resultOf(x.membershipId)).toBeNull()
  })

  it('of admin is never touched', async () => {
    const s = await gradeSchool(1, [B])
    const single = await addSingle(s, s.students[0])
    await setGrade(s, single.enrollmentId, '100')
    await releaseSingle(single)
    await byHand(s, single.membershipId, 'STAYED')
    await setGrade(s, single.enrollmentId, '95')
    await setGrade(s, single.enrollmentId, '5')
    await setGrade(s, single.enrollmentId, '100')
    expect(await resultOf(single.membershipId)).toBe('STAYED')
    await unchanged(() => settleResults(s.students[0].id, clock))
  })
})

describe('a failure (10.12)', () => {
  it('of one student leaves the release and the others, and the log has only the ID', async () => {
    const s = await gradeSchool(3, [B])
    const [a, broken, c] = s.students
    for (const x of s.students) await fill(s, x, B, 20, 20, '20')
    const { loadStudentFacts } = await vi.importActual<typeof facts>('@/lib/db/queries/grade-facts')
    // Both the read of all students and the one of this student fail
    vi.mocked(facts.loadStudentFacts).mockImplementation(async (tx, ids, now) => {
      if (ids.includes(broken.id)) throw new Error('STUDENT 0599123456')
      return loadStudentFacts(tx, ids, now)
    })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await releaseOf(s, B, s.students)).toEqual({ released: 3 })
    expect(await Promise.all(s.students.map((x) => resultOf(x.membershipId)))).toEqual(['PASSED', null, 'PASSED'])
    expect(await db.gradeRelease.count({ where: { enrollmentId: { in: s.students.map((x) => x.e[B]) } } })).toBe(3)
    expect(log).toHaveBeenCalledOnce()
    const text = JSON.stringify(log.mock.calls)
    expect(text).toContain(broken.id)
    for (const secret of ['0599123456', 'STUDENT', a.id, c.id]) expect(text).not.toContain(secret)
  })

  it('a stopped change is logged too: admin opened the same class again', async () => {
    const s = await gradeSchool(1, [B])
    const [student] = s.students
    const single = await addSingle(s, student)
    await setGrade(s, single.enrollmentId, '100')
    await releaseSingle(single)
    await member(student.id, single.school.c, [], '2027-06-01', { kind: 'SUBJECT_ONLY' })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await saved(insist((confirmed) => endRelease(asAdmin(s.admin), { enrollmentIds: [single.enrollmentId], confirmed })))
    expect(log.mock.calls.map(([text]) => text)).toEqual([expect.stringMatching(new RegExp(`${student.id}: Error academics.staleData`))])
    expect(await resultOf(single.membershipId)).toBe('PASSED')
  })

  it('of one student among 52: the group of 50 and the other one of the next group are saved, each with one own audit entry', async () => {
    const s = await gradeSchool(0, [B])
    await db.exam.updateMany({ where: { offeringId: s.c.o[B] }, data: { percentage: '0' } })
    await db.offering.update({ where: { id: s.c.o[B] }, data: { activitiesPercentage: '100' } })
    const students = await Promise.all(Array.from({ length: 52 }, async () => {
      const x = await gradeStudent(s)
      await enter(s, x.e[B], ACTIVITIES, '100', '100')
      await release(s, x.e[B])
      return x
    }))
    const ids = students.map((x) => x.id).sort() // The order of the groups: 50 and 2
    const broken = ids[50]
    await ownerDb.$executeRawUnsafe(`CREATE FUNCTION refuse_result() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.student_id = '${broken}' THEN RAISE EXCEPTION 'STUDENT 0599123456'; END IF; RETURN NEW; END $$`)
    await ownerDb.$executeRaw`CREATE TRIGGER refuse_result BEFORE UPDATE ON class_memberships FOR EACH ROW EXECUTE FUNCTION refuse_result()`
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const settled = async () => (await entriesOf(() => settleStudents(ids, clock))).entries as (Entry & { details: { studentId: string } })[]
    const entries = await settled().finally(() => ownerDb.$executeRaw`DROP TRIGGER refuse_result ON class_memberships`)
    const passed = async () => (await db.classMembership.findMany({ where: { classId: s.c.id, result: 'PASSED' } })).map((m) => m.studentId).sort()
    const others = ids.filter((id) => id !== broken)
    expect(await passed()).toEqual(others)
    expect(entries.map((x) => x.details.studentId).sort()).toEqual(others)
    for (const entry of entries) {
      expect(entry).toMatchObject({ userId: null, action: 'year_result_recorded', details: { new: 'PASSED', warnings: [{ code: 'W13' }], automatic: true } })
    }
    const failures = log.mock.calls.map(([text]) => String(text)).filter((text) => text.startsWith('Automatic year result'))
    expect(failures).toEqual([expect.stringContaining(broken)])
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/0599|STUDENT/)
    // The next time only the one that is left
    expect(await settled()).toMatchObject([{ details: { studentId: broken } }])
    expect(await passed()).toEqual(ids)
  })

  it('an answer that refuses one student of a group stops none of the others', async () => {
    const s = await gradeSchool(2, [B])
    const singles = [await addSingle(s, s.students[0]), await addSingle(s, s.students[1])]
    for (const single of singles) {
      await setGrade(s, single.enrollmentId, '100')
      await releaseSingle(single)
    }
    // Admin opened the same class again for the one who comes first, so this result cannot be withdrawn
    const [first, second] = s.students[0].id < s.students[1].id ? [0, 1] : [1, 0]
    await member(s.students[first].id, singles[first].school.c, [], '2027-06-01', { kind: 'SUBJECT_ONLY' })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await db.gradeRelease.updateMany({
      where: { enrollmentId: { in: singles.map((x) => x.enrollmentId) } }, data: { endedAt: NOW, endedById: s.admin },
    })
    await settleStudents(s.students.map((x) => x.id), clock)
    expect(await resultOf(singles[first].membershipId)).toBe('PASSED')
    expect(await resultOf(singles[second].membershipId)).toBeNull()
    expect(log.mock.calls.map(([text]) => text)).toEqual([expect.stringContaining(`${s.students[first].id}: Error academics.staleData`)])
  })

  it('none at the border of the 200 students that are read at once', async () => {
    const s = await gradeSchool(3, [B])
    for (const x of s.students) {
      await fill(s, x, B, 20, 20, '20')
      await release(s, x.e[B])
    }
    const [a, b, c] = s.students.map((x) => x.id)
    const unknown = Array.from({ length: 198 }, () => randomUUID())
    await settleStudents([a, ...unknown, b, c], clock) // b is number 200, c is number 201
    expect(await Promise.all(s.students.map((x) => resultOf(x.membershipId)))).toEqual(['PASSED', 'PASSED', 'PASSED'])
  })

  it('an unknown student changes nothing', async () => {
    await unchanged(() => settleStudents([randomUUID()], clock))
    expect(await unchanged(() => settleResults(randomUUID(), clock))).toMatchObject({ error: 'academics.staleData' })
  })
})

it('waits for a change of a grade of this student, and uses what it saved (6.1 of the design)', async () => {
  const s = await gradeSchool(1, [B])
  const [student] = s.students
  await fill(s, student, B, 20, 20, '20')
  let settled: Promise<unknown> | undefined
  await saved(runChange<null>(asAdmin(s.admin), async (c) => {
    await lockSubjects(c, { offeringIds: [s.c.o[B]] })
    settled = settleResults(student.id, clock)
    await waitingForLocks(1)
    // A release that commits later than the start of the automatic change
    await c.tx.gradeRelease.create({ data: { id: randomUUID(), enrollmentId: student.e[B], releasedAt: NOW, releasedById: s.admin } })
    return { success: true, data: null }
  }, null))
  expect(await settled).toEqual({ success: true, data: true })
})

it('two students of the same subject do not wait for each other for a grade', async () => {
  const s = await gradeSchool(0, [B])
  const [a, b] = [await gradeStudent(s), await gradeStudent(s)]
  for (const x of [a, b]) {
    await fill(s, x, B, 20, 20, '20')
    await release(s, x.e[B])
  }
  const outcomes = await Promise.all([settleResults(a.id, clock), settleResults(b.id, clock), settleResults(a.id, clock)])
  expect(outcomes.map((x) => x.success && x.data).filter(Boolean)).toHaveLength(2)
})
