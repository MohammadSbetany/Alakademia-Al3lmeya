import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { addStudentsAction } from '@/app/actions/class-students'
import { addStudents, transferStudent, type Outcome } from '@/lib/academics'
import { markAddedByMistake, undoMembership } from '@/lib/academics/placing'
import { deactivateAccount, reactivateAccount } from '@/lib/accounts'
import { db } from '@/lib/db'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, countingOf, enrollmentsOf, entriesOf, failsWithItsAuditEntry, fingerprints, klass, member,
  membershipsOf, unchanged, user, year, type TestClass,
} from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'
const TODAY = '2030-10-01' // In semester 1
const FEBRUARY = '2031-02-10' // Semester 1 has ended

let admin: string
let thisYear: string
let nextYear: string
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
  nextYear = await year(2031)
})

type Options = { offeringIds?: string[]; startedOn?: string; today?: string; confirmed?: string[] }

const add = (
  c: TestClass,
  studentIds: string[],
  { offeringIds = c.all, today = TODAY, startedOn = today, confirmed = [] }: Options = {}
) => addStudents(at(admin, today), { classId: c.id, studentIds, offeringIds, startedOn, confirmed })

/** The warnings under each student's ID; the group of the whole action is under '' */
const byStudent = (outcome: Outcome<unknown>) =>
  !outcome.success && 'warnings' in outcome
    ? Object.fromEntries(outcome.warnings.map((g) => [g.student?.id ?? '', g.warnings]))
    : codes(outcome)

describe('one student', () => {
  it('gets a main membership and the selected subjects, with one action and one audit entry', async () => {
    const c = await klass(thisYear, 2, ['فقه@1', 'تفسير@1', 'حديث@2'])
    const s = await user('STUDENT')
    const offeringIds = [c.o['فقه@1'], c.o['حديث@2']]
    const { data, entries } = await entriesOf(() => add(c, [s], { offeringIds }))
    expect(data).toEqual({ success: true, data: { added: [s], refused: [] } })
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${TODAY}`])
    expect(await enrollmentsOf(s)).toEqual(
      [`${c.name} فقه@1 y2:CLASS counts`, `${c.name} حديث@2 y2:CLASS counts`].sort()
    )

    const action = await db.studentAction.findFirstOrThrow({ where: { studentId: s } })
    expect(action).toMatchObject({ recordedById: admin, reason: null })
    const membership = await db.classMembership.findFirstOrThrow({ where: { studentId: s } })
    expect([membership.startActionId, membership.openedAt]).toEqual([action.id, action.createdAt])
    expect(entries).toEqual([
      {
        userId: admin,
        action: 'class_student_added',
        details: {
          actionId: action.id, studentId: s, classId: c.id, membershipId: membership.id, date: TODAY,
          enrolled: offeringIds, warnings: [],
        },
      },
    ])
  })

  it('can start in year 4 without earlier years, and without a subject', async () => {
    const c = await klass(thisYear, 4, ['فقه@1'])
    const [s, t] = [await user('STUDENT'), await user('STUDENT')]
    expect(codes(await add(c, [s]))).toBe('saved')
    expect(await enrollmentsOf(s)).toEqual([`${c.name} فقه@1 y4:CLASS counts`])
    expect(codes(await add(c, [t], { offeringIds: [] }))).toBe('saved')
    expect([await membershipsOf(t), await enrollmentsOf(t)]).toEqual([[`${c.name} MAIN ${TODAY}`], []])
  })

  it('who left the class gets a new membership, and the old one stays (7.13)', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const s = await user('STUDENT')
    await member(s, c, c.all, START, { leftOn: '2030-09-20' })
    expect(codes(await add(c, [s]))).toBe('saved')
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${START} LEFT 2030-09-20`, `${c.name} MAIN ${TODAY}`])
    expect(await enrollmentsOf(s)).toEqual(
      [`${c.name} فقه@1 y1:CLASS LEFT 2030-09-20`, `${c.name} فقه@1 y1:CLASS counts`].sort()
    )
  })

  it('keeps the subjects of a subject-only membership in the same class (7.14)', async () => {
    const c = await klass(thisYear, 1, ['فقه@1', 'حديث@1'])
    const s = await user('STUDENT')
    const single = { kind: 'SUBJECT_ONLY', source: 'ADMIN', studyYear: 3 } as const
    await member(s, c, [c.o['فقه@1']], START, single)
    expect(codes(await add(c, [s]))).toBe('saved')
    expect(await membershipsOf(s)).toEqual([`${c.name} SUBJECT_ONLY ${START}`, `${c.name} MAIN ${TODAY}`])
    expect(await enrollmentsOf(s)).toEqual(
      [`${c.name} فقه@1 y3:ADMIN counts`, `${c.name} حديث@1 y1:CLASS counts`].sort()
    )
  })
})

