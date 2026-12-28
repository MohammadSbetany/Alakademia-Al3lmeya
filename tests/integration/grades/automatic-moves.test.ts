import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { markAddedByMistake, recordRecitation, recordYearResult, setNextClass } from '@/lib/academics/placing'
import { deactivateAccount, reactivateAccount } from '@/lib/accounts'
import { db } from '@/lib/db'
import { findWaiting } from '@/lib/db/queries/academic-lists'
import { placeAutomatically, placeWaiting, settleStudents, stoppedMoves, type Stopped } from '@/lib/grades/automatic'
import { releaseGrades } from '@/lib/grades/operations'
import { enrollmentsOf, entriesOf, inAnyOrder, insist, klass, member, membershipsOf, saved, unchanged, type TestClass } from '../academics/world'
import { ownerDb } from '../setup/owner-db'
import { asAdmin, fill, gradeSchool, NOW, type School, type Student } from './world'

vi.mock('@/lib/security/log-error', { spy: true })
const { logUnexpectedError } = await import('@/lib/security/log-error')
afterEach(() => vi.mocked(logUnexpectedError).mockClear())

const B = 'b@2'
const DAY = '2027-06-20'
const clock = () => NOW

/** A class whose students have full marks in semester 2, and the class that they go to */
async function twoClasses({ students = 1, studyYear = 1, connected = true } = {}) {
  const s = await gradeSchool(students, [B], { studyYear })
  const { yearId } = await gradeSchool(0, [], { start: 2027 })
  const next = await klass(yearId, studyYear + 1, [`${s.tag}n@1`, `${s.tag}m@2`])
  if (connected) await db.class.update({ where: { id: s.c.id }, data: { nextClassId: next.id } })
  for (const x of s.students) await fill(s, x, B, 20, 20, '20')
  return { s, next, student: s.students[0] }
}
const releaseOf = (s: School, students: Student[]) => saved(insist((confirmed) =>
  releaseGrades(asAdmin(s.admin), { offerings: [{ offeringId: s.c.o[B], ready: students.map((x) => x.e[B]) }], confirmed })
))
const recite = (s: School, studentId: string, result: 'PASSED' | 'NOT_PASSED', recitedOn: string) =>
  saved(recordRecitation(asAdmin(s.admin), { id: randomUUID(), studentId, result, recitedOn }))
const connect = (s: School, nextClassId: string | null) => saved(setNextClass(asAdmin(s.admin), { id: s.c.id, nextClassId }))

const old = (c: TestClass) => `${c.name} MAIN 2026-09-01 PASSED`
const moved = (c: TestClass) => `${c.name} MAIN ${DAY}`
/** The reason, with the codes of the warnings. Both ways to ask it must agree, and neither changes anything */
async function reasonOf(studentId: string): Promise<string | undefined> {
  const text = (x: Stopped | null | undefined) =>
    x ? [x.reason, ...(x.reason === 'WARNINGS' ? x.warnings.flatMap((g) => g.warnings.map((w) => w.code)) : [])].join(' ') : undefined
  const shown = text((await unchanged(() => stoppedMoves(db, [studentId], DAY))).get(studentId))
  expect(text(await unchanged(() => placeAutomatically(studentId, clock)))).toBe(shown)
  return shown
}

describe('the move after the release (10.2)', () => {
  it.each([1, 3])('from study year %i to the next class with all its subjects', async (studyYear) => {
    const { s, next, student } = await twoClasses({ studyYear })
    const { entries } = await entriesOf(() => releaseOf(s, [student]))
    expect(entries).toHaveLength(3)
    expect(entries).toContainEqual({ userId: null, action: 'class_student_added', details: {
      actionId: expect.any(String), studentId: student.id, classId: next.id, membershipId: expect.any(String), date: DAY,
      enrolled: inAnyOrder(next.all), warnings: [], automatic: true,
    } })
    expect(await membershipsOf(student.id)).toEqual([old(s.c), moved(next)])
    expect((await enrollmentsOf(student.id)).filter((text) => text.startsWith(next.name))).toHaveLength(2)
    // A second run does nothing
    await unchanged(() => settleStudents([student.id], clock))
    expect(await reasonOf(student.id)).toBeUndefined()
  })

  it('without a subject that was removed from the next class', async () => {
    const { s, next, student } = await twoClasses()
    const [removed, stays] = next.all
    await db.classSubject.updateMany({ where: { classId: next.id, offeringId: removed }, data: { removedAt: NOW } })
    await releaseOf(s, [student])
    expect(await membershipsOf(student.id)).toEqual([old(s.c), moved(next)])
    const enrolled = await db.enrollment.findMany({ where: { studentId: student.id, membership: { classId: next.id } } })
    expect(enrolled.map((e) => e.offeringId)).toEqual([stays])
  })

  it('to study year 3 needs the year 3 recitation, and goes on when it is passed (10.4)', async () => {
    const { s, next, student } = await twoClasses({ studyYear: 2 })
    await releaseOf(s, [student])
    expect(await membershipsOf(student.id)).toEqual([old(s.c)])
    expect(await reasonOf(student.id)).toBe('WARNINGS W11')
    await recite(s, student.id, 'NOT_PASSED', '2027-06-01')
    expect(await membershipsOf(student.id)).toEqual([old(s.c)])
    await recite(s, student.id, 'PASSED', '2027-06-02')
    expect(await membershipsOf(student.id)).toEqual([old(s.c), moved(next)])
    expect(logUnexpectedError).not.toHaveBeenCalled()
  })

  it('a passed recitation before the release is enough', async () => {
    const { s, next, student } = await twoClasses({ studyYear: 2 })
    await recite(s, student.id, 'PASSED', '2027-06-02')
    await releaseOf(s, [student])
    expect(await membershipsOf(student.id)).toEqual([old(s.c), moved(next)])
  })

  it('study year 4 is the last one: only the result', async () => {
    const s = await gradeSchool(1, [B], { studyYear: 4 })
    await fill(s, s.students[0], B, 20, 20, '20')
    await releaseOf(s, s.students)
    expect(await membershipsOf(s.students[0].id)).toEqual([old(s.c)])
    expect(await reasonOf(s.students[0].id)).toBeUndefined()
  })
})

