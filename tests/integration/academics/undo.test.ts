import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { undoMembershipAction } from '@/app/actions/class-students'
import {
  addStudents, endMembership, removeClassSubject,
} from '@/lib/academics'
import { markAddedByMistake, undoMembership } from '@/lib/academics/placing'
import { latestMain } from '@/lib/academics/rules'
import { db } from '@/lib/db'
import { loadStudents } from '@/lib/db/queries/academic-state'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, countingOf, enrollmentsOf, entriesOf, failsWithItsAuditEntry, insist, klass, member,
  membershipsOf, saved, tally, unchanged, user, year, type TestClass,
} from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'
const NOVEMBER = '2030-11-10'
const FEBRUARY = '2031-02-10' // Semester 1 ended on January 15
const NEXT_DAY = '2031-02-11'
const DAY_BEFORE = '2031-02-10' // The last day in a class that closes on NEXT_DAY

let admin: string
let thisYear: string
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
})

const undo = (membershipId: string, today: string, confirmed: string[] = []) =>
  undoMembership(at(admin, today), { membershipId, confirmed })
const leave = (membershipId: string, today: string, endedOn = today) =>
  endMembership(at(admin, today), { membershipId, kind: 'LEFT', reason: 'x', endedOn })
const mark = (membershipId: string, today: string) =>
  markAddedByMistake(at(admin, today), { membershipId, confirmed: [] })
/** The last membership of the student in this class */
const inClass = (studentId: string, { id: classId }: TestClass) =>
  db.classMembership.findFirstOrThrow({ where: { studentId, classId }, orderBy: { createdAt: 'desc' } })

/** Through "add students", so the old class closes with W10 */
async function transfer(s: string, to: TestClass, offeringIds: string[], today: string, startedOn = today) {
  const run = (confirmed: string[]) =>
    addStudents(at(admin, today), { classId: to.id, studentIds: [s], offeringIds, startedOn, confirmed })
  await saved(insist(run))
}

/** Example B of the design. Class a is of year 1 and class b of year 2, and they share فقه */
async function exampleB() {
  const a = await klass(thisYear, 1, ['فقه@1', 'تفسير@1', 'حديث@1', 'عقيدة@2'])
  const b = await klass(thisYear, 2, ['فقه@1', 'تفسير@1', 'نحو@1', 'سيرة@2'], { 'فقه@1': a.o['فقه@1'] })
  const s = await user('STUDENT')
  const { id } = await member(s, a, a.all, START)
  return { a, b, s, id }
}

