import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { assignTeacherAction, endAssignmentAction } from '@/app/actions/offerings'
import { assignTeacher, endAssignment, hebronDay, taughtSubjects, updateClass } from '@/lib/academics'
import { fromColumn } from '@/lib/academics/calendar'
import { deactivateAccount, reactivateAccount } from '@/lib/accounts'
import { db } from '@/lib/db'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import { at, codes, confirm, entriesOf, failsWithItsAuditEntry, klass, subject, unchanged, user, year } from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const TODAY = '2030-10-01'

let admin: string
let thisYear: string
let nextYear: string
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
  nextYear = await year(2031)
})

const newOffering = async (yearId = thisYear) => (await klass(yearId, 1, ['فقه@1'])).all[0]

type Options = { startedOn?: string; today?: string; confirmed?: string[] }
const assign = (offeringId: string, teacherId: string, { startedOn, today = TODAY, confirmed = [] }: Options = {}) =>
  assignTeacher(at(admin, today), { offeringId, teacherId, startedOn: startedOn ?? today, confirmed })
const end = (assignmentId: string, today = TODAY) => endAssignment(at(admin, today), { assignmentId })
const idOf = (outcome: Awaited<ReturnType<typeof assign>>) => {
  if (!outcome.success) throw new Error(codes(outcome))
  return outcome.data.id
}

describe('assignTeacher', () => {
  it('saves the assignment with one audit entry, and allows several teachers', async () => {
    const offeringId = await newOffering()
    const [first, second] = [await user('TEACHER'), await user('TEACHER')]
    const { data, entries } = await entriesOf(() => assign(offeringId, first, { startedOn: '2030-09-05' }))
    const id = idOf(data)
    const row = await db.teacherAssignment.findUniqueOrThrow({ where: { id } })
    expect(row).toMatchObject({ offeringId, teacherId: first, startedById: admin, endedOn: null, endedById: null })
    expect(fromColumn(row.startedOn)).toBe('2030-09-05')
    const details = { assignmentId: id, teacherId: first, offeringId, date: '2030-09-05', warnings: [] }
    expect(entries).toEqual([{ userId: admin, action: 'teacher_assigned', details }])

    expect(codes(await assign(offeringId, second))).toBe('saved')
    expect(await db.teacherAssignment.count({ where: { offeringId, endedOn: null } })).toBe(2)
  })

  it.each([
    ['today', '2030-10-01', '2030-10-01', 'saved'],
    ['an earlier day', '2030-10-01', '2030-09-10', 'saved'],
    ['the first day of the year', '2030-10-01', '2030-09-01', 'saved'],
    ['a day before the year', '2030-10-01', '2030-08-31', 'academics.startDateInvalid'],
    ['tomorrow', '2030-10-01', '2030-10-02', 'academics.startDateInvalid'],
    ['today, before the year starts', '2030-08-10', '2030-08-10', 'saved'],
    ['yesterday, before the year starts', '2030-08-10', '2030-08-09', 'academics.startDateInvalid'],
    ['the first day of the year, before it', '2030-08-10', '2030-09-01', 'academics.startDateInvalid'],
  ])('start date %s', async (_case, today, startedOn, expected) => {
    const [offeringId, teacher] = [await newOffering(), await user('TEACHER')]
    if (expected === 'saved') {
      expect(codes(await assign(offeringId, teacher, { today, startedOn }))).toBe('saved')
    } else {
      const outcome = await unchanged(() => assign(offeringId, teacher, { today, startedOn }))
      expect(outcome).toEqual({ success: false, error: expected, field: 'startedOn' })
    }
  })

  it('refuses an account that is not a teacher, and IDs that do not exist', async () => {
    const offeringId = await newOffering()
    for (const id of [admin, await user('STUDENT')]) {
      expect(await unchanged(() => assign(offeringId, id))).toEqual({
        success: false, error: 'academics.notTeacher', field: 'teacherId',
      })
    }
    const teacher = await user('TEACHER')
    expect(codes(await unchanged(() => assign(offeringId, NOBODY)))).toBe('academics.staleData')
    expect(codes(await unchanged(() => assign(NOBODY, teacher)))).toBe('academics.staleData')
  })

  it('shows W9 for a deactivated teacher', async () => {
    const [offeringId, teacher] = [await newOffering(), await user('TEACHER')]
    await db.user.update({ where: { id: teacher }, data: { deactivatedAt: new Date() } })
    const { entries } = await entriesOf(() =>
      confirm('W9', (confirmed) => assign(offeringId, teacher, { confirmed })))
    expect(entries).toMatchObject([
      { action: 'teacher_assigned', details: { warnings: [{ code: 'W9', params: {} }] } },
    ])
  })

  it('goes on when a teacher was made active again after the warning', async () => {
    const [offeringId, teacher] = [await newOffering(), await user('TEACHER')]
    await db.user.update({ where: { id: teacher }, data: { deactivatedAt: new Date() } })
    const seen = await assign(offeringId, teacher)
    if (seen.success || !('warnings' in seen)) throw new Error('no warning')
    await db.user.update({ where: { id: teacher }, data: { deactivatedAt: null } })
    const confirmed = seen.warnings.map((g) => g.fingerprint)
    expect(codes(await assign(offeringId, teacher, { confirmed }))).toBe('saved')
  })

  it('refuses a second open assignment, also with parallel requests', async () => {
    const [offeringId, teacher] = [await newOffering(), await user('TEACHER')]
    const outcomes = await Promise.all([1, 2, 3, 4].map(() => assign(offeringId, teacher)))
    const taken = 'academics.teacherAlreadyAssigned'
    expect(outcomes.map(codes).sort()).toEqual([taken, taken, taken, 'saved'])
    expect(await unchanged(() => assign(offeringId, teacher))).toEqual({
      success: false, error: taken, field: 'teacherId',
    })
    expect(await db.teacherAssignment.count({ where: { offeringId } })).toBe(1)
  })

  it('keeps the old assignment when the teacher comes back', async () => {
    const [offeringId, teacher] = [await newOffering(), await user('TEACHER')]
    const first = idOf(await assign(offeringId, teacher))
    await end(first, '2030-10-20')
    const old = await db.teacherAssignment.findUniqueOrThrow({ where: { id: first } })
    const second = idOf(await assign(offeringId, teacher, { today: '2030-11-01' }))
    expect(second).not.toBe(first)
    expect(await db.teacherAssignment.findUnique({ where: { id: first } })).toEqual(old)
    expect(await db.teacherAssignment.count({ where: { offeringId, teacherId: teacher } })).toBe(2)
  })

  it('is never an automatic change', async () => {
    const [offeringId, teacher] = [await newOffering(), await user('TEACHER')]
    const input = { offeringId, teacherId: teacher, startedOn: TODAY, confirmed: [] }
    expect(codes(await unchanged(() => assignTeacher(at('automatic', TODAY), input)))).toBe('auth.actionForbidden')
    const assignmentId = idOf(await assign(offeringId, teacher))
    const ending = () => endAssignment(at('automatic', TODAY), { assignmentId })
    expect(codes(await unchanged(ending))).toBe('auth.actionForbidden')
  })

  it('saves nothing without its audit entry', async () => {
    const [offeringId, teacherId] = [await newOffering(), await user('TEACHER')]
    const input = { offeringId, teacherId, startedOn: TODAY, confirmed: [] }
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => assignTeacher(ctx, input))
  })
})