describe('without a move the result stays, with the reason (10.3)', () => {
  it('no next class. Later admin sets one, and only the students who wait are placed (10.4)', async () => {
    const { s, next, student } = await twoClasses({ students: 3, connected: false })
    const [, inactive, byHand] = s.students
    await saved(insist((confirmed) =>
      recordYearResult(asAdmin(s.admin), { memberships: [{ id: byHand.membershipId }], result: 'PASSED', confirmed })
    ))
    await deactivateAccount({ id: s.admin, ipAddress: null }, inactive.id)
    await releaseOf(s, s.students)
    expect([await reasonOf(student.id), await reasonOf(inactive.id), await reasonOf(byHand.id)]).toEqual(['NO_CLASS', 'NO_CLASS', 'BY_HAND'])
    await connect(s, next.id)
    expect(await membershipsOf(student.id)).toEqual([old(s.c), moved(next)])
    for (const x of [inactive, byHand]) expect(await membershipsOf(x.id)).toEqual([old(s.c)])
    expect([await reasonOf(inactive.id), await reasonOf(byHand.id)]).toEqual(['WARNINGS W9', 'BY_HAND'])
    // The account is active again (10.4)
    await reactivateAccount({ id: s.admin, ipAddress: null }, inactive.id)
    expect((await membershipsOf(inactive.id))[1]).toMatch(new RegExp(`^${next.name} MAIN \\d{4}-\\d\\d-\\d\\d$`)) // On the real day
    await reactivateAccount({ id: s.admin, ipAddress: null }, byHand.id)
    expect(await membershipsOf(byHand.id)).toEqual([old(s.c)])
  })

  it('a next class that does not fit any more counts as not set', async () => {
    const { s, next, student } = await twoClasses()
    await db.class.update({ where: { id: next.id }, data: { studyYear: 3 } })
    await releaseOf(s, [student])
    expect(await reasonOf(student.id)).toBe('NO_CLASS')
  })

  it('the student took a subject of the next class before', async () => {
    const { s, next, student } = await twoClasses()
    const { yearId } = await gradeSchool(0, [], { start: 2025 })
    const early = await klass(yearId, 1, [`${s.tag}n@1`])
    await member(student.id, early, early.all, '2025-09-01', { kind: 'SUBJECT_ONLY', source: 'ADMIN' })
    await releaseOf(s, [student])
    expect(await reasonOf(student.id)).toBe('OWN_PLACEMENT')
    expect((await membershipsOf(student.id)).some((text) => text.startsWith(next.name))).toBe(false)
  })

  it('added to the next class by mistake: never again by itself (10.5)', async () => {
    const { s, next, student } = await twoClasses()
    await releaseOf(s, [student])
    const placed = await db.classMembership.findFirstOrThrow({ where: { studentId: student.id, classId: next.id } })
    await saved(insist((confirmed) => markAddedByMistake(asAdmin(s.admin), { membershipId: placed.id, confirmed })))
    expect(await reasonOf(student.id)).toBe('MISTAKE')
    await connect(s, null)
    await connect(s, next.id)
    expect(await membershipsOf(student.id)).toEqual([old(s.c), `${moved(next)} MISTAKE`])
  })

  it('a class that admin chose stays', async () => {
    const { s, next, student } = await twoClasses({ connected: false })
    await releaseOf(s, [student])
    const { yearId } = await gradeSchool(0, [], { start: 2027 })
    const chosen = await klass(yearId, 2, [])
    await member(student.id, chosen, [], '2027-06-21')
    await connect(s, next.id)
    expect(await membershipsOf(student.id)).toEqual([old(s.c), `${chosen.name} MAIN 2027-06-21`])
    expect(await reasonOf(student.id)).toBeUndefined()
  })

  it('of one student in a whole class: the others are placed in the same change, each with the own audit entry', async () => {
    const { s, next } = await twoClasses({ students: 4 })
    const [first, inactive, repeats, last] = s.students
    await deactivateAccount({ id: s.admin, ipAddress: null }, inactive.id)
    const early = await klass((await gradeSchool(0, [], { start: 2025 })).yearId, 1, [`${s.tag}n@1`])
    await member(repeats.id, early, early.all, '2025-09-01', { kind: 'SUBJECT_ONLY', source: 'ADMIN' })
    const { entries } = await entriesOf(() => releaseOf(s, s.students))
    const added = (entries as { action: string; details: { studentId: string; warnings: unknown[]; enrolled: string[] } }[])
      .filter((x) => x.action === 'class_student_added').map((x) => x.details)
    expect(added.map((x) => x.studentId).sort()).toEqual([first.id, last.id].sort())
    for (const x of added) expect(x).toMatchObject({ warnings: [], enrolled: next.all })
    for (const x of [first, last]) expect(await membershipsOf(x.id)).toEqual([old(s.c), moved(next)])
    // Saved together: the same moment
    const opened = await db.classMembership.findMany({ where: { classId: next.id }, select: { createdAt: true } })
    expect(new Set(opened.map((x) => x.createdAt.getTime())).size).toBe(1)
    expect([await reasonOf(inactive.id), await reasonOf(repeats.id)]).toEqual(['WARNINGS W9', 'OWN_PLACEMENT'])
    expect(logUnexpectedError).not.toHaveBeenCalled()
  })

  it('of several students at once: each one waits with the own warnings', async () => {
    const { s } = await twoClasses({ students: 2, studyYear: 2 })
    const [open, inactive] = s.students
    await recite(s, inactive.id, 'PASSED', '2027-06-01')
    await deactivateAccount({ id: s.admin, ipAddress: null }, inactive.id)
    await releaseOf(s, s.students)
    const codesOf = (x?: Stopped) => (x?.reason === 'WARNINGS' ? x.warnings.flatMap((g) => g.warnings.map((w) => w.code)) : x)
    const stopped = await stoppedMoves(db, s.students.map((x) => x.id), DAY)
    expect([codesOf(stopped.get(open.id)), codesOf(stopped.get(inactive.id))]).toEqual([['W11'], ['W9']])
  })

  it('a failure of the move: the result stays, the log has only the ID, and the waiting list can tell', async () => {
    const { s, next, student } = await twoClasses({ students: 2 })
    const [, other] = s.students
    // The database refuses the new membership of one student
    await ownerDb.$executeRawUnsafe(`CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.student_id = '${student.id}' AND NEW.class_id = '${next.id}' THEN RAISE EXCEPTION 'STUDENT 0599123456'; END IF; RETURN NEW; END $$`)
    await ownerDb.$executeRaw`CREATE TRIGGER refuse BEFORE INSERT ON class_memberships FOR EACH ROW EXECUTE FUNCTION refuse()`
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await releaseOf(s, s.students)).toEqual({ released: 2 })
    } finally {
      await ownerDb.$executeRaw`DROP TRIGGER refuse ON class_memberships`
    }
    expect(await membershipsOf(student.id)).toEqual([old(s.c)])
    expect(await membershipsOf(other.id)).toEqual([old(s.c), moved(next)])
    const text = JSON.stringify(log.mock.calls)
    log.mockRestore()
    expect(text).toContain(student.id)
    expect(text).not.toMatch(/0599|STUDENT/)
    expect(await stoppedMoves(db, s.students.map((x) => x.id), DAY)).toEqual(new Map([[student.id, { reason: 'ERROR' }]]))
    await placeWaiting([student.id], clock)
    expect(await membershipsOf(student.id)).toEqual([old(s.c), moved(next)])
  })
})

it('two tries at once place the student once', async () => {
  const { s, next, student } = await twoClasses({ connected: false })
  await releaseOf(s, [student])
  await db.class.update({ where: { id: s.c.id }, data: { nextClassId: next.id } })
  expect(await Promise.all([1, 2, 3].map(() => placeAutomatically(student.id, clock)))).toEqual([null, null, null])
  expect(await membershipsOf(student.id)).toEqual([old(s.c), moved(next)])
})

it('everybody on the waiting list who passed has a reason for the page', async () => {
  const waiting = await findWaiting(db, true, { skip: 0, take: 1_000 })
  const stopped = await stoppedMoves(db, waiting.map((row) => row.studentId), DAY)
  expect(waiting.length).toBeGreaterThan(3)
  expect([...stopped.keys()].sort()).toEqual(waiting.map((row) => row.studentId).sort())
})
