import { beforeAll, describe, expect, it } from 'vitest'
import type { EndKind } from '@/generated/prisma/client'
import {
  addStudents, endEnrollment as endSubject, endMembership, removeClassSubject, transferStudent, undoEnrollment,
} from '@/lib/academics'
import { hebronNow } from '@/lib/academics/calendar'
import { markAddedByMistake, recordYearResult, undoMembership } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { studentLectures } from '@/lib/db/queries/lecture-pages'
import { at, insist, klass, member, saved, user, year, type TestClass } from '../academics/world'
import {
  classesOf, endEnrollment, lecture, list, markAsMistake, moveEnrollment, mark, onDays, plannedList, record,
  reopenEnrollment, save,
} from './world'

let y: string
beforeAll(async () => {
  y = await year(2030)
})

const START = '2030-09-01'
/** A class with one subject, and a student in it */
async function classWithStudent(subject: string, startedOn = START) {
  const c = await klass(y, 1, [`${subject}@1`])
  const student = await user('STUDENT')
  const { id: membershipId, enrollments } = await member(student, c, c.all, startedOn)
  const [offeringId] = c.all
  return { c, student, offeringId, membershipId, enrollmentId: enrollments[offeringId] }
}
const sharing = (subject: string, offeringId: string) => klass(y, 1, [`${subject}@1`], { [`${subject}@1`]: offeringId })
/** '-' is not on the list. A, B, C: with this class */
const letters = async (lectures: { id: string }[], student: string, ...classes: TestClass[]) =>
  (await classesOf(lectures, student)).map((id) => 'ABC'[classes.findIndex((c) => c.id === id)] ?? '-').join('')

describe('the days of an enrollment', () => {
  it('start with its first day and have no end, also after the semester, a year result and the year', async () => {
    const { c, student, offeringId, membershipId } = await classWithStudent('أ', '2030-10-01')
    const lectures = await onDays(offeringId, '2030-09-30', '2030-10-01', '2031-01-20', '2032-05-01')
    expect(await letters(lectures, student, c)).toBe('-AAA')
    const { id: resultActionId } = await db.studentAction.create({ data: { studentId: student, createdAt: new Date() } })
    await db.classMembership.update({
      where: { id: membershipId }, data: { result: 'STAYED', resultAt: new Date('2031-01-20'), resultActionId },
    })
    expect(await letters(lectures, student, c)).toBe('-AAA')
  })

  it.each<[EndKind, string]>([
    ['LEFT', '-AA-'],
    ['REMOVED', '-AA-'],
    ['SUBJECT_REMOVED', '-AA-'],
    ['TRANSFERRED', '-A--'], // The transfer date belongs only to the new class
  ])('end with %s: %s', async (kind, expected) => {
    const { c, student, offeringId, enrollmentId } = await classWithStudent('ب', '2030-10-01')
    const lectures = await onDays(offeringId, '2030-09-30', '2030-10-19', '2030-10-20', '2030-10-21')
    await endEnrollment(enrollmentId, kind, '2030-10-20')
    expect(await letters(lectures, student, c)).toBe(expected)
    await reopenEnrollment(enrollmentId) // 5.9: the lectures in between are back
    expect(await letters(lectures, student, c)).toBe('-AAA')
    expect((await list(lectures[3].id))[0]).toMatchObject({ status: null, listed: true })
  })

  it('give no day to an enrollment that was transferred on its first day', async () => {
    const { c, student, offeringId, enrollmentId } = await classWithStudent('ب', '2030-10-20')
    const lectures = await onDays(offeringId, '2030-10-19', '2030-10-20', '2030-10-21')
    await endEnrollment(enrollmentId, 'TRANSFERRED', '2030-10-20')
    expect(await letters(lectures, student, c)).toBe('---')
  })

  it('of a transfer to another offering of the subject go on there from the transfer date', async () => {
    const { c, student, offeringId, enrollmentId } = await classWithStudent('ت')
    const next = await klass(y, 1, ['ت@1'])
    const days = ['2030-10-09', '2030-10-10', '2030-10-11']
    const [before, after] = [await onDays(offeringId, ...days), await onDays(next.all[0], ...days)]
    await endEnrollment(enrollmentId, 'TRANSFERRED', '2030-10-10')
    await member(student, next, next.all, '2030-10-10', { kind: 'SUBJECT_ONLY' })
    expect(await letters(before, student, c, next)).toBe('A--')
    expect(await letters(after, student, c, next)).toBe('-BB')
  })

  it('that ended and started again on one day give the student once, with the class of the newer enrollment', async () => {
    const { c, student, offeringId, enrollmentId } = await classWithStudent('ث')
    const other = await sharing('ث', offeringId)
    await endEnrollment(enrollmentId, 'LEFT', '2030-10-10')
    const again = await member(student, other, other.all, '2030-10-10', { kind: 'SUBJECT_ONLY' })
    const lectures = await onDays(offeringId, '2030-10-09', '2030-10-10', '2030-10-11')
    expect(await letters(lectures, student, c, other)).toBe('ABB')
    const rows = await list(lectures[1].id)
    expect(rows).toHaveLength(1)
    expect(rows[0].enrollmentId).toBe(again.enrollments[offeringId])
  })
})