describe('endAssignment', () => {
  it('ends it today, keeps the record, and leaves the other teachers', async () => {
    const [offeringId, teacher, other] = [await newOffering(), await user('TEACHER'), await user('TEACHER')]
    const id = idOf(await assign(offeringId, teacher))
    await assign(offeringId, other)
    const { data, entries } = await entriesOf(() => end(id, '2030-10-20'))
    expect(codes(data)).toBe('saved')
    const row = await db.teacherAssignment.findUniqueOrThrow({ where: { id } })
    expect([fromColumn(row.startedOn), fromColumn(row.endedOn!), row.endedById]).toEqual([TODAY, '2030-10-20', admin])
    const details = { assignmentId: id, teacherId: teacher, offeringId, date: '2030-10-20' }
    expect(entries).toEqual([{ userId: admin, action: 'teacher_unassigned', details }])
    expect(await db.teacherAssignment.count({ where: { offeringId, endedOn: null } })).toBe(1)
  })

  it('works on the first day', async () => {
    const id = idOf(await assign(await newOffering(), await user('TEACHER')))
    expect(codes(await end(id))).toBe('saved')
  })

  it('happens once, also with parallel requests, and not for an ID that does not exist', async () => {
    const id = idOf(await assign(await newOffering(), await user('TEACHER')))
    expect((await Promise.all([end(id), end(id)])).map(codes).sort()).toEqual(['academics.staleData', 'saved'])
    expect(codes(await unchanged(() => end(id, '2030-11-01')))).toBe('academics.staleData')
    expect(codes(await unchanged(() => end(NOBODY)))).toBe('academics.staleData')
  })

  it('saves nothing without its audit entry', async () => {
    const assignmentId = idOf(await assign(await newOffering(), await user('TEACHER')))
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => endAssignment(ctx, { assignmentId }))
  })
})

