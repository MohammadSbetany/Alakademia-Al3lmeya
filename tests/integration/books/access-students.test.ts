import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import {
  addClassSubject, addStudents, endEnrollment, endMembership, enrollInSubject, markAddedByMistake,
  removeClassSubject, transferStudent, undoMembership, type Outcome,
} from '@/lib/academics'
import { recordYearResult } from '@/lib/academics/placing'
import { deactivateAccount, reactivateAccount } from '@/lib/accounts'
import { bookPlaces, fileAccess, type Reader } from '@/lib/books'
import { db } from '@/lib/db'
import { at, insist, klass, saved, subject, year, type TestClass } from '../academics/world'
import { bookAnswer, newEdition, readable, reader, replaceFile, uploader, type TestEdition } from './world'

// Only the random test keeps what it read. All other tests, and the first call for each student, read the database
const kept = vi.hoisted(() => {
  const read = new Map<string, unknown>()
  const state = { on: false }
  const once = <Tx, T>(name: string, load: (tx: Tx, ids: string[]) => Promise<T>) => (tx: Tx, ids: string[]): Promise<T> => {
    if (!state.on) return load(tx, ids)
    const key = [name, ...ids].join(' ')
    if (!read.has(key)) read.set(key, load(tx, ids))
    return read.get(key) as Promise<T>
  }
  return { state, once }
})
vi.mock('@/lib/db/queries/academic-state', async (actual) => {
  const real = await actual<typeof import('@/lib/db/queries/academic-state')>()
  return { ...real, loadStudents: kept.once('students', real.loadStudents), loadMoves: kept.once('moves', real.loadMoves) }
})
vi.mock('@/lib/db/queries/books', async (actual) => {
  const real = await actual<typeof import('@/lib/db/queries/books')>()
  return { ...real, editionsOf: kept.once('editions', real.editionsOf) }
})

// Requirement 5. The changes run with the real operations of the academic structure

const SEPTEMBER = '2030-09-01'
const NOVEMBER = '2030-11-10'
const FEBRUARY = '2031-02-10'
const JULY = '2031-07-05'

let admin: string
let year2030: string
let year2031: string
const editions: Record<string, TestEdition> = {}
beforeAll(async () => {
  admin = await uploader()
  year2030 = await year(2030)
  year2031 = await year(2031)
  editions.fiqh = await newEdition(await subject('فقه'))
  editions.fiqh2031 = await newEdition(await subject('فقه'), { startYearId: year2031 })
  editions.hadith = await newEdition(await subject('حديث'))
  editions.nahw = await newEdition(await subject('نحو'))
  editions.sarf = await newEdition(await subject('صرف'))
})

const books = (student: Reader) => readable(student, editions)
/** Admin does this on that day, and confirms every warning */
const act = <T>(day: string, run: (ctx: ReturnType<typeof at>, confirmed: string[]) => Promise<Outcome<T>>) =>
  saved(insist((confirmed) => run(at(admin, day), confirmed)))

/** A student who is added to the class on this day, and the membership */
async function studentIn(c: TestClass, offeringIds = c.all, day = SEPTEMBER, student?: Reader) {
  const s = student ?? (await reader('STUDENT'))
  await act(day, (ctx, confirmed) => addStudents(ctx, { classId: c.id, studentIds: [s.id], offeringIds, startedOn: day, confirmed }))
  const { id } = await db.classMembership.findFirstOrThrow({ where: { studentId: s.id, classId: c.id, mistakeActionId: null } })
  return { s, id }
}
const leave = (membershipId: string, day: string) =>
  act(day, (ctx) => endMembership(ctx, { membershipId, kind: 'LEFT', reason: 'سفر', endedOn: day }))
const mark = (membershipId: string, day: string) =>
  act(day, (ctx, confirmed) => markAddedByMistake(ctx, { membershipId, confirmed }))
const undo = (membershipId: string, day: string) =>
  act(day, (ctx, confirmed) => undoMembership(ctx, { membershipId, confirmed }))
const result = (membershipId: string, value: 'PASSED' | 'STAYED') =>
  act(JULY, (ctx, confirmed) => recordYearResult(ctx, { memberships: [{ id: membershipId }], result: value, confirmed }))