describe('an enrollment that moved with the same offering', () => {
  /** A student in class A. B and C share the offering */
  async function threeClasses(subject: string) {
    const a = await classWithStudent(subject)
    const [b, c] = [await sharing(subject, a.offeringId), await sharing(subject, a.offeringId)]
    const into = async ({ id: classId }: TestClass) => {
      const { id: startActionId } = await db.studentAction.create({ data: { studentId: a.student, createdAt: new Date() } })
      const startedOn = new Date('2030-09-01')
      return (await db.classMembership.create({
        data: { studentId: a.student, classId, kind: 'SUBJECT_ONLY', startedOn, openedAt: startedOn, startActionId },
      })).id
    }
    return { ...a, a: a.c, b, c, inB: await into(b), inC: await into(c) }
  }

  it('gives each lecture the class of its day', async () => {
    const { a, b, student, offeringId, enrollmentId, inB } = await threeClasses('ج')
    const lectures = await onDays(offeringId, '2030-09-01', '2030-10-09', '2030-10-10', '2030-10-11')
    await moveEnrollment(enrollmentId, inB, '2030-10-10')
    expect(await letters(lectures, student, a, b)).toBe('AABB')
    await endEnrollment(enrollmentId, 'LEFT', '2030-10-10')
    expect(await letters(lectures, student, a, b)).toBe('AAB-')
  })

  it('counts the move that was saved last, also with an earlier date', async () => {
    const { a, b, c, student, offeringId, enrollmentId, membershipId, inB, inC } = await threeClasses('ح')
    const lectures = await onDays(offeringId, '2030-11-04', '2030-11-05', '2030-11-10', '2030-11-12')
    await moveEnrollment(enrollmentId, inB, '2030-11-10')
    await moveEnrollment(enrollmentId, membershipId, '2030-11-12') // Undone
    expect(await letters(lectures, student, a, b, c)).toBe('AABA')
    await moveEnrollment(enrollmentId, inC, '2030-11-05') // Saved late
    expect(await letters(lectures, student, a, b, c)).toBe('ACCC')
  })

  it('has no gap for a class between two others that was a mistake', async () => {
    const { a, b, student, offeringId, enrollmentId, membershipId, inB } = await threeClasses('خ')
    const lectures = await onDays(offeringId, '2030-10-09', '2030-10-10', '2030-10-12', '2030-10-15')
    await moveEnrollment(enrollmentId, inB, '2030-10-10')
    await moveEnrollment(enrollmentId, membershipId, '2030-10-12')
    expect(await letters(lectures, student, a, b)).toBe('ABAA')
    await markAsMistake(inB)
    expect(await letters(lectures, student, a, b)).toBe('AAAA')
  })

  it('keeps the time before when the last class was a mistake', async () => {
    const { a, b, student, offeringId, enrollmentId, inB } = await threeClasses('د')
    const lectures = await onDays(offeringId, '2030-10-09', '2030-10-10', '2030-10-15')
    await moveEnrollment(enrollmentId, inB, '2030-10-10')
    await endEnrollment(enrollmentId, 'MISTAKE', '2030-10-12')
    await markAsMistake(inB)
    expect(await letters(lectures, student, a, b)).toBe('A--')
  })
})