describe('an undo gives back the same subjects', () => {
  // Recorded on the same day, late within semester 1, and late for a day after semester 1
  it.each([
    [NOVEMBER, NOVEMBER],
    [FEBRUARY, '2030-12-01'],
    [FEBRUARY, '2031-01-15'],
    [FEBRUARY, FEBRUARY],
  ])('of a leaving recorded on %s for %s', async (today, endedOn) => {
    const { a, s, id } = await exampleB()
    const before = await countingOf(s)
    await saved(leave(id, today, endedOn))
    const { endActionId } = await db.classMembership.findUniqueOrThrow({ where: { id } })
    const ended = await db.enrollment.findMany({ where: { endActionId }, select: { offeringId: true } })
    const { data, entries } = await entriesOf(() => undo(id, NEXT_DAY))
    expect(data).toEqual({ success: true, data: { gone: [] } })
    expect(await countingOf(s)).toEqual(before)
    expect(await membershipsOf(s)).toEqual([`${a.name} MAIN ${START}`])

    const { openedAt } = await db.classMembership.findUniqueOrThrow({ where: { id } })
    const action = await db.studentAction.findFirstOrThrow({ where: { studentId: s }, orderBy: { createdAt: 'desc' } })
    expect(openedAt).toEqual(action.createdAt) // The latest class again
    const restored = expect.toSatisfy((ids) => `${[...ids].sort()}` === `${ended.map((e) => e.offeringId).sort()}`)
    const details = {
      actionId: action.id, undoneActionId: endActionId, studentId: s, classId: a.id, membershipId: id, date: NEXT_DAY,
      old: { endedOn, endKind: 'LEFT', mistake: false }, restored, movedBack: [], notRestored: [], warnings: [],
    }
    expect(entries).toEqual([{ userId: admin, action: 'class_student_restored', details }])
  })

  it('of a mark, also for completed subjects', async () => {
    const { a, s, id } = await exampleB()
    const before = await countingOf(s)
    await saved(mark(id, FEBRUARY))
    expect(await countingOf(s)).toEqual([])
    const { entries } = await entriesOf(() => undo(id, FEBRUARY))
    expect(entries).toMatchObject([{ details: { old: { endedOn: null, endKind: null, mistake: true } } }])
    expect(await countingOf(s)).toEqual(before)
    expect(await membershipsOf(s)).toEqual([`${a.name} MAIN ${START}`])
  })

  it.each([
    [NOVEMBER, NOVEMBER],
    [FEBRUARY, '2030-12-01'],
    [FEBRUARY, '2031-01-20'],
  ])('of a transfer recorded on %s for %s, with the year of the moved subject (example B)', async (today, date) => {
    const { a, b, s, id } = await exampleB()
    const before = await countingOf(s)
    await transfer(s, b, [b.o['نحو@1'], b.o['سيرة@2']], today, date)
    const open = await inClass(s, b)
    const { entries } = await entriesOf(() => confirm('W10 W55', (confirmed) => undo(id, NEXT_DAY, confirmed)))
    expect(await countingOf(s)).toEqual(before)
    expect(await membershipsOf(s)).toEqual([
      `${a.name} MAIN ${START}`, `${b.name} MAIN ${date} TRANSFERRED ${NEXT_DAY}`,
    ])
    const student = (await loadStudents(db, [s])).get(s)!
    expect(latestMain(student)!.id).toBe(id)
    const { endActionId: actionId } = await db.classMembership.findUniqueOrThrow({ where: { id: open.id } })
    const moves = await db.enrollmentMove.findMany({ where: { actionId: actionId! }, include: { action: true } })
    for (const move of moves) expect(move.createdAt).toEqual(move.action.createdAt)
    expect(entries).toHaveLength(2)
    const restored = {
      actionId, undoneActionId: open.startActionId, movedBack: moves.map(() => a.o['فقه@1']),
      warnings: [
        { code: 'W10', params: { class: b.name } },
        { code: 'W55', params: { class: b.name, from: date, to: DAY_BEFORE } },
      ],
    }
    expect(entries).toContainEqual(
      expect.objectContaining({ action: 'class_student_restored', details: expect.objectContaining(restored) })
    )
    const transferred = {
      actionId, studentId: s, classId: a.id, membershipId: id, date: NEXT_DAY, enrolled: [], fromClassId: b.id,
      moved: [], ended: expect.any(Array),
    }
    expect(entries).toContainEqual({ userId: admin, action: 'class_student_transferred', details: transferred })
  })

  it('of a transfer whose class was marked "added by mistake" first (example C)', async () => {
    const { a, b, s, id } = await exampleB()
    const before = await countingOf(s)
    await transfer(s, b, [], NOVEMBER)
    await saved(mark((await inClass(s, b)).id, NOVEMBER))
    expect(await countingOf(s)).toEqual([])
    expect(codes(await undo(id, NOVEMBER))).toBe('saved')
    expect(await countingOf(s)).toEqual(before)
    expect(await membershipsOf(s)).toEqual([`${a.name} MAIN ${START}`, `${b.name} MAIN ${NOVEMBER} MISTAKE`])
  })
})

it('a mark on a class that was left gives back "left", and a second undo opens it', async () => {
  const { a, s, id } = await exampleB()
  const start = await countingOf(s)
  await saved(leave(id, FEBRUARY))
  const { openedAt } = await db.classMembership.findUniqueOrThrow({ where: { id } })
  const left = await enrollmentsOf(s)
  await saved(mark(id, FEBRUARY))
  await saved(undo(id, NEXT_DAY))
  expect(await membershipsOf(s)).toEqual([`${a.name} MAIN ${START} LEFT ${FEBRUARY}`])
  expect(await enrollmentsOf(s)).toEqual(left)
  // It is not open, so the moment of its opening stays
  expect((await db.classMembership.findUniqueOrThrow({ where: { id } })).openedAt).toEqual(openedAt)
  await saved(undo(id, NEXT_DAY))
  expect(await countingOf(s)).toEqual(start)
})