const addSubject = async (c: TestClass, name: string, day: string) => {
  const input = { classId: c.id, studentIds: [], semester: 'SECOND' as const, subjectId: await subject(name), offeringId: null }
  await act(day, (ctx, confirmed) => addClassSubject(ctx, { ...input, confirmed }))
}
const removeSubject = async (c: TestClass, name: string, day: string) => {
  const { id: classSubjectId } = await db.classSubject.findFirstOrThrow({ where: { classId: c.id, offeringId: c.o[name], removedAt: null } })
  await act(day, (ctx, confirmed) => removeClassSubject(ctx, { classSubjectId, confirmed }))
}

// The real operations need more than the default time on a busy computer
describe('a student', { timeout: 30_000 }, () => {
  it('without a class reads nothing (5.10), and a new class gives only its own books (5.9)', async () => {
    const student = await reader('STUDENT')
    expect(await books(student)).toEqual([])
    expect(await bookPlaces(student)).toEqual([])
    const [own, other] = [await klass(year2030, 1, ['حديث@1']), await klass(year2030, 1, ['نحو@1'])]
    await studentIn(other)
    await studentIn(own, own.all, SEPTEMBER, student)
    expect(await books(student)).toEqual(['hadith'])
    expect(await bookPlaces(student)).toEqual([
      { subjectId: editions.hadith.subjectId, yearStart: '2030-09-01', classId: own.id },
    ])
  })

  it('keeps the books of the class with every label (5.1)', async () => {
    const c = await klass(year2030, 1, ['فقه@1', 'حديث@2'])
    const [current, passed, stayed, left] = [await studentIn(c), await studentIn(c), await studentIn(c), await studentIn(c)]
    await leave(left.id, NOVEMBER)
    await result(passed.id, 'PASSED')
    await result(stayed.id, 'STAYED')
    for (const { s } of [current, passed, stayed, left]) expect(await books(s)).toEqual(['fiqh', 'hadith'])
  })

  it('reads the books of all subjects of the class, also postponed ones (5.2)', async () => {
    const c = await klass(year2030, 1, ['فقه@1', 'نحو@1', 'حديث@2'])
    expect(await books((await studentIn(c, [c.o['فقه@1']])).s)).toEqual(['fiqh', 'hadith', 'nahw'])
  })

  it('gets no subject that came after leaving or after the result (5.3)', async () => {
    const c = await klass(year2030, 1, ['حديث@1'])
    const [left, finished, current] = [await studentIn(c), await studentIn(c), await studentIn(c)]
    await leave(left.id, NOVEMBER)
    await addSubject(c, 'نحو', FEBRUARY)
    await result(finished.id, 'PASSED')
    await addSubject(c, 'صرف', '2031-07-06')
    expect(await books(left.s)).toEqual(['hadith'])
    expect(await books(finished.s)).toEqual(['hadith', 'nahw'])
    expect(await books(current.s)).toEqual(['hadith', 'nahw', 'sarf'])
  })

  it('keeps a subject that ended early or was removed from the class (5.4)', async () => {
    const c = await klass(year2030, 1, ['حديث@2', 'نحو@2', 'صرف@2'])
    const single = await reader('STUDENT')
    for (const name of ['حديث@2', 'نحو@2']) {
      await act(SEPTEMBER, (ctx, confirmed) =>
        enrollInSubject(ctx, { studentId: single.id, classId: c.id, offeringId: c.o[name], countedStudyYear: 1, confirmed }))
    }
    // Only the own subjects of a subject-only membership (5.5)
    expect(await books(single)).toEqual(['hadith', 'nahw'])
    const { id } = await db.enrollment.findFirstOrThrow({ where: { studentId: single.id, offeringId: c.o['حديث@2'] } })
    await act(NOVEMBER, (ctx, confirmed) =>
      endEnrollment(ctx, { enrollmentId: id, kind: 'LEFT', reason: 'سفر', endedOn: NOVEMBER, confirmed }))
    await removeSubject(c, 'نحو@2', NOVEMBER)
    expect(await books(single)).toEqual(['hadith', 'nahw'])
  })

  it('loses the books of a class that was a mistake, but not those of another class, and gets them back (5.6, 5.7)', async () => {
    const [a, b] = [await klass(year2030, 1, ['حديث@1', 'نحو@2']), await klass(year2030, 1, ['حديث@1', 'صرف@2'])]
    const { s, id } = await studentIn(a)
    await act(NOVEMBER, (ctx, confirmed) =>
      enrollInSubject(ctx, { studentId: s.id, classId: b.id, offeringId: b.o['صرف@2'], countedStudyYear: 1, confirmed }))
    expect(await books(s)).toEqual(['hadith', 'nahw', 'sarf'])
    await mark(id, NOVEMBER)
    expect(await books(s)).toEqual(['sarf'])
    await undo(id, NOVEMBER)
    expect(await books(s)).toEqual(['hadith', 'nahw', 'sarf'])
  })

  it('has the books of both classes after a transfer, also after it was undone', async () => {
    const a = await klass(year2030, 1, ['حديث@2', 'نحو@2'])
    const b = await klass(year2030, 1, ['حديث@2', 'صرف@2'], { 'حديث@2': a.o['حديث@2'] })
    const { s, id } = await studentIn(a)
    const { membershipId } = await act(NOVEMBER, (ctx, confirmed) =>
      transferStudent(ctx, { membershipId: id, classId: b.id, offeringIds: b.all, date: NOVEMBER, confirmed }))
    // The same enrollment in حديث went on with the new class
    expect(await db.enrollmentMove.count({ where: { fromMembershipId: id } })).toBe(1)
    expect(await books(s)).toEqual(['hadith', 'nahw', 'sarf'])
    await undo(id, NOVEMBER)
    expect(await books(s)).toEqual(['hadith', 'nahw', 'sarf'])
    // The new class was only a mistake
    await mark(membershipId, NOVEMBER)
    expect(await books(s)).toEqual(['hadith', 'nahw'])
  })

  it('reads the edition of each year in which the subject was taken, also when it is repeated (5.8)', async () => {
    const [first, again] = [await klass(year2030, 1, ['فقه@1']), await klass(year2031, 1, ['فقه@1'])]
    const { s, id } = await studentIn(first)
    expect(await books(s)).toEqual(['fiqh'])
    await result(id, 'STAYED')
    const second = await studentIn(again, again.all, '2031-09-01', s)
    expect(await books(s)).toEqual(['fiqh', 'fiqh2031'])
    await mark(second.id, '2031-09-02')
    expect(await books(s)).toEqual(['fiqh'])
    expect(await books((await studentIn(again, again.all, '2031-09-01')).s)).toEqual(['fiqh2031'])
  })

  it('has the same books after the account was deactivated and active again (5.11)', async () => {
    const { s } = await studentIn(await klass(year2030, 1, ['نحو@1']))
    const by = { id: admin, ipAddress: null }
    expect(await deactivateAccount(by, s.id)).toMatchObject({ success: true })
    expect(await reactivateAccount(by, s.id)).toMatchObject({ success: true })
    expect(await books(s)).toEqual(['nahw'])
  })

  it('learns only about the own book that it is hidden or has a new file', async () => {
    const { s } = await studentIn(await klass(year2030, 1, ['سيرة@1']))
    const stranger = await reader('STUDENT')
    const edition = await newEdition(await subject('سيرة'))
    const current = await replaceFile(edition.id)
    const reasons = async (who: Reader) => Promise.all([edition.fileId, current].map(async (id) => {
      const access = await fileAccess(who, id)
      return access.ok ? 'reads' : access.reason
    }))
    expect(await reasons(s)).toEqual(['updated', 'reads'])
    await db.bookEdition.update({ where: { id: edition.id }, data: { hiddenAt: new Date() } })
    expect(await reasons(s)).toEqual(['hidden', 'hidden'])
    expect(await reasons(stranger)).toEqual(['forbidden', 'forbidden'])
  })

  it('does not get the rights of a student with another role', async () => {
    const { s } = await studentIn(await klass(year2030, 1, ['نحو@1']))
    expect(await books({ id: s.id, role: 'TEACHER' })).toEqual([])
  })
})