describe('recorded attendance', () => {
  it('keeps the student on the list, whatever changes later. "Not recorded" does not', async () => {
    const { c, student, offeringId, membershipId, enrollmentId } = await classWithStudent('ذ')
    const lectures = await onDays(offeringId, '2030-10-05', '2030-10-11', '2030-10-12')
    const through = { membershipId, enrollmentId }
    await record(lectures[0], student, through, 'PRESENT')
    await record(lectures[1], student, through, 'ABSENT')
    await record(lectures[2], student, through, null)
    await endEnrollment(enrollmentId, 'LEFT', '2030-10-10')
    expect(await letters(lectures, student, c)).toBe('AA-')
    expect(await list(lectures[0].id)).toMatchObject([{ status: 'PRESENT', listed: true }])
    expect(await list(lectures[1].id)).toMatchObject([{ status: 'ABSENT', listed: false }])

    // The lecture moves to a day before the enrollment, and the account is deactivated
    await db.lecture.update({ where: { id: lectures[0].id }, data: { day: new Date('2030-08-20') } })
    await db.user.update({ where: { id: student }, data: { deactivatedAt: new Date('2030-08-01T10:00:00Z') } })
    expect(await list(lectures[0].id)).toMatchObject([{ status: 'PRESENT', listed: false }])
    // A cancelled lecture keeps its list for admin (4.7)
    await db.lecture.update({ where: { id: lectures[1].id }, data: { status: 'CANCELLED' } })
    expect(await list(lectures[1].id)).toHaveLength(1)
  })

  it('stays with the old class after a transfer, and is not on the list of the new one', async () => {
    const { c, student, offeringId, membershipId, enrollmentId } = await classWithStudent('ر')
    const next = await klass(y, 1, ['ر@1'])
    const [late] = await onDays(offeringId, '2030-10-15')
    const [there] = await onDays(next.all[0], '2030-10-15')
    await record(late, student, { membershipId, enrollmentId }, 'PRESENT')
    await endEnrollment(enrollmentId, 'TRANSFERRED', '2030-10-10') // Saved after that lecture
    await member(student, next, next.all, '2030-10-10', { kind: 'SUBJECT_ONLY' })
    expect(await letters([late, there], student, c, next)).toBe('AB')
    expect(await list(there.id)).toMatchObject([{ status: null, listed: true }])
  })

  it('through a membership that was a mistake is on no list, until another enrollment has the student', async () => {
    const { student, offeringId, membershipId, enrollmentId } = await classWithStudent('ز')
    const [recorded, open] = await onDays(offeringId, '2030-10-01', '2030-10-05')
    await record(recorded, student, { membershipId, enrollmentId }, 'ABSENT')
    await endEnrollment(enrollmentId, 'MISTAKE', '2030-10-06')
    await markAsMistake(membershipId)
    expect([await list(recorded.id), await list(open.id)]).toEqual([[], []])

    const other = await sharing('ز', offeringId)
    await member(student, other, other.all, START, { kind: 'SUBJECT_ONLY' })
    expect(await list(recorded.id)).toMatchObject([{ studentId: student, classId: other.id, status: 'ABSENT', listed: true }])
  })
})

it('a deactivated account is on the lists up to that day in Hebron, and a reactivated one on all', async () => {
  const { c, student, offeringId } = await classWithStudent('س')
  const lectures = await onDays(offeringId, '2030-10-04', '2030-10-05', '2030-10-06')
  const deactivate = async (deactivatedAt: string | null) => {
    await db.user.update({ where: { id: student }, data: { deactivatedAt } })
    return letters(lectures, student, c)
  }
  expect(await deactivate('2030-10-05T20:59:59.999Z')).toBe('AA-') // One millisecond before midnight
  expect(await deactivate('2030-10-05T21:00:00.000Z')).toBe('AAA')
  expect(await deactivate(null)).toBe('AAA')
})

it('has a student who takes only this subject, with the class of that membership', async () => {
  const c = await klass(y, 2, ['ش@1', 'ص@1'])
  const student = await user('STUDENT')
  await member(student, c, [c.o['ش@1']], '2030-10-05', { kind: 'SUBJECT_ONLY', source: 'ADMIN', studyYear: 1 })
  const [taken] = await onDays(c.o['ش@1'], '2030-10-05')
  const [other] = await onDays(c.o['ص@1'], '2030-10-05')
  expect(await letters([taken, other], student, c)).toBe('A-')
})

