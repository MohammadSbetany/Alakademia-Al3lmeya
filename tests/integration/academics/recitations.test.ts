import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { refresh } from 'next/cache'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cancelRecitationAction, changeRecitationAction, recordRecitationAction,
} from '@/app/actions/recitations'
import {
  addStudents, endAssignment, hebronDay, year3Result, type ChangeContext, type Recitation,
} from '@/lib/academics'
import { cancelRecitation, changeRecitation, recordRecitation } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, entriesOf, failsWithItsAuditEntry, klass, member, tally, unchanged, user, year, type TestClass,
} from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'
const TODAY = '2030-12-10'
const PASSED = { result: 'PASSED', recitedOn: TODAY } as const
const NOT_PASSED = { result: 'NOT_PASSED', recitedOn: TODAY } as const

let admin: string
let teacher: string
let c: TestClass
let s: string
const assign = (offeringId: string, teacherId: string) =>
  db.teacherAssignment.create({ data: { offeringId, teacherId, startedById: admin, startedOn: new Date(START) } })
beforeAll(async () => {
  admin = await user('ADMIN')
  c = await klass(await year(2030), 2, ['فقه@1', 'حديث@2'])
})
beforeEach(async () => {
  teacher = await user('TEACHER')
  s = await user('STUDENT')
})

const by = (id: string, role: 'TEACHER' | 'STUDENT', day = TODAY): ChangeContext => ({
  ...at(id, day), actor: { id, role },
})
type Input = Partial<Parameters<typeof recordRecitation>[1]>
const record = (ctx: ChangeContext, input: Input = {}) =>
  recordRecitation(ctx, { id: randomUUID(), studentId: s, ...PASSED, ...input })
/** An entry of admin for `s` */
const entry = async (values: Recitation, day = TODAY) => {
  const id = randomUUID()
  expect(codes(await record(at(admin, day), { id, ...values }))).toBe('saved')
  return id
}
const inUse = () => year3Result(db, s)
/** The student takes one subject, and the teacher teaches it */
const teach = async () => {
  await member(s, c, [c.o['حديث@2']], START)
  return assign(c.o['حديث@2'], teacher)
}