describe('the start date', () => {
  it.each([
    [START, 'saved'],
    ['2030-09-20', 'saved'],
    ['2030-08-31', 'academics.startDateInvalid'],
    ['2030-10-02', 'academics.startDateInvalid'],
  ])('%s, recorded on October 1: %s', async (startedOn, answer) => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const s = await user('STUDENT')
    const outcome = await add(c, [s], { startedOn })
    expect(codes(outcome)).toBe(answer)
    if (outcome.success) expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${startedOn}`])
    else expect(outcome).toMatchObject({ field: 'startedOn' })
  })

  it('can be today before the academic year starts', async () => {
    const c = await klass(nextYear, 1, ['فقه@1'])
    const s = await user('STUDENT')
    expect(codes(await add(c, [s], { today: '2031-08-10' }))).toBe('saved')
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN 2031-08-10`])
    expect(codes(await unchanged(() => add(c, [s], { today: '2031-08-10', startedOn: '2031-08-09' })))).toBe(
      'academics.startDateInvalid'
    )
  })
})

describe('several students', () => {
  it('are added together. The refused ones are named with their reason (7.12)', async () => {
    const c = await klass(thisYear, 1, ['فقه@1', 'حديث@2'])
    const other = await klass(thisYear, 1, [])
    const [a, b, inClass, late] = await Promise.all([1, 2, 3, 4].map(() => user('STUDENT')))
    const teacher = await user('TEACHER')
    await member(inClass, c, [], START)
    await member(late, other, [], '2030-09-20')
    const students = [a, inClass, teacher, late, b, a]
    const { data, entries } = await entriesOf(() => add(c, students, { startedOn: '2030-09-10' }))
    if (!data.success) throw new Error(codes(data))
    expect(data.data.added).toEqual([a, b])
    expect(data.data.refused.map(({ studentId, error }) => [studentId, error])).toEqual([
      [inClass, 'academics.alreadyInClass'],
      [teacher, 'academics.notStudent'],
      [late, 'academics.transferDateInvalid'], // 7.17
    ])
    const names = await db.user.findMany({ where: { id: { in: [inClass, teacher, late] } } })
    for (const { studentId, name } of data.data.refused) {
      expect(name).toBe(names.find((u) => u.id === studentId)!.fullName)
    }
    const added = (studentId: string) => expect.objectContaining({ studentId, classId: c.id, warnings: [] })
    expect(entries).toHaveLength(2)
    for (const studentId of [a, b]) {
      expect(entries).toContainEqual({ userId: admin, action: 'class_student_added', details: added(studentId) })
    }
    for (const s of [a, b]) expect(await countingOf(s)).toHaveLength(2)
    expect(await membershipsOf(late)).toEqual([`${other.name} MAIN 2030-09-20`])
  })

  it('are an error when nobody can be added', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const s = await user('STUDENT')
    await member(s, c, [], START)
    const teacher = await user('TEACHER')
    expect(codes(await unchanged(() => add(c, [s, teacher])))).toBe('academics.alreadyInClass')
  })

  it('can be saved without a student who brings a warning, with a new confirmation', async () => {
    const [c, other] = [await klass(thisYear, 1, ['فقه@1']), await klass(thisYear, 1, [])]
    const [a, b] = [await user('STUDENT'), await user('STUDENT')]
    await member(a, other, [], START)
    const seen = await unchanged(() => add(c, [a, b]))
    expect(byStudent(seen)).toEqual({ [a]: [{ code: 'W10', params: { class: other.name } }] })
    // The confirmation for `a` does no harm when `a` is not in the list any more
    expect(codes(await add(c, [b], { confirmed: fingerprints(seen) }))).toBe('saved')
    expect(await membershipsOf(a)).toEqual([`${other.name} MAIN ${START}`])
  })
})

