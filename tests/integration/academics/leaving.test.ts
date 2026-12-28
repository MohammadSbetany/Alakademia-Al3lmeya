import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { endMembershipAction, markAddedByMistakeAction } from '@/app/actions/class-students'
import { endMembership, type Ending } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { hasAcademicRecords } from '@/lib/academics/records'
import { earlierEnrollments, enrollmentStatus } from '@/lib/academics/rules'
import { db } from '@/lib/db'
import { loadStudents } from '@/lib/db/queries/academic-state'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, enrollmentsOf, entriesOf, failsWithItsAuditEntry, klass, member, membershipsOf, tally,
  unchanged, user, year, type TestClass,
} from './world'

// Specs 5, 7 and 8 fill it in. Until then a test says that there is something
vi.mock('@/lib/academics/records', { spy: true })

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'
const FEBRUARY = '2031-02-10' // Semester 1 ended on January 15
const day = (value: string) => new Date(`${value}T00:00:00Z`)

let admin: string
let thisYear: string
let c: TestClass
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
})
beforeEach(async () => {
  c = await klass(thisYear, 1, ['فقه@1', 'حديث@2'])
})

const inClass = async (startedOn = START) => {
  const s = await user('STUDENT')
  return { s, ...(await member(s, c, c.all, startedOn)) }
}
const leave = (membershipId: string, input: Partial<Ending> = {}, today = FEBRUARY) =>
  endMembership(at(admin, today), { membershipId, kind: 'LEFT', reason: 'سفر', endedOn: today, ...input })
const mark = (membershipId: string, confirmed: string[] = [], today = FEBRUARY) =>
  markAddedByMistake(at(admin, today), { membershipId, confirmed })
const recordResult = async (membershipId: string, studentId: string) => {
  const action = await db.studentAction.create({ data: { studentId, createdAt: day(FEBRUARY) } })
  const data = { result: 'PASSED', resultAt: day(FEBRUARY), resultActionId: action.id } as const
  await db.classMembership.update({ where: { id: membershipId }, data })
}