describe('recordRecitation', () => {
  it('admin records for any student, also an old date', async () => {
    const id = randomUUID()
    const values = { result: 'PASSED', recitedOn: '2019-03-01' } as const
    const { data, entries } = await entriesOf(() => record(at(admin, TODAY), { id, ...values }))
    expect(data).toEqual({ success: true, data: null })
    const details = { recitationId: id, studentId: s, new: values }
    expect(entries).toEqual([{ userId: admin, action: 'year3_recitation_recorded', details }])
    expect(await db.year3Recitation.findUnique({ where: { id } })).toMatchObject({
      studentId: s, result: 'PASSED', recitedOn: new Date('2019-03-01'), recordedById: admin,
      createdAt: new Date(`${TODAY}T09:00:00Z`), cancelledAt: null,
    })
    expect(await inUse()).toBe('PASSED')
  })

  it('needs a result and a date that is not in the future', async () => {
    for (const result of [undefined, null]) {
      expect(await unchanged(() => record(at(admin, TODAY), { result }))).toEqual({
        success: false, error: 'academics.recitationResultRequired', field: 'result',
      })
    }
    for (const result of ['PASSED', 'NOT_PASSED'] as const) {
      expect(await unchanged(() => record(at(admin, TODAY), { result, recitedOn: '2030-12-11' }))).toEqual({
        success: false, error: 'academics.recitationDateInvalid', field: 'recitedOn',
      })
    }
  })

  it('refuses a person who is no student, an unknown ID, and an automatic change', async () => {
    expect(codes(await unchanged(() => record(at(admin, TODAY), { studentId: teacher })))).toBe('academics.notStudent')
    expect(codes(await unchanged(() => record(at(admin, TODAY), { studentId: NOBODY })))).toBe('academics.staleData')
    expect(codes(await unchanged(() => record(at('automatic', TODAY))))).toBe('auth.actionForbidden')
    expect(codes(await unchanged(() => record(by(s, 'STUDENT'))))).toBe('auth.actionForbidden')
  })

  it('a teacher records only for the own students, and gets the same answer for all others', async () => {
    const assignment = await teach()
    const [left, stranger, completed] = [await user('STUDENT'), await user('STUDENT'), await user('STUDENT')]
    await member(left, c, c.all, START, { leftOn: '2030-10-01' })
    await member(stranger, c, [c.o['فقه@1']], START) // The same class, but not a subject of this teacher
    const membership = await member(completed, c, [c.o['حديث@2']], START)
    const action = await db.studentAction.create({ data: { studentId: completed, createdAt: new Date() } })
    const result = { result: 'PASSED', resultAt: new Date(), resultActionId: action.id } as const
    await db.classMembership.update({ where: { id: membership.id }, data: result })
    // Nothing else may be told about them, not even that they passed already
    await record(at(admin, TODAY), { studentId: stranger })

    const answers = []
    for (const studentId of [left, stranger, admin, teacher, NOBODY]) {
      for (const input of [PASSED, { result: null }, { recitedOn: '2030-12-11' }]) {
        answers.push(await unchanged(() => record(by(teacher, 'TEACHER'), { studentId, ...input })))
      }
    }
    expect(new Set(answers.map((answer) => JSON.stringify(answer)))).toEqual(
      new Set([JSON.stringify({ success: false, error: 'auth.actionForbidden' })])
    )
    expect(codes(await record(by(teacher, 'TEACHER')))).toBe('saved')
    expect(codes(await record(by(teacher, 'TEACHER'), { studentId: completed }))).toBe('saved')

    await db.teacherAssignment.update({
      where: { id: assignment.id }, data: { endedOn: new Date(TODAY), endedById: admin },
    })
    expect(codes(await unchanged(() => record(by(teacher, 'TEACHER'))))).toBe('auth.actionForbidden')
  })

  it('a teacher can record again after لم يجتز, but not after اجتاز. Admin can', async () => {
    await teach()
    // One clock, because the order of the entries counts
    const { clock } = at(admin, TODAY)
    const [byTeacher, byAdmin] = [{ ...by(teacher, 'TEACHER'), clock }, { ...at(admin, TODAY), clock }]
    expect(codes(await record(byTeacher, NOT_PASSED))).toBe('saved')
    expect(codes(await record(byTeacher))).toBe('saved')
    for (const values of [PASSED, NOT_PASSED]) {
      const again = () => record(byTeacher, values)
      expect(codes(await unchanged(again))).toBe('academics.recitationAlreadyPassed')
    }
    expect(codes(await record(byAdmin, NOT_PASSED))).toBe('saved')
    // Now the last entry of the same day is لم يجتز
    expect(codes(await record(byTeacher))).toBe('saved')
  })

  it('saves the same entry once, one after the other and at the same time', async () => {
    await teach()
    const id = randomUUID()
    const send = (input: Input = {}) => record(by(teacher, 'TEACHER'), { id, ...input })
    expect(tally(await Promise.all([send(), send(), send(), send()]))).toEqual({ saved: 4 })
    expect(await db.year3Recitation.count({ where: { studentId: s } })).toBe(1)
    expect(await unchanged(send)).toEqual({ success: true, data: null })
    // The ID is used, but it is not the same request
    expect(codes(await unchanged(() => send(NOT_PASSED)))).toBe('academics.staleData')
    expect(codes(await unchanged(() => record(at(admin, TODAY), { id })))).toBe('academics.staleData')
    const other = await user('STUDENT')
    expect(codes(await unchanged(() => record(at(admin, TODAY), { id, studentId: other })))).toBe('academics.staleData')
    // Two entries with the same values are two sessions (16.7)
    await entry(NOT_PASSED)
    await entry(NOT_PASSED)
    expect(await db.year3Recitation.count({ where: { studentId: s } })).toBe(3)
    await cancelRecitation(at(admin, TODAY), { id })
    expect(codes(await unchanged(send))).toBe('academics.staleData')
  })

  it('two teachers at the same time: only one اجتاز', async () => {
    await teach()
    const colleague = await user('TEACHER')
    await assign(c.o['حديث@2'], colleague)
    const answers = await Promise.all([teacher, colleague].map((id) => record(by(id, 'TEACHER'))))
    expect(tally(answers)).toEqual({ saved: 1, 'academics.recitationAlreadyPassed': 1 })
  })

  it('and the end of the assignment at the same time: never both after it', async () => {
    const { id: assignmentId } = await teach()
    const [ended, recorded] = await Promise.all([
      endAssignment(at(admin, TODAY), { assignmentId }), record(by(teacher, 'TEACHER')),
    ])
    expect(codes(ended)).toBe('saved')
    expect(['saved', 'auth.actionForbidden']).toContain(codes(recorded))
    expect(await db.year3Recitation.count({ where: { studentId: s } })).toBe(recorded.success ? 1 : 0)
  })

  it('saves nothing without its audit entry', () => failsWithItsAuditEntry(at(admin, TODAY), record))
})