it('a deactivation and a reactivation of the teacher change no assignment', async () => {
  const [offeringId, teacher] = [await newOffering(), await user('TEACHER')]
  await assign(offeringId, teacher)
  const rows = () => db.teacherAssignment.findMany({ where: { teacherId: teacher } })
  const before = await rows()
  const acting = { id: admin, ipAddress: null }
  expect(await deactivateAccount(acting, teacher)).toMatchObject({ success: true })
  expect(await rows()).toEqual(before)
  expect(await reactivateAccount(acting, teacher)).toMatchObject({ success: true })
  expect(await rows()).toEqual(before)
})

describe('taughtSubjects', () => {
  it('has the subjects of open and ended assignments, each subject and year once', async () => {
    const teacher = await user('TEACHER')
    const a = await klass(thisYear, 1, ['فقه@1', 'فقه@2', 'نحو@1', 'صرف@1'])
    const later = await klass(nextYear, 1, ['فقه@1'])
    for (const offeringId of [a.o['فقه@1'], a.o['فقه@2']]) await assign(offeringId, teacher)
    await end(idOf(await assign(a.o['نحو@1'], teacher)))
    await assign(later.all[0], teacher, { today: '2031-09-01' })
    await assign(a.o['صرف@1'], await user('TEACHER')) // Another teacher

    const pairs = (await taughtSubjects(db, teacher)).map((row) => `${row.academicYearId} ${row.subjectId}`)
    const [fiqh, nahw] = [await subject('فقه'), await subject('نحو')]
    expect(pairs.sort()).toEqual([`${thisYear} ${fiqh}`, `${thisYear} ${nahw}`, `${nextYear} ${fiqh}`].sort())
    expect(await taughtSubjects(db, teacher)).toContainEqual({ subjectId: fiqh, academicYearId: thisYear })
  })

  it('follows the offering to another academic year', async () => {
    const [teacher, c] = [await user('TEACHER'), await klass(thisYear, 1, ['فقه@1'])]
    await assign(c.all[0], teacher)
    const form = { id: c.id, name: c.name, academicYearId: nextYear, studyYear: 1 as const }
    await confirm('W6', (confirmed) => updateClass(at(admin, TODAY), { ...form, confirmed }))
    const subjectId = await subject('فقه')
    expect(await taughtSubjects(db, teacher)).toEqual([{ subjectId, academicYearId: nextYear }])
  })

  it('is empty for a teacher without assignments, a student and an ID that does not exist', async () => {
    for (const id of [await user('TEACHER'), await user('STUDENT'), NOBODY]) {
      expect(await taughtSubjects(db, id)).toEqual([])
    }
  })
})

describe('Server Actions', () => {
  describe('assignTeacherAction', () => {
    const valid = () => ({ offeringId: NOBODY, teacherId: NOBODY, startedOn: TODAY, confirmed: [] })
    itIsAnAdminAction(assignTeacherAction, valid, [
      { offeringId: 'x' }, { teacherId: null }, { startedOn: '' }, { startedOn: '2030-02-30' }, { confirmed: undefined },
    ])

    it('saves and refreshes the page', async () => {
      const today = hebronDay(new Date()) // The action uses the real date, and today is always allowed
      const input = { offeringId: await newOffering(), teacherId: await user('TEACHER'), startedOn: today, confirmed: [] }
      await logInAs('ADMIN')
      expect(codes(await assignTeacherAction(input))).toBe('saved')
      expect(refresh).toHaveBeenCalledTimes(1)
    })
  })

  describe('endAssignmentAction', () => {
    itIsAnAdminAction(endAssignmentAction, () => ({ assignmentId: NOBODY }), [
      { assignmentId: 'x' }, { endedOn: TODAY },
    ])

    it('saves and refreshes the page', async () => {
      const today = hebronDay(new Date())
      const id = idOf(await assign(await newOffering(), await user('TEACHER'), { today }))
      await logInAs('ADMIN')
      expect(codes(await endAssignmentAction({ assignmentId: id }))).toBe('saved')
      expect(refresh).toHaveBeenCalledTimes(1)
    })
  })
})