describe('endMembership', () => {
  it.each([
    ['LEFT', 'class_student_left'],
    ['REMOVED', 'class_student_removed'],
  ] as const)('%s ends the membership and its subjects with one action and one audit entry', async (kind, action) => {
    const { s, id } = await inClass()
    const { data, entries } = await entriesOf(() => leave(id, { kind, reason: '  سفر  ' }, '2030-10-01'))
    expect(data).toEqual({ success: true, data: null })
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${START} ${kind} 2030-10-01`])
    // Semester 2 has not started, and ends too (11.5)
    expect(await enrollmentsOf(s)).toEqual(
      [`${c.name} فقه@1 y1:CLASS ${kind} 2030-10-01`, `${c.name} حديث@2 y1:CLASS ${kind} 2030-10-01`].sort()
    )
    const { endActionId } = await db.classMembership.findUniqueOrThrow({ where: { id } })
    const stored = await db.studentAction.findUniqueOrThrow({ where: { id: endActionId! } })
    expect(stored).toMatchObject({ studentId: s, reason: 'سفر', recordedById: admin })
    const ended = expect.toSatisfy((ids) => `${[...ids].sort()}` === `${[...c.all].sort()}`)
    const details = {
      actionId: endActionId, studentId: s, classId: c.id, membershipId: id, reason: 'سفر', date: '2030-10-01', ended,
    }
    expect(entries).toEqual([{ userId: admin, action, details }])
  })

  // The table "Recording a leaving late" of the design. Admin records on February 10
  it.each([
    ['2030-12-01', 'LEFT 2030-12-01'],
    ['2031-01-14', 'LEFT 2031-01-14'],
    ['2031-01-15', 'counts'],
    ['2031-01-20', 'counts'],
    [FEBRUARY, 'counts'],
  ])('recorded late for %s: semester 1 %s, semester 2 ends', async (endedOn, semester1) => {
    const { s, id } = await inClass()
    expect(codes(await leave(id, { endedOn }))).toBe('saved')
    expect(await enrollmentsOf(s)).toEqual(
      [`${c.name} فقه@1 y1:CLASS ${semester1}`, `${c.name} حديث@2 y1:CLASS LEFT ${endedOn}`].sort()
    )
    // Only a completed subject makes a repeat later
    const later = await klass(thisYear, 1, ['فقه@2'])
    const student = (await loadStudents(db, [s])).get(s)!
    const other = await user('STUDENT')
    await member(other, later, later.all, START)
    const [{ offering }] = (await loadStudents(db, [other])).get(other)!.enrollments
    expect(earlierEnrollments(student, offering, FEBRUARY)).toHaveLength(semester1 === 'counts' ? 1 : 0)
  })

  it('on the last day of a semester, recorded on that day, leaves it completed at once', async () => {
    const { s, id, enrollments } = await inClass()
    expect(codes(await leave(id, {}, '2031-01-15'))).toBe('saved')
    const student = (await loadStudents(db, [s])).get(s)!
    const first = student.enrollments.find((e) => e.id === enrollments[c.o['فقه@1']])!
    expect(enrollmentStatus(student, first, '2031-01-15')).toBe('COMPLETED')
  })

  it('stays as it was decided when the dates of the semesters change afterwards', async () => {
    const other = await klass(await year(2040), 1, ['فقه@1', 'حديث@2'])
    const s = await user('STUDENT')
    const { id } = await member(s, other, other.all, '2040-09-01')
    expect(codes(await leave(id, { endedOn: '2041-01-20' }, '2041-02-10'))).toBe('saved')
    const before = await enrollmentsOf(s)
    await db.academicYear.updateMany({
      where: { startDate: day('2040-09-01') },
      data: { semester1End: day('2041-01-30'), semester2End: day('2041-05-30') },
    })
    expect(await enrollmentsOf(s)).toEqual(before)
    const student = (await loadStudents(db, [s])).get(s)!
    expect(student.enrollments.map((e) => enrollmentStatus(student, e, '2041-01-25')).sort()).toEqual([
      'COMPLETED', 'ENDED',
    ])
  })

  it('ends a subject that started after the chosen day on its own first day', async () => {
    const { s, id, enrollments } = await inClass()
    const added = enrollments[c.o['حديث@2']]
    await db.enrollment.update({ where: { id: added }, data: { startedOn: day('2031-02-01') } })
    expect(codes(await leave(id, { endedOn: '2030-12-01' }))).toBe('saved')
    expect(await enrollmentsOf(s)).toContain(`${c.name} حديث@2 y1:CLASS LEFT 2031-02-01`)
  })

  it('leaves the subjects with other classes alone (11.7), and those that had ended before', async () => {
    const other = await klass(thisYear, 2, ['نحو@2'])
    const { s, id } = await inClass()
    await member(s, other, other.all, START, { kind: 'SUBJECT_ONLY' })
    const removed = await klass(thisYear, 2, ['سيرة@2'])
    const old = await member(s, removed, removed.all, START, { leftOn: '2030-10-01' })
    await db.enrollment.updateMany({ where: { membershipId: old.id }, data: { membershipId: id } })
    expect(codes(await leave(id))).toBe('saved')
    const now = await enrollmentsOf(s)
    expect(now).toContain(`${other.name} نحو@2 y2:CLASS counts`)
    expect(now).toContain(`${c.name} سيرة@2 y2:CLASS LEFT 2030-10-01`)
    expect(await membershipsOf(s)).toContain(`${other.name} SUBJECT_ONLY ${START}`)
  })

  it('works for a subject-only membership, and leaves the main one', async () => {
    const other = await klass(thisYear, 2, ['نحو@2'])
    const { s } = await inClass()
    const { id } = await member(s, other, other.all, START, { kind: 'SUBJECT_ONLY' })
    expect(codes(await leave(id))).toBe('saved')
    expect(await membershipsOf(s)).toEqual([
      `${c.name} MAIN ${START}`, `${other.name} SUBJECT_ONLY ${START} LEFT ${FEBRUARY}`,
    ])
  })

  it('needs a reason and a possible date', async () => {
    const { id } = await inClass('2030-10-05')
    for (const reason of ['', '  \n ']) {
      expect(await unchanged(() => leave(id, { reason }))).toEqual({
        success: false, error: 'academics.reasonRequired', field: 'reason',
      })
    }
    for (const endedOn of ['2031-02-11', '2030-10-04']) {
      expect(await unchanged(() => leave(id, { endedOn }))).toEqual({
        success: false, error: 'academics.endDateInvalid', field: 'endedOn',
      })
    }
    expect(codes(await leave(id, { endedOn: '2030-10-05' }))).toBe('saved')
  })

  it('is refused for a membership that is not open, or does not exist', async () => {
    const [left, passed, wrong] = [await inClass(), await inClass(), await inClass()]
    await leave(left.id)
    await recordResult(passed.id, passed.s)
    await mark(wrong.id)
    for (const id of [left.id, passed.id, wrong.id, NOBODY]) {
      expect(codes(await unchanged(() => leave(id)))).toBe('academics.staleData')
    }
  })

  it('happens once with parallel requests, and not without its audit entry', async () => {
    const { s, id } = await inClass()
    const input = { membershipId: id, kind: 'LEFT', reason: 'x', endedOn: FEBRUARY } as const
    await failsWithItsAuditEntry(at(admin, FEBRUARY), (ctx) => endMembership(ctx, input))
    const answers = await Promise.all([leave(id), leave(id, { kind: 'REMOVED' }), leave(id)])
    expect(tally(answers)).toEqual({ saved: 1, 'academics.staleData': 2 })
    const about = { details: { path: ['studentId'], equals: s } }
    expect(await db.auditLog.count({ where: about })).toBe(1)
  })

  it('hides a phone number in the reason of the audit entry, and keeps it in the record', async () => {
    const { id } = await inClass()
    const { entries } = await entriesOf(() => leave(id, { reason: 'اتصل من 0599123456' }))
    expect(entries).toMatchObject([{ details: { reason: 'اتصل من …' } }])
    const { endActionId } = await db.classMembership.findUniqueOrThrow({ where: { id } })
    const { reason } = await db.studentAction.findUniqueOrThrow({ where: { id: endActionId! } })
    expect(reason).toBe('اتصل من 0599123456')
  })
})

describe('markAddedByMistake', () => {
  it('ends all subjects of the class, completed ones too, with one audit entry', async () => {
    const { s, id } = await inClass()
    const { data, entries } = await entriesOf(() => mark(id))
    expect(codes(data)).toBe('saved')
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${START} MISTAKE`])
    expect(await enrollmentsOf(s)).toEqual(
      [`${c.name} فقه@1 y1:CLASS MISTAKE ${FEBRUARY}`, `${c.name} حديث@2 y1:CLASS MISTAKE ${FEBRUARY}`].sort()
    )
    const { mistakeActionId } = await db.classMembership.findUniqueOrThrow({ where: { id } })
    const details = {
      actionId: mistakeActionId, studentId: s, classId: c.id, membershipId: id, date: FEBRUARY, warnings: [],
    }
    expect(entries).toEqual([{ userId: admin, action: 'class_student_added_by_mistake', details }])
  })

  it('lies on top of a leaving or a result, which stay stored', async () => {
    const [left, passed] = [await inClass(), await inClass()]
    await leave(left.id, { endedOn: '2031-01-20' })
    await recordResult(passed.id, passed.s)
    for (const { id } of [left, passed]) expect(codes(await mark(id))).toBe('saved')
    expect(await membershipsOf(left.s)).toEqual([`${c.name} MAIN ${START} LEFT 2031-01-20 MISTAKE`])
    expect(await enrollmentsOf(left.s)).toEqual(
      [`${c.name} فقه@1 y1:CLASS MISTAKE ${FEBRUARY}`, `${c.name} حديث@2 y1:CLASS LEFT 2031-01-20`].sort()
    )
    expect(await membershipsOf(passed.s)).toEqual([`${c.name} MAIN ${START} PASSED MISTAKE`])
  })

  it('leaves other classes alone', async () => {
    const other = await klass(thisYear, 2, ['نحو@2'])
    const { s, id } = await inClass()
    await member(s, other, other.all, START, { kind: 'SUBJECT_ONLY' })
    await mark(id)
    expect(await enrollmentsOf(s)).toContain(`${other.name} نحو@2 y2:CLASS counts`)
  })

  it('warns when the student has attendance, exams or grades there (W16)', async () => {
    const { s, id } = await inClass()
    vi.mocked(hasAcademicRecords).mockResolvedValue(true)
    const { entries } = await entriesOf(() => confirm('W16', (confirmed) => mark(id, confirmed)))
    expect(vi.mocked(hasAcademicRecords).mock.lastCall!.slice(1)).toEqual([s, id])
    vi.mocked(hasAcademicRecords).mockReset()
    expect(entries).toMatchObject([{ details: { warnings: [{ code: 'W16', params: {} }] } }])
  })

  it('is refused to a teacher in the operation too', async () => {
    const { id } = await inClass()
    const teacher = await user('TEACHER')
    const ctx = { ...at(teacher, FEBRUARY), actor: { id: teacher, role: 'TEACHER' as const } }
    expect(codes(await unchanged(() => markAddedByMistake(ctx, { membershipId: id, confirmed: [] })))).toBe('auth.actionForbidden')
  })

  it('happens once, also with parallel requests, and not without its audit entry', async () => {
    const { id } = await inClass()
    await failsWithItsAuditEntry(at(admin, FEBRUARY), (ctx) =>
      markAddedByMistake(ctx, { membershipId: id, confirmed: [] })
    )
    expect(tally(await Promise.all([mark(id), mark(id)]))).toEqual({ saved: 1, 'academics.staleData': 1 })
    for (const unknown of [id, NOBODY]) {
      expect(codes(await unchanged(() => mark(unknown)))).toBe('academics.staleData')
    }
  })
})