describe('a subject that was removed from the class (12.5)', () => {
  const setup = async (kind: 'MAIN' | 'SUBJECT_ONLY' = 'MAIN') => {
    const c = await klass(thisYear, 1, ['فقه@2', 'حديث@2'])
    const s = await user('STUDENT')
    const { id } = await member(s, c, kind === 'MAIN' ? c.all : [c.o['فقه@2']], START, { kind })
    const remove = async (today: string) => {
      const link = await db.classSubject.findFirstOrThrow({ where: { classId: c.id, offeringId: c.o['فقه@2'] } })
      const run = (confirmed: string[]) =>
        removeClassSubject(at(admin, today), { classSubjectId: link.id, confirmed })
      await saved(insist(run))
    }
    return { c, s, id, remove }
  }

  it('after the leaving was recorded: it stays ended, and the answer names it', async () => {
    const { c, s, id, remove } = await setup()
    await saved(leave(id, NOVEMBER))
    await remove('2030-11-20')
    const { data, entries } = await entriesOf(() => undo(id, '2030-11-21'))
    expect(data).toEqual({ success: true, data: { gone: ['فقه'] } })
    expect(entries).toMatchObject([{ details: { restored: [c.o['حديث@2']], notRestored: [c.o['فقه@2']] } }])
    expect(await countingOf(s)).toEqual([`${c.name} حديث@2 y1:CLASS counts`])
  })

  it('before the leaving: its end was another action, so it is no part of the undo', async () => {
    const { c, s, id, remove } = await setup()
    await remove('2030-11-05')
    await saved(leave(id, NOVEMBER))
    expect(await saved(undo(id, NOVEMBER))).toEqual({ gone: [] })
    expect(await countingOf(s)).toEqual([`${c.name} حديث@2 y1:CLASS counts`])
  })

  it('does not open an empty subject-only membership, and says why', async () => {
    const { c, s, id, remove } = await setup('SUBJECT_ONLY')
    await remove(NOVEMBER)
    expect(await membershipsOf(s)).toEqual([`${c.name} SUBJECT_ONLY ${START} SUBJECT_REMOVED ${NOVEMBER}`])
    expect(await unchanged(() => undo(id, NOVEMBER))).toEqual({
      success: false, error: 'academics.note.subjectGone', params: { subject: 'فقه' },
    })
  })
})

describe('refuses, and saves nothing', () => {
  it('for a teacher, also without the action of the page', async () => {
    const { id } = await exampleB()
    const teacher = await user('TEACHER')
    const ctx = { ...at(teacher, NOVEMBER), actor: { id: teacher, role: 'TEACHER' as const } }
    expect(codes(await unchanged(() => undoMembership(ctx, { membershipId: id, confirmed: [] })))).toBe('auth.actionForbidden')
  })

  it('without an action to undo, or for an unknown ID', async () => {
    const { id } = await exampleB()
    for (const membershipId of [id, NOBODY]) {
      expect(codes(await unchanged(() => undo(membershipId, NOVEMBER)))).toBe('academics.staleData')
    }
  })

  it('when the student was added to the class again (7.8)', async () => {
    const { a, s, id } = await exampleB()
    await saved(leave(id, NOVEMBER))
    await transfer(s, a, a.all, NOVEMBER)
    expect(codes(await unchanged(() => undo(id, NOVEMBER)))).toBe('academics.alreadyInClass')
  })

  it('when the student takes the same offering with another class now (8.5)', async () => {
    const { a, b, s, id } = await exampleB()
    await saved(leave(id, NOVEMBER))
    await member(s, b, [a.o['فقه@1']], NOVEMBER, { kind: 'SUBJECT_ONLY' })
    expect(codes(await unchanged(() => undo(id, NOVEMBER)))).toBe('academics.alreadyInOffering')
  })

  it('without its audit entry', async () => {
    const { id } = await exampleB()
    await saved(leave(id, NOVEMBER))
    await failsWithItsAuditEntry(at(admin, NOVEMBER), (ctx) =>
      undoMembership(ctx, { membershipId: id, confirmed: [] })
    )
  })
})