// ---- The same question, answered a second time by one simple query ----

/** 5.1 to 5.8, straight from the tables: the classes, then their subjects, then the edition of the year, if any */
function expectedBooks(studentIds: string[]) {
  return db.$queryRaw<{ studentId: string; classId: string; subjectId: string; editionId: string | null }[]>`
    WITH valid AS (SELECT * FROM class_memberships WHERE student_id = ANY(${studentIds}::uuid[]) AND mistake_action_id IS NULL),
    taken AS (
      SELECT v.student_id, v.class_id, e.offering_id FROM enrollments e JOIN valid v ON v.id = e.membership_id
      UNION
      SELECT v.student_id, v.class_id, e.offering_id FROM enrollment_moves x
        JOIN valid v ON v.id = x.from_membership_id JOIN enrollments e ON e.id = x.enrollment_id
      UNION
      SELECT v.student_id, v.class_id, cs.offering_id FROM valid v JOIN class_subjects cs ON cs.class_id = v.class_id
      WHERE v.kind = 'MAIN'
        AND (cs.removed_at IS NULL OR cs.removed_at > v.created_at)
        AND (v.ended_on IS NULL OR (cs.created_at AT TIME ZONE 'Asia/Hebron')::date <= v.ended_on)
        AND (v.ended_on IS NOT NULL OR v.result_at IS NULL OR cs.created_at <= v.result_at)
    )
    SELECT DISTINCT taken.student_id AS "studentId", c.id AS "classId", o.subject_id AS "subjectId", best.id AS "editionId"
    FROM taken
      JOIN offerings o ON o.id = taken.offering_id
      JOIN classes c ON c.id = taken.class_id
      JOIN academic_years y ON y.id = c.academic_year_id
      LEFT JOIN LATERAL (
        SELECT b.id FROM book_editions b LEFT JOIN academic_years s ON s.id = b.start_year_id
        WHERE b.subject_id = o.subject_id AND (s.id IS NULL OR s.start_date <= y.start_date)
        ORDER BY s.start_date DESC NULLS LAST LIMIT 1
      ) best ON true`
}