describe('changeRecitation and cancelRecitation', () => {
  const change = (id: string, input: Omit<Parameters<typeof changeRecitation>[1], 'id'>, ctx = at(admin, '2030-12-12')) =>
    changeRecitation(ctx, { id, ...input })
  const cancel = (id: string, ctx = at(admin, '2030-12-12')) => cancelRecitation(ctx, { id })
  const historyOf = async (recitationId: string) =>
    (await db.year3RecitationChange.findMany({ where: { recitationId }, orderBy: { createdAt: 'asc' } })).map((row) => [
      row.oldResult, hebronDay(row.oldRecitedOn), row.cancelled, row.changedById, row.createdAt.toISOString().slice(0, 10),
    ])

  it('keep the old values, who changed them and when', async () => {
    const id = await entry(PASSED)
    const { createdAt } = await db.year3Recitation.findUniqueOrThrow({ where: { id } })
    const values = { result: 'NOT_PASSED', recitedOn: '2030-12-01' } as const
    const changed = await entriesOf(() => change(id, { ...values, shown: PASSED }))
    expect(changed.data).toEqual({ success: true, data: null })
    const common = { recitationId: id, studentId: s }
    expect(changed.entries).toEqual([
      { userId: admin, action: 'year3_recitation_changed', details: { ...common, old: PASSED, new: values } },
    ])
    // It keeps its place in the order (16.8)
    const after = { result: 'NOT_PASSED', recitedOn: new Date('2030-12-01'), createdAt, cancelledAt: null, recordedById: admin }
    expect(await db.year3Recitation.findUnique({ where: { id } })).toMatchObject(after)

    const cancelled = await entriesOf(() => cancel(id, at(admin, '2030-12-13')))
    expect(cancelled.data).toEqual({ success: true, data: null })
    expect(cancelled.entries).toEqual([
      { userId: admin, action: 'year3_recitation_cancelled', details: { ...common, old: values } },
    ])
    expect(await historyOf(id)).toEqual([
      ['PASSED', TODAY, false, admin, '2030-12-12'],
      ['NOT_PASSED', '2030-12-01', true, admin, '2030-12-13'],
    ])
    expect(await inUse()).toBeNull()
    // It is closed now
    expect(codes(await unchanged(() => change(id, PASSED)))).toBe('academics.staleData')
    expect(codes(await unchanged(() => cancel(id)))).toBe('academics.staleData')
  })

  it('check the values, and save nothing without a change', async () => {
    const id = await entry(PASSED)
    expect(await unchanged(() => change(id, PASSED))).toEqual({ success: true, data: null })
    expect(codes(await unchanged(() => change(id, { ...PASSED, result: null })))).toBe('academics.recitationResultRequired')
    const future = { ...PASSED, recitedOn: '2030-12-13' }
    expect(codes(await unchanged(() => change(id, future)))).toBe('academics.recitationDateInvalid')
    expect(codes(await unchanged(() => change(NOBODY, PASSED)))).toBe('academics.staleData')
    expect(codes(await unchanged(() => cancel(NOBODY)))).toBe('academics.staleData')
  })

  it('an old page does not bring an old value back', async () => {
    const id = await entry(PASSED)
    await change(id, { ...NOT_PASSED, shown: PASSED })
    // The other admin still sees اجتاز, and changes only the date
    const old = { result: 'PASSED', recitedOn: '2030-12-01', shown: PASSED } as const
    expect(codes(await unchanged(() => change(id, old)))).toBe('academics.staleData')
    const both = await Promise.all([cancel(id), cancel(id)])
    expect(tally(both)).toEqual({ saved: 1, 'academics.staleData': 1 })
    expect(await historyOf(id)).toHaveLength(2)
  })

  it('refuse a teacher, also for the own entry, and an automatic change', async () => {
    await teach()
    const id = randomUUID()
    await record(by(teacher, 'TEACHER'), { id })
    for (const ctx of [by(teacher, 'TEACHER'), by(s, 'STUDENT'), at('automatic', TODAY)]) {
      expect(codes(await unchanged(() => change(id, NOT_PASSED, ctx)))).toBe('auth.actionForbidden')
      expect(codes(await unchanged(() => cancel(id, ctx)))).toBe('auth.actionForbidden')
    }
  })

  it('save nothing without their audit entry', async () => {
    const id = await entry(PASSED)
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => change(id, NOT_PASSED, ctx))
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => cancel(id, ctx))
  })
})