it('works for a lecture that is not saved yet', async () => {
  const { student, offeringId, c } = await classWithStudent('ض', '2030-10-05')
  expect(await plannedList(offeringId, '2030-10-04')).toEqual([])
  expect(await plannedList(offeringId, '2030-10-05')).toMatchObject([{ studentId: student, classId: c.id, status: null }])
})

it('gives only one student when it is asked for one, with the same rows', async () => {
  const { c, student, offeringId, membershipId, enrollmentId } = await classWithStudent('ط')
  const others = [await user('STUDENT'), await user('STUDENT')]
  for (const id of others) await member(id, c, c.all, START)
  const one = await lecture(offeringId, '2030-10-05 10:00-11:00')
  await record(one, student, { membershipId, enrollmentId }, 'PRESENT')
  const all = await list(one.id)
  expect(all).toHaveLength(3)
  for (const id of [student, ...others]) {
    expect(await list(one.id, id)).toEqual(all.filter((row) => row.studentId === id))
  }
  expect(await list(one.id, await user('STUDENT'))).toEqual([])
})

describe('with the real operations', () => {
  const DAYS = ['2030-10-09', '2030-10-10', '2030-10-11', '2030-10-20']
  const TRANSFER = '2030-10-10'
  let admin: string
  beforeAll(async () => {
    admin = await user('ADMIN')
  })
  const now = (day = '2030-10-25') => at(admin, day)

  /** Class A with the student since September 1, and one lecture on each of DAYS */
  async function added(subject: string) {
    const c = await klass(y, 1, [`${subject}@1`])
    const student = await user('STUDENT')
    const input = { classId: c.id, studentIds: [student], offeringIds: c.all, startedOn: START }
    await saved(insist((confirmed) => addStudents(now(), { ...input, confirmed })))
    const { id: membershipId } = await db.classMembership.findFirstOrThrow({ where: { studentId: student } })
    const { id: enrollmentId } = await db.enrollment.findFirstOrThrow({ where: { studentId: student } })
    return { c, student, membershipId, enrollmentId, lectures: await onDays(c.all[0], ...DAYS) }
  }
  const transfer = async (membershipId: string, to: TestClass, date = TRANSFER, today?: string) =>
    (await saved(insist((confirmed) =>
      transferStudent(now(today), { membershipId, classId: to.id, offeringIds: to.all, date, confirmed })
    ))).membershipId
  const undo = (membershipId: string, today?: string) =>
    saved(insist((confirmed) => undoMembership(now(today), { membershipId, confirmed })))
  const mistake = (membershipId: string, today?: string) =>
    saved(insist((confirmed) => markAddedByMistake(now(today), { membershipId, confirmed })))

  it.each(['LEFT', 'REMOVED'] as const)('%s in a class and in one subject, and undone', async (kind) => {
    const { c, student, membershipId, enrollmentId, lectures } = await added('ظ')
    const ending = { kind, reason: 'x', endedOn: TRANSFER }
    await saved(endMembership(now(), { membershipId, ...ending }))
    expect(await letters(lectures, student, c)).toBe('AA--')
    await undo(membershipId)
    expect(await letters(lectures, student, c)).toBe('AAAA')
    await saved(insist((confirmed) => endSubject(now(), { enrollmentId, ...ending, confirmed })))
    expect(await letters(lectures, student, c)).toBe('AA--')
    await saved(insist((confirmed) => undoEnrollment(now(), { enrollmentId, confirmed })))
    expect(await letters(lectures, student, c)).toBe('AAAA')
  })

  it.each([
    ['LEFT', 'AA--'],
    ['REMOVED', 'AA--'],
    ['TRANSFERRED', 'A---'],
  ] as const)('%s after the semester: the completed subject stays, without lectures of later (5.3, 10.6)', async (kind, expected) => {
    const { c, student, membershipId, enrollmentId } = await added('ك')
    const [offeringId] = c.all
    // Semester 1 ends on January 15. These lectures are later, which admin may do after W19
    const lectures = await onDays(offeringId, '2031-01-20', '2031-01-25', '2031-01-26', '2031-01-30')
    const ctx = at(admin, '2031-01-25')
    const morning = hebronNow(new Date('2031-01-25T07:00:00Z'))
    const seen = async () => (await studentLectures(db, student, { part: 'NEXT', page: 1 }, morning)).items.map(({ day }) => day)
    expect(await letters(lectures, student, c)).toBe('AAAA')
    expect(await seen()).toEqual(['2031-01-25', '2031-01-26', '2031-01-30'])

    if (kind === 'TRANSFERRED') {
      const next = await klass(y, 1, ['ل@2'])
      await saved(insist((confirmed) =>
        transferStudent(ctx, { membershipId, classId: next.id, offeringIds: next.all, date: '2031-01-25', confirmed })))
    } else {
      await saved(endMembership(ctx, { membershipId, kind, reason: 'x', endedOn: '2031-01-25' }))
    }
    expect((await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentId } })).endedOn).toBeNull() // Completed
    expect(await letters(lectures, student, c)).toBe(expected)
    expect(await seen()).toEqual(kind === 'TRANSFERRED' ? [] : ['2031-01-25'])

    await saved(insist((confirmed) => undoMembership(ctx, { membershipId, confirmed })))
    expect(await letters(lectures, student, c)).toBe('AAAA')
  })

  it('a subject that is removed from the class, and a year result', async () => {
    const { c, student, membershipId, lectures } = await added('ع')
    await saved(insist((confirmed) =>
      recordYearResult(now('2030-10-09'), { memberships: [{ id: membershipId }], result: 'PASSED', confirmed })
    ))
    expect(await letters(lectures, student, c)).toBe('AAAA') // 5.3
    const other = await added('ع')
    const { id: classSubjectId } = await db.classSubject.findFirstOrThrow({ where: { classId: other.c.id } })
    await saved(insist((confirmed) => removeClassSubject(now(TRANSFER), { classSubjectId, confirmed })))
    expect(await letters(other.lectures, other.student, other.c)).toBe('AA--')
  })

  it('a transfer to another offering of the subject, with attendance that was recorded before it was saved', async () => {
    const { c, student, membershipId, lectures } = await added('غ')
    const next = await klass(y, 1, ['غ@1'])
    const there = await onDays(next.all[0], ...DAYS)
    await saved(save(lectures[2], { id: admin, role: 'ADMIN' }, [mark(student, 'PRESENT')]))
    await transfer(membershipId, next)
    expect(await letters(lectures, student, c, next)).toBe('A-A-') // 5.11: it stays with the old class
    expect(await letters(there, student, c, next)).toBe('-BBB')
    expect(await list(there[2].id)).toMatchObject([{ status: null, listed: true }])
    // Admin can still change it there, without W26
    await saved(save(lectures[2], { id: admin, role: 'ADMIN' }, [mark(student, 'ABSENT', 'PRESENT')]))
    expect(await list(lectures[2].id)).toMatchObject([{ studentId: student, classId: c.id, status: 'ABSENT' }])
  })

  it('a transfer with the same offering, undone, and then its class was a mistake', async () => {
    const { c, student, membershipId, lectures } = await added('ف')
    const next = await sharing('ف', c.all[0])
    const nextId = await transfer(membershipId, next, TRANSFER, '2030-10-12')
    expect(await letters(lectures, student, c, next)).toBe('ABBB')
    await undo(membershipId, '2030-10-15')
    expect(await letters(lectures, student, c, next)).toBe('ABBA')
    await mistake(nextId, '2030-10-16')
    expect(await letters(lectures, student, c, next)).toBe('AAAA') // No gap
  })

  it('a class that is a mistake while the student is in it, and undone', async () => {
    const { c, student, membershipId, lectures } = await added('ق')
    const next = await sharing('ق', c.all[0])
    const nextId = await transfer(membershipId, next)
    await saved(save(lectures[2], { id: admin, role: 'ADMIN' }, [mark(student, 'ABSENT')]))
    await mistake(nextId)
    expect(await letters(lectures, student, c, next)).toBe('A---') // 5.7: also not the recorded one
    await undo(nextId)
    expect(await letters(lectures, student, c, next)).toBe('ABBB')
    expect(await list(lectures[2].id)).toMatchObject([{ status: 'ABSENT', listed: true }])
  })
})