/** Numbers from 0 to 1. The same seed gives the same ones (mulberry32) */
function randomNumbers(state: number) {
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

const STUDENTS = 80

it(`gives ${STUDENTS} random students exactly the books of a second calculation`, async () => {
  const random = randomNumbers(39)
  const chance = (part: number) => random() < part
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)]
  const names = Array.from({ length: 7 }, (_, i) => `عشوائي ${i}`)
  const starts = [2040, 2041, 2042]
  const yearIds: string[] = []
  for (const start of starts) yearIds.push(await year(start))
  const subjectIds: string[] = []
  for (const name of names) subjectIds.push(await subject(name))
  // Some subjects have no book, some only from a later year on
  const all: TestEdition[] = []
  for (const subjectId of subjectIds.slice(1)) {
    if (chance(0.7)) all.push(await newEdition(subjectId))
    for (const startYearId of yearIds) if (chance(0.35)) all.push(await newEdition(subjectId, { startYearId }))
  }
  // Few days, so that much happens on the same one. 22:30 is already the next day in Hebron
  const someMonths = (count: number) => Math.floor(random() * count) * 30
  const moment = (start: number) => new Date(Date.UTC(start, 8, 1 + someMonths(6), chance(0.5) ? 22 : 9, 30))
  const later = (value: Date) => new Date(value.getTime() + someMonths(4) * 86_400_000)
  const dayOf = (value: Date) => value.toISOString().slice(0, 10)

  // Everything is made here first and saved in a few queries, because many queries are slow on a busy computer
  const offerings: Prisma.OfferingCreateManyInput[] = []
  const links: (Prisma.ClassSubjectCreateManyInput & { createdAt: Date; removedAt: Date | null })[] = []
  const classes: { id: string; start: number; offeringIds: string[] }[] = []
  for (const [i, start] of starts.entries()) {
    const shared = subjectIds.flatMap((subjectId) => (['FIRST', 'SECOND'] as const).map((semester) =>
      ({ id: randomUUID(), subjectId, academicYearId: yearIds[i], semester })))
    offerings.push(...shared)
    for (let n = 0; n < 3; n++) {
      const { id: classId } = await klass(yearIds[i], 1, [])
      for (const { id: offeringId, subjectId, semester } of shared) {
        if (chance(0.6)) continue
        const createdAt = moment(start)
        links.push({ classId, offeringId, subjectId, semester, createdAt, removedAt: chance(0.4) ? later(createdAt) : null })
      }
      classes.push({ id: classId, start, offeringIds: shared.map((offering) => offering.id) })
    }
  }

  const students: Reader[] = []
  const actions: Prisma.StudentActionCreateManyInput[] = []
  const memberships: (Prisma.ClassMembershipCreateManyInput & { id: string; createdAt: Date; start: number })[] = []
  const enrollments: (Prisma.EnrollmentCreateManyInput & { id: string })[] = []
  const moves: Prisma.EnrollmentMoveCreateManyInput[] = []
  for (let n = 0; n < STUDENTS; n++) {
    const student = await reader('STUDENT')
    students.push(student)
    const studentId = student.id
    const newAction = () => {
      const id = randomUUID()
      actions.push({ id, studentId, createdAt: new Date() })
      return id
    }
    const own: typeof memberships = []
    const active = new Set<string>()
    const chosen = classes.filter(() => chance(0.3))
    for (const [i, { id: classId, start, offeringIds }] of chosen.entries()) {
      const createdAt = moment(start)
      const startedOn = new Date(dayOf(createdAt))
      // Only the last class can be open. The others ended early, or with a result, or with both (W14)
      const ending = i === chosen.length - 1 && chance(0.3) ? 'none' : pick(['left', 'result', 'result', 'both'])
      const mistake = chance(0.2)
      const endedOn = ending === 'left' || ending === 'both' ? new Date(dayOf(later(createdAt))) : null
      const hasResult = ending === 'result' || ending === 'both'
      const id = randomUUID()
      own.push({
        id, studentId, classId, start, kind: chance(0.7) ? 'MAIN' : 'SUBJECT_ONLY', createdAt, openedAt: createdAt,
        startedOn, startActionId: newAction(),
        ...(endedOn && { endedOn, endKind: 'LEFT', endActionId: newAction() }),
        ...(hasResult && { result: 'PASSED', resultAt: later(createdAt), resultActionId: newAction() }),
        ...(mistake && { mistakeActionId: newAction() }),
      })
      for (const offeringId of offeringIds) {
        if (!chance(0.15)) continue
        const enrollmentEnd = endedOn ?? (mistake ? startedOn : null)
        // An offering counts only once
        if (!enrollmentEnd && active.has(offeringId)) continue
        if (!enrollmentEnd) active.add(offeringId)
        enrollments.push({
          id: randomUUID(), studentId, membershipId: id, offeringId, countedStudyYear: 1, countedYearSource: 'CLASS',
          startedOn, startActionId: newAction(),
          ...(enrollmentEnd && { endedOn: enrollmentEnd, endKind: 'LEFT', endActionId: newAction() }),
        })
      }
    }
    memberships.push(...own)
    // Some subjects went on with another class of the same year
    for (const enrollment of enrollments.filter((e) => e.studentId === studentId)) {
      const from = own.find((m) => m.id === enrollment.membershipId)!
      const others = own.filter((to) => to !== from && to.start === from.start)
      if (others.length === 0 || chance(0.4)) continue
      const { id: toMembershipId } = pick(others)
      moves.push({
        enrollmentId: enrollment.id, fromMembershipId: from.id, toMembershipId, movedOn: new Date(`${from.start}-12-01`),
        actionId: newAction(),
      })
      enrollment.membershipId = toMembershipId
    }
  }
  await db.offering.createMany({ data: offerings })
  await db.classSubject.createMany({ data: links })
  await db.studentAction.createMany({ data: actions })
  await db.classMembership.createMany({ data: memberships.map(({ start: _, ...data }) => data) })
  await db.enrollment.createMany({ data: enrollments })
  await db.enrollmentMove.createMany({ data: moves })

  const rows = Map.groupBy(await expectedBooks(students.map((s) => s.id)), (row) => row.studentId)
  const count = {
    allowed: 0, refused: 0, moves: moves.length, mistakes: memberships.filter((m) => m.mistakeActionId).length,
    removedBefore: 0, addedAfterLeaving: 0, addedAfterResult: 0,
  }
  // Nothing changes from here on, so each history and each list of editions is read only once
  kept.state.on = true
  try {
    for (const [n, student] of students.entries()) {
      const own = rows.get(student.id) ?? []
      const expectedPlaces = own.map((row) => `${row.classId} ${row.subjectId}`).sort()
      const places = await bookPlaces(student)
      expect(places.map(({ classId, subjectId }) => `${classId} ${subjectId}`).sort(), `student ${n}`).toEqual(expectedPlaces)
      const expected = [...new Set(own.flatMap(({ editionId }) => editionId ?? []))].sort()
      const found: string[] = []
      for (const edition of all) if ((await bookAnswer(student, edition)) === 'reads') found.push(edition.id)
      expect(found.sort(), `student ${n}`).toEqual(expected)
      count.allowed += expected.length
      count.refused += all.length - expected.length

      // How often a date alone decided that the student does not get a subject of the class
      for (const m of memberships.filter((m) => m.studentId === student.id && m.kind === 'MAIN' && !m.mistakeActionId)) {
        for (const link of links.filter((l) => l.classId === m.classId)) {
          if (expectedPlaces.includes(`${link.classId} ${link.subjectId}`)) continue
          if (link.removedAt && link.removedAt <= m.createdAt) count.removedBefore += 1
          else if (m.endedOn) count.addedAfterLeaving += 1
          else count.addedAfterResult += 1
        }
      }
    }
  } finally {
    kept.state.on = false
  }
  // Each of these really happened often
  for (const [what, times] of Object.entries(count)) expect([what, times > 20]).toEqual([what, true])
}, 60_000)