describe('warnings', () => {
  it('W4 once for each ended subject, not for each student', async () => {
    const c = await klass(thisYear, 1, ['فقه@1', 'حديث@1', 'تفسير@2'])
    const students = [await user('STUDENT'), await user('STUDENT')]
    expect(byStudent(await add(c, students, { today: FEBRUARY, offeringIds: [c.o['تفسير@2']] }))).toBe('saved')
    const more = [await user('STUDENT'), await user('STUDENT')]
    const { entries } = await entriesOf(async () => {
      const seen = await add(c, more, { today: FEBRUARY })
      const ended = ['فقه', 'حديث'].map((subject) => ({ code: 'W4', params: { subject } }))
      expect(byStudent(seen)).toEqual({ '': ended })
      return confirm('W4 W4', (confirmed) => add(c, more, { today: FEBRUARY, confirmed }))
    })
    // Each student's entry has the warnings about the whole action
    expect(entries).toHaveLength(2)
    for (const entry of entries) {
      expect(entry).toMatchObject({ details: { warnings: [{ code: 'W4' }, { code: 'W4' }] } })
    }
  })

  it('W4 looks at today, also with an earlier start date', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const s = await user('STUDENT')
    await confirm('W4', (confirmed) => add(c, [s], { today: FEBRUARY, startedOn: START, confirmed }))
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${START}`])
  })

  it('W1 and W8 from subjects with other classes', async () => {
    const c = await klass(thisYear, 1, ['فقه@1', 'حديث@1', 'تفسير@1'])
    const other = await klass(thisYear, 1, ['فقه@1'])
    const s = await user('STUDENT')
    await member(s, other, other.all, START, { kind: 'SUBJECT_ONLY' })
    expect(byStudent(await add(c, [s]))).toEqual({
      [s]: [
        { code: 'W1', params: { count: 4, semester: 'FIRST', subjects: ['تفسير', 'حديث', 'فقه', 'فقه'] } },
        { code: 'W8', params: { subject: 'فقه' } },
      ],
    })
    await confirm('W1 W8', (confirmed) => add(c, [s], { confirmed }))
    expect(await countingOf(s)).toHaveLength(4)
  })

  it('W9 for an account that is not active, and W11 for year 3', async () => {
    const c = await klass(thisYear, 3, ['فقه@1'])
    const [s, passed] = [await user('STUDENT'), await user('STUDENT')]
    await db.user.update({ where: { id: s }, data: { deactivatedAt: new Date() } })
    const day = new Date('2030-08-20T00:00:00Z')
    await db.year3Recitation.create({
      data: { id: randomUUID(), studentId: passed, result: 'PASSED', recitedOn: day, recordedById: admin, createdAt: day },
    })
    expect(codes(await add(c, [passed]))).toBe('saved')
    const { entries } = await entriesOf(() => confirm('W11 W9', (confirmed) => add(c, [s], { confirmed })))
    expect(entries).toMatchObject([{ details: { warnings: [{ code: 'W9' }, { code: 'W11' }] } }])
  })

  it('stop an automatic change', async () => {
    const c = await klass(thisYear, 3, ['فقه@1'])
    const input = { classId: c.id, studentIds: [await user('STUDENT')], offeringIds: [], startedOn: TODAY }
    const run = () => addStudents(at('automatic', TODAY), { ...input, confirmed: [] })
    expect(codes(await unchanged(run))).toBe('W11')
  })
})

describe('two main classes on the same days (W55)', () => {
  const [OCTOBER_1, OCTOBER_10] = ['2030-10-01', '2030-10-10']
  const later = { offeringIds: [], today: '2030-10-20' }

  it('for each student who left the other class after the start date, with the days', async () => {
    const [a, b] = [await klass(thisYear, 1, []), await klass(thisYear, 1, [])]
    const [left, sameDay, single, mistake, never] = await Promise.all(Array.from({ length: 5 }, () => user('STUDENT')))
    await member(left, a, [], START, { leftOn: OCTOBER_10 })
    await member(sameDay, a, [], START, { leftOn: OCTOBER_1 })
    await member(single, a, [], START, { kind: 'SUBJECT_ONLY' })
    const wrong = await member(mistake, a, [], START)
    await markAddedByMistake(at(admin, OCTOBER_10), { membershipId: wrong.id, confirmed: [] })

    const all = [left, sameDay, single, mistake, never]
    const warning = { code: 'W55', params: { class: a.name, from: OCTOBER_1, to: OCTOBER_10 } }
    const run = (confirmed: string[]) => add(b, all, { ...later, startedOn: OCTOBER_1, confirmed })
    expect(byStudent(await unchanged(() => run([])))).toEqual({ [left]: [warning] })
    const { data, entries } = await entriesOf(() => confirm('W55', run))
    expect(data.added).toEqual(all)
    expect(entries).toHaveLength(5)
    for (const [studentId, warnings] of [[left, [warning]], [sameDay, []]]) {
      expect(entries).toContainEqual(
        expect.objectContaining({ details: expect.objectContaining({ studentId, warnings }) })
      )
    }
    expect(await membershipsOf(left)).toEqual([
      `${a.name} MAIN ${START} LEFT ${OCTOBER_10}`, `${b.name} MAIN ${OCTOBER_1}`,
    ])
  })

  it('stops an automatic change', async () => {
    const [a, b, s] = [await klass(thisYear, 1, []), await klass(thisYear, 1, []), await user('STUDENT')]
    await member(s, a, [], START, { leftOn: OCTOBER_10 })
    const input = { classId: b.id, studentIds: [s], offeringIds: [], startedOn: OCTOBER_1, confirmed: [] }
    expect(codes(await unchanged(() => addStudents(at('automatic', '2030-10-20'), input)))).toBe('W55')
  })

  it('comes with a transfer to an earlier date and with the undo of a mistake', async () => {
    const [a, b, c] = [await klass(thisYear, 1, []), await klass(thisYear, 1, []), await klass(thisYear, 1, [])]
    const s = await user('STUDENT')
    const first = await member(s, a, [], START, { leftOn: OCTOBER_10 })
    await markAddedByMistake(at(admin, OCTOBER_10), { membershipId: first.id, confirmed: [] })
    const second = await member(s, b, [], OCTOBER_1)
    const undo = (confirmed: string[]) =>
      undoMembership(at(admin, '2030-10-20'), { membershipId: first.id, confirmed })
    await confirm('W55', undo) // The first class stays ended
    const transfer = { membershipId: second.id, classId: c.id, offeringIds: [], date: '2030-10-05' }
    await confirm('W55', (confirmed) => transferStudent(at(admin, '2030-10-20'), { ...transfer, confirmed }))
  })
})

describe('with an open main membership in another class (W10)', () => {
  /** `shared` moves, `twin` is in both classes with its own offering, `old` and `new` are only in one of them */
  const twoClasses = async () => {
    const a = await klass(thisYear, 1, ['فقه@1', 'تفسير@1', 'حديث@2'])
    const b = await klass(thisYear, 2, ['فقه@1', 'تفسير@1', 'نحو@2'], { 'فقه@1': a.o['فقه@1'] })
    const s = await user('STUDENT')
    const membership = await member(s, a, a.all, START)
    return { a, b, s, membership }
  }

  it('records the transfer in the same change, with one entry', async () => {
    const { a, b, s, membership } = await twoClasses()
    const { entries } = await entriesOf(() =>
      confirm('W10', (confirmed) => add(b, [s], { offeringIds: [b.o['نحو@2']], confirmed }))
    )
    expect(await membershipsOf(s)).toEqual([`${a.name} MAIN ${START} TRANSFERRED ${TODAY}`, `${b.name} MAIN ${TODAY}`])
    expect(await enrollmentsOf(s)).toEqual(
      [
        `${b.name} فقه@1 y2:CLASS counts`,
        `${a.name} تفسير@1 y1:CLASS TRANSFERRED ${TODAY}`,
        `${b.name} تفسير@1 y2:CLASS counts linked`,
        `${a.name} حديث@2 y1:CLASS TRANSFERRED ${TODAY}`,
        `${b.name} نحو@2 y2:CLASS counts`,
      ].sort()
    )
    const now = await db.classMembership.findFirstOrThrow({ where: { studentId: s, endedOn: null } })
    const move = await db.enrollmentMove.findFirstOrThrow({ where: { toMembershipId: now.id }, include: { action: true } })
    expect(move).toMatchObject({
      enrollmentId: membership.enrollments[a.o['فقه@1']], fromMembershipId: membership.id, actionId: now.startActionId,
      movedOn: new Date(`${TODAY}T00:00:00Z`),
    })
    // The moment of the change, not the clock of the database (lectures-attendance)
    expect(move.createdAt).toEqual(move.action.createdAt)
    const old = await db.enrollment.findFirstOrThrow({ where: { studentId: s, offeringId: a.o['تفسير@1'] } })
    const linked = await db.enrollment.findFirstOrThrow({ where: { studentId: s, offeringId: b.o['تفسير@1'] } })
    expect(linked.transferredFromId).toBe(old.id)
    expect(entries).toEqual([
      {
        userId: admin,
        action: 'class_student_transferred',
        details: {
          actionId: now.startActionId, studentId: s, classId: b.id, membershipId: now.id, date: TODAY,
          enrolled: [b.o['تفسير@1'], b.o['نحو@2']], fromClassId: a.id, moved: [a.o['فقه@1']],
          ended: expect.toSatisfy((ids) => `${[...ids].sort()}` === `${[a.o['تفسير@1'], a.o['حديث@2']].sort()}`),
          warnings: [{ code: 'W10', params: { class: a.name } }],
        },
      },
    ])
  })

  it('uses a start date before the end of semester 1 as the transfer date (7.17)', async () => {
    const { a, b, s } = await twoClasses()
    const late = { today: FEBRUARY, startedOn: '2030-12-01', offeringIds: [b.o['نحو@2']] }
    // W4: the new enrollment in تفسير is in a semester that has ended, although admin did not select it
    await confirm('W10 W4', (confirmed) => add(b, [s], { ...late, confirmed }))
    expect(await enrollmentsOf(s)).toEqual(
      [
        `${b.name} فقه@1 y2:CLASS counts`,
        `${a.name} تفسير@1 y1:CLASS TRANSFERRED 2030-12-01`,
        `${b.name} تفسير@1 y2:CLASS counts linked`,
        `${a.name} حديث@2 y1:CLASS TRANSFERRED 2030-12-01`,
        `${b.name} نحو@2 y2:CLASS counts`,
      ].sort()
    )
    const move = await db.enrollmentMove.findFirstOrThrow({ where: { enrollment: { studentId: s } } })
    expect(move.movedOn).toEqual(new Date('2030-12-01T00:00:00Z'))
    expect(move.createdAt.toISOString().slice(0, 10)).toBe(FEBRUARY)
  })

  it('leaves semester 1 with the old class when the start date is after it', async () => {
    const { a, b, s } = await twoClasses()
    const late = { today: FEBRUARY, startedOn: '2031-01-20', offeringIds: [b.o['نحو@2']] }
    await confirm('W10', (confirmed) => add(b, [s], { ...late, confirmed }))
    expect(await enrollmentsOf(s)).toEqual(
      [
        `${a.name} فقه@1 y1:CLASS counts`,
        `${a.name} تفسير@1 y1:CLASS counts`,
        `${a.name} حديث@2 y1:CLASS TRANSFERRED 2031-01-20`,
        `${b.name} نحو@2 y2:CLASS counts`,
      ].sort()
    )
  })

  it('ends and moves an enrollment that started after the start date on its own first day', async () => {
    const { a, b, s } = await twoClasses()
    const later = new Date('2030-09-25T00:00:00Z')
    await db.enrollment.updateMany({ where: { studentId: s }, data: { startedOn: later } })
    await confirm('W10', (confirmed) => add(b, [s], { startedOn: '2030-09-10', offeringIds: [], confirmed }))
    const ended = await db.enrollment.findMany({ where: { studentId: s, membership: { classId: a.id } } })
    expect(ended.map((e) => e.endedOn)).toEqual([later, later])
    const move = await db.enrollmentMove.findFirstOrThrow({ where: { enrollment: { studentId: s } } })
    expect(move.movedOn).toEqual(later)
  })

  it('comes with W12 when the class is in another academic year', async () => {
    const { s } = await twoClasses()
    const c = await klass(nextYear, 1, ['فقه@1'])
    await confirm('W10 W12', (confirmed) => add(c, [s], { today: '2031-07-10', confirmed }))
    // The year of the old class is over, so its subjects stay completed
    expect(await countingOf(s)).toHaveLength(4)
  })
})

it('a deactivation and a reactivation of the student change no membership and no subject (7.15)', async () => {
  const c = await klass(thisYear, 1, ['فقه@1'])
  const s = await user('STUDENT')
  expect(codes(await add(c, [s]))).toBe('saved')
  const rows = async () => [
    await db.classMembership.findMany({ where: { studentId: s } }), await db.enrollment.findMany({ where: { studentId: s } }),
  ]
  const before = await rows()
  for (const change of [deactivateAccount, reactivateAccount]) {
    expect(await change({ id: admin, ipAddress: null }, s)).toMatchObject({ success: true })
    expect(await rows()).toEqual(before)
  }
})

describe('nothing is saved', () => {
  it('for a class, a student or a subject that is not there', async () => {
    const [c, other] = [await klass(thisYear, 1, ['فقه@1']), await klass(thisYear, 1, ['حديث@1'])]
    const s = await user('STUDENT')
    const refused = async (run: () => Promise<Outcome<unknown>>) =>
      expect(codes(await unchanged(run))).toBe('academics.staleData')
    await refused(() => add({ ...c, id: NOBODY }, [s]))
    await refused(() => add(c, [s, NOBODY]))
    await refused(() => add(c, [s], { offeringIds: other.all }))
    await db.classSubject.updateMany({ where: { classId: c.id }, data: { removedAt: new Date() } })
    await refused(() => add(c, [s]))
  })

  it('when the same request comes twice, or without its audit entry', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const [s, t] = [await user('STUDENT'), await user('STUDENT')]
    expect(codes(await add(c, [s]))).toBe('saved')
    expect(codes(await unchanged(() => add(c, [s])))).toBe('academics.alreadyInClass')
    const input = { classId: c.id, studentIds: [t], offeringIds: c.all, startedOn: TODAY, confirmed: [] }
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => addStudents(ctx, input))
  })
})

describe('addStudentsAction', () => {
  let c: TestClass
  let s: string
  beforeAll(async () => {
    c = await klass(await year(2026), 1, ['فقه@2'])
    s = await user('STUDENT')
  })
  // The real clock runs here, so the date is today
  const valid = () => ({
    classId: c.id, studentIds: [s], offeringIds: c.all, startedOn: new Date().toISOString().slice(0, 10), confirmed: [],
  })
  itIsAnAdminAction(addStudentsAction, valid, [
    { classId: 'x' }, { studentIds: [] }, { studentIds: ['x'] }, { studentIds: Array(101).fill(NOBODY) },
    { offeringIds: Array(21).fill(NOBODY) }, { startedOn: '' }, { startedOn: '0202-01-01' }, { startedOn: '2030-02-30' },
    { confirmed: ['x'] }, { reason: 'x' },
  ])

  it('saves the students and shows them on the page', async () => {
    await logInAs('ADMIN')
    const outcome = await addStudentsAction(valid())
    expect(outcome).toEqual({ success: true, data: { added: [s], refused: [] } })
    expect(refresh).toHaveBeenCalledOnce()
  })
})