describe('the Server Actions', () => {
  let id: string
  beforeAll(async () => {
    const now = await klass(await year(2026), 1, ['فقه@2'])
    id = (await member(await user('STUDENT'), now, now.all, '2026-09-01')).id
  })
  const today = () => new Date().toISOString().slice(0, 10)
  const ending = () => ({ membershipId: id, kind: 'LEFT', reason: 'سفر', endedOn: today() })
  const mistake = () => ({ membershipId: id, confirmed: [] })

  describe('endMembershipAction', () => {
    itIsAnAdminAction(endMembershipAction, ending, [
      { membershipId: 'x' }, { kind: 'TRANSFERRED' }, { kind: 'MISTAKE' }, { reason: null }, { reason: 'x'.repeat(501) },
      { endedOn: '' }, { confirmed: [] },
    ])

    it('gives an empty reason its own message, and saves a complete form', async () => {
      await logInAs('ADMIN')
      expect(codes(await endMembershipAction({ ...ending(), reason: ' ' }))).toBe('academics.reasonRequired')
      expect(codes(await endMembershipAction(ending()))).toBe('saved')
      expect(refresh).toHaveBeenCalledOnce()
    })
  })

  describe('markAddedByMistakeAction', () => {
    itIsAnAdminAction(markAddedByMistakeAction, mistake, [
      { membershipId: 'x' }, { confirmed: ['x'] }, { confirmed: undefined }, { reason: 'x' },
    ])

    it('saves', async () => {
      await logInAs('ADMIN')
      expect(codes(await markAddedByMistakeAction(mistake()))).toBe('saved')
      expect(refresh).toHaveBeenCalledOnce()
    })
  })
})
