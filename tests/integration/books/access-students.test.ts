import { beforeAll, describe, expect, it } from 'vitest'
import type { Semester } from '@/generated/prisma/client'
import {
  addClassSubject, addStudents, endEnrollment, endMembership, enrollInSubject, markAddedByMistake, recordYearResult,
  removeClassSubject, transferStudent, undoMembership, type Outcome,
} from '@/lib/academics'
import { deactivateAccount, reactivateAccount } from '@/lib/accounts'
import { bookPlaces, fileAccess, type Reader } from '@/lib/books'
import { db } from '@/lib/db'
import { at, insist, klass, member, saved, subject, year, type TestClass } from '../academics/world'
import { bookAnswer, newEdition, readable, reader, replaceFile, uploader, type TestEdition } from './world'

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
  act(JULY, (ctx, confirmed) => recordYearResult(ctx, { membershipIds: [membershipId], result: value, confirmed }))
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
function expectedBooks(studentId: string) {
  return db.$queryRaw<{ classId: string; subjectId: string; editionId: string | null }[]>`
    WITH valid AS (SELECT * FROM class_memberships WHERE student_id = ${studentId}::uuid AND mistake_action_id IS NULL),
    taken AS (
      SELECT v.class_id, e.offering_id FROM enrollments e JOIN valid v ON v.id = e.membership_id
      UNION
      SELECT v.class_id, e.offering_id FROM enrollment_moves x
        JOIN valid v ON v.id = x.from_membership_id JOIN enrollments e ON e.id = x.enrollment_id
      UNION
      SELECT v.class_id, cs.offering_id FROM valid v JOIN class_subjects cs ON cs.class_id = v.class_id
      WHERE v.kind = 'MAIN'
        AND (cs.removed_at IS NULL OR cs.removed_at > v.created_at)
        AND (v.ended_on IS NULL OR (cs.created_at AT TIME ZONE 'Asia/Hebron')::date <= v.ended_on)
        AND (v.ended_on IS NOT NULL OR v.result_at IS NULL OR cs.created_at <= v.result_at)
    )
    SELECT DISTINCT c.id AS "classId", o.subject_id AS "subjectId", best.id AS "editionId" FROM taken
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

it('gives 80 random students exactly the books of a second calculation', async () => {
  const random = randomNumbers(39)
  const chance = (part: number) => random() < part
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)]
  const names = Array.from({ length: 7 }, (_, i) => `عشوائي ${i}`)
  const starts = [2040, 2041, 2042]
  const yearIds: string[] = []
  for (const start of starts) yearIds.push(await year(start))
  // Some subjects have no book, some only from a later year on
  const all: TestEdition[] = []
  for (const name of names.slice(1)) {
    const subjectId = await subject(name)
    if (chance(0.7)) all.push(await newEdition(subjectId))
    for (const startYearId of yearIds) if (chance(0.35)) all.push(await newEdition(subjectId, { startYearId }))
  }
  // Few days, so that much happens on the same one. 22:30 is already the next day in Hebron
  const someMonths = (count: number) => Math.floor(random() * count) * 30
  const moment = (start: number) => new Date(Date.UTC(start, 8, 1 + someMonths(6), chance(0.5) ? 22 : 9, 30))
  const later = (value: Date) => new Date(value.getTime() + someMonths(4) * 86_400_000)
  const dayOf = (value: Date) => value.toISOString().slice(0, 10)

  const classes: { group: TestClass; start: number; offerings: string[] }[] = []
  for (const [i, start] of starts.entries()) {
    const shared: Record<string, string> = {}
    for (const name of names) for (const semester of ['FIRST', 'SECOND'] as Semester[]) {
      const data = { subjectId: await subject(name), academicYearId: yearIds[i], semester }
      shared[`${name}@${semester}`] = (await db.offering.create({ data })).id
    }
    for (let n = 0; n < 3; n++) {
      const group = await klass(yearIds[i], 1, [])
      for (const [key, offeringId] of Object.entries(shared)) {
        if (chance(0.6)) continue
        const [name, semester] = key.split('@')
        const createdAt = moment(start)
        const removedAt = chance(0.4) ? later(createdAt) : null
        await db.classSubject.create({
          data: { classId: group.id, offeringId, subjectId: await subject(name), semester: semester as Semester, createdAt, removedAt },
        })
      }
      classes.push({ group, start, offerings: Object.values(shared) })
    }
  }

  const count = { allowed: 0, refused: 0, moves: 0, mistakes: 0, results: 0 }
  for (let n = 0; n < 80; n++) {
    const student = await reader('STUDENT')
    const memberships: { id: string; start: number; enrollments: string[] }[] = []
    const chosen = classes.filter(() => chance(0.25))
    for (const [i, { group, start, offerings }] of chosen.entries()) {
      const createdAt = moment(start)
      // Only the last class can be open, and an offering counts only once
      const left = i < chosen.length - 1 || chance(0.4)
      const leftOn = left ? dayOf(later(createdAt)) : undefined
      const taken = offerings.filter(() => chance(0.2))
      const kind = chance(0.6) ? 'MAIN' : 'SUBJECT_ONLY'
      const { id, enrollments } = await member(student.id, group, taken, dayOf(createdAt), { kind, leftOn })
      const newAction = async () => (await db.studentAction.create({ data: { studentId: student.id, createdAt: new Date() } })).id
      const [hasResult, mistake] = [chance(0.3), chance(0.25)]
      await db.classMembership.update({
        where: { id },
        data: {
          createdAt,
          ...(hasResult && { result: 'PASSED', resultAt: moment(start), resultActionId: await newAction() }),
          ...(mistake && { mistakeActionId: await newAction() }),
        },
      })
      if (hasResult) count.results += 1
      if (mistake) count.mistakes += 1
      memberships.push({ id, start, enrollments: Object.values(enrollments) })
    }
    // Some subjects went on with another class of the same year
    for (const from of memberships) {
      const others = memberships.filter((to) => to !== from && to.start === from.start)
      for (const enrollmentId of from.enrollments) {
        if (others.length === 0 || chance(0.4)) continue
        const { id: toMembershipId } = pick(others)
        const { id: actionId } = await db.studentAction.create({ data: { studentId: student.id, createdAt: new Date() } })
        await db.enrollmentMove.create({
          data: { enrollmentId, fromMembershipId: from.id, toMembershipId, movedOn: new Date(`${from.start}-12-01`), actionId },
        })
        await db.enrollment.update({ where: { id: enrollmentId }, data: { membershipId: toMembershipId } })
        count.moves += 1
      }
    }

    const rows = await expectedBooks(student.id)
    const places = (await bookPlaces(student)).map(({ classId, subjectId }) => `${classId} ${subjectId}`)
    expect(places.sort(), `student ${n}`).toEqual(rows.map((row) => `${row.classId} ${row.subjectId}`).sort())
    const expected = [...new Set(rows.flatMap(({ editionId }) => editionId ?? []))].sort()
    const found: string[] = []
    for (const edition of all) if ((await bookAnswer(student, edition)) === 'reads') found.push(edition.id)
    expect(found.sort(), `student ${n}`).toEqual(expected)
    count.allowed += expected.length
    count.refused += all.length - expected.length
  }
  // Each of these really happened often
  for (const [what, times] of Object.entries(count)) expect([what, times > 20]).toEqual([what, true])
}, 120_000)