describe('warnings', () => {
  it('W1, W8 and W9 when the student has other subjects by now', async () => {
    const { b, s, id } = await exampleB()
    await saved(leave(id, NOVEMBER))
    await member(s, b, [b.o['تفسير@1']], NOVEMBER, { kind: 'SUBJECT_ONLY' })
    await db.user.update({ where: { id: s }, data: { deactivatedAt: new Date() } })
    const { entries } = await entriesOf(() => confirm('W1 W8 W9', (confirmed) => undo(id, NOVEMBER, confirmed)))
    const subjects = ['تفسير', 'تفسير', 'حديث', 'فقه']
    const warnings = [
      { code: 'W1', params: { count: 4, semester: 'FIRST', subjects } },
      { code: 'W8', params: { subject: 'تفسير' } },
      { code: 'W9', params: {} },
    ]
    expect(entries).toMatchObject([{ action: 'class_student_restored', details: { warnings } }])
    expect(await countingOf(s)).toHaveLength(5)
  })

  it('W10 and W11: the class of year 3 closes the one that was opened since', async () => {
    const [c, other] = [await klass(thisYear, 3, ['فقه@2']), await klass(thisYear, 2, ['نحو@2'])]
    const s = await user('STUDENT')
    const { id } = await member(s, c, c.all, START)
    await saved(leave(id, NOVEMBER))
    await transfer(s, other, other.all, NOVEMBER)
    await confirm('W10 W11', (confirmed) => undo(id, NOVEMBER, confirmed))
    expect(await countingOf(s)).toEqual([`${c.name} فقه@2 y3:CLASS counts`])
    expect(await membershipsOf(s)).toEqual([
      `${c.name} MAIN ${START}`, `${other.name} MAIN ${NOVEMBER} TRANSFERRED ${NOVEMBER}`,
    ])
  })

  it('a late leaving makes no repeat and no W1 in a class from a past day, and the undo shows the real number', async () => {
    const names = ['فقه@1', 'تفسير@1', 'حديث@1']
    const [a, b] = [await klass(thisYear, 1, names), await klass(thisYear, 1, names)]
    const s = await user('STUDENT')
    const { id } = await member(s, a, a.all, START)
    await saved(leave(id, FEBRUARY, '2030-12-01'))
    await confirm('W4 W4 W4', (confirmed) => addStudents(at(admin, FEBRUARY), {
      classId: b.id, studentIds: [s], offeringIds: b.all, startedOn: '2030-12-05', confirmed,
    }))
    expect((await countingOf(s)).every((text) => text.startsWith(`${b.name} `) && text.includes('y1:CLASS'))).toBe(true)

    const run = (confirmed: string[]) => undo(id, NEXT_DAY, confirmed)
    const { entries } = await entriesOf(() => confirm('W1 W10 W55 W8 W8 W8', run))
    const [restored] = entries.filter((e) => (e as { action: string }).action === 'class_student_restored')
    expect(restored).toMatchObject({
      details: { warnings: expect.arrayContaining([expect.objectContaining({ code: 'W1', params: expect.objectContaining({ count: 6 }) })]) },
    })
  })
})

describe('two requests at once', () => {
  it('for the same undo save it once', async () => {
    const { s, id } = await exampleB()
    await saved(leave(id, NOVEMBER))
    expect(tally(await Promise.all([1, 2, 3].map(() => undo(id, NOVEMBER))))).toEqual({
      saved: 1, 'academics.staleData': 2,
    })
    const entries = { action: 'class_student_restored', details: { path: ['studentId'], equals: s } }
    expect(await db.auditLog.count({ where: entries })).toBe(1)
  })

  // A mark can lie on a leaving. Without the ID of the action, the second click would undo the leaving too (20.9)
  it('for the undo of a mark never undo the leaving below it, also from an old page', async () => {
    const { s, id } = await exampleB()
    await saved(leave(id, NOVEMBER))
    await saved(mark(id, NOVEMBER))
    const { mistakeActionId } = await db.classMembership.findUniqueOrThrow({ where: { id } })
    const again = () =>
      undoMembership(at(admin, NOVEMBER), { membershipId: id, undoes: mistakeActionId!, confirmed: [] })
    expect(tally(await Promise.all([again(), again(), again()]))).toEqual({ saved: 1, 'academics.staleData': 2 })
    expect(codes(await unchanged(again))).toBe('academics.staleData')
    expect(await countingOf(s)).toEqual([])
  })

  it('for an undo and a new class never open two main memberships', async () => {
    for (let round = 0; round < 10; round++) {
      const { b, s, id } = await exampleB()
      await saved(leave(id, NOVEMBER))
      const input = { classId: b.id, studentIds: [s], offeringIds: b.all, startedOn: NOVEMBER, confirmed: [] }
      const answers = await Promise.all([undo(id, NOVEMBER), addStudents(at(admin, NOVEMBER), input)])
      expect(tally(answers)).toEqual({ saved: 1, W10: 1 })
      const open = { studentId: s, kind: 'MAIN', endedOn: null } as const
      expect(await db.classMembership.count({ where: open })).toBe(1)
    }
  })
})

describe('undoMembershipAction', () => {
  let id: string
  let undoes: string
  beforeAll(async () => {
    const c = await klass(await year(2026), 1, ['فقه@2'])
    id = (await member(await user('STUDENT'), c, c.all, '2026-09-01', { leftOn: '2026-10-01' })).id
    undoes = (await db.classMembership.findUniqueOrThrow({ where: { id } })).endActionId!
  })
  const valid = () => ({ membershipId: id, undoes, confirmed: [] })
  itIsAnAdminAction(undoMembershipAction, valid, [{ membershipId: 'x' }, { confirmed: 'x' }, { date: '2026-10-01' }, { undoes: undefined }])

  it('saves', async () => {
    await logInAs('ADMIN')
    expect(await undoMembershipAction(valid())).toEqual({ success: true, data: { gone: [] } })
    expect(refresh).toHaveBeenCalledOnce()
  })
})