it('the latest session is in use, then the latest entry, and W11 follows it. No membership changes', async () => {
  const third = await klass(await year(2031), 3, ['فقه@1'])
  const memberships = () => db.classMembership.findMany({ where: { studentId: s } })
  await member(s, c, [], START)
  const before = await memberships()
  const warning = async () => {
    const input = { classId: third.id, studentIds: [s], offeringIds: [], startedOn: TODAY, confirmed: [] }
    return codes(await unchanged(() => addStudents(at(admin, TODAY), input)))
  }
  const answers: unknown[] = []
  const look = async () => answers.push([await inUse(), (await warning()).includes('W11')])

  await look()
  const first = await entry({ result: 'PASSED', recitedOn: '2030-12-05' })
  await look()
  await entry({ result: 'NOT_PASSED', recitedOn: '2030-12-01' }) // Entered later, but an older session
  await look()
  const last = await entry({ result: 'NOT_PASSED', recitedOn: '2030-12-05' }, '2030-12-11') // The same day, entered later
  await look()
  await cancelRecitation(at(admin, '2030-12-12'), { id: last })
  await look()
  await changeRecitation(at(admin, '2030-12-12'), { id: first, result: 'PASSED', recitedOn: '2030-11-01' })
  await look()
  expect(answers).toEqual([
    [null, true], ['PASSED', false], ['PASSED', false], ['NOT_PASSED', true], ['PASSED', false], ['NOT_PASSED', true],
  ])
  expect(await memberships()).toEqual(before)
})

describe('Server Actions', () => {
  const values = { result: 'PASSED', recitedOn: '2020-01-01' } as const
  const wrong = [{ id: 'x' }, { id: undefined }, { result: 'FAILED' }, { recitedOn: '' }, { recitedOn: '2020-02-30' }]

  describe('changeRecitationAction', () => {
    itIsAnAdminAction(changeRecitationAction, () => ({ id: NOBODY, ...values, shown: values }), [
      ...wrong, { shown: undefined }, { shown: {} }, { cancelled: true },
    ])
  })
  describe('cancelRecitationAction', () => {
    itIsAnAdminAction(cancelRecitationAction, () => ({ id: NOBODY }), [{ id: 'x' }, { id: undefined }])
  })

  describe('recordRecitationAction', () => {
    const form = () => ({ id: randomUUID(), studentId: s, ...values })
    beforeEach(() => void vi.mocked(refresh).mockClear())

    it('refuses a student, also for the own result', async () => {
      const { id: studentId } = await logInAs('STUDENT')
      const answer = await unchanged(() => recordRecitationAction({ ...form(), studentId }))
      expect(codes(answer)).toBe('auth.actionForbidden')
      expect(refresh).not.toHaveBeenCalled()
    })

    it('a teacher: only the own students', async () => {
      const { id } = await logInAs('TEACHER')
      expect(codes(await unchanged(() => recordRecitationAction(form())))).toBe('auth.actionForbidden')
      await member(s, c, [c.o['حديث@2']], START)
      await assign(c.o['حديث@2'], id)
      expect(codes(await recordRecitationAction(form()))).toBe('saved')
      expect(refresh).toHaveBeenCalledOnce()
      // Who it is comes from the session, never from the input
      const forged = { ...form(), recordedById: admin }
      expect(codes(await unchanged(() => recordRecitationAction(forged)))).toBe('academics.staleData')
    })

    it('admin: saves, changes and cancels, and says when the result is missing', async () => {
      await logInAs('ADMIN')
      const { result, ...noResult } = form()
      expect(result).toBe('PASSED')
      expect(codes(await unchanged(() => recordRecitationAction(noResult)))).toBe('academics.recitationResultRequired')
      for (const input of [...wrong, { studentId: 'x' }]) {
        const answer = await unchanged(() => recordRecitationAction({ ...form(), ...input }))
        expect(codes(answer)).toBe('academics.staleData')
      }
      const input = form()
      expect(codes(await recordRecitationAction(input))).toBe('saved')
      const change = { id: input.id, result: 'NOT_PASSED', recitedOn: '2020-01-02', shown: values }
      expect(codes(await changeRecitationAction(change))).toBe('saved')
      expect(await inUse()).toBe('NOT_PASSED')
      expect(codes(await cancelRecitationAction({ id: input.id }))).toBe('saved')
      expect(await inUse()).toBeNull()
      expect(refresh).toHaveBeenCalledTimes(3)
    })
  })
})
