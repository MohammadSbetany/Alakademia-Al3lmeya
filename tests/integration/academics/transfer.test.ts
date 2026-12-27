import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { transferStudentAction } from '@/app/actions/student-record'
import { endMembership, transferStudent } from '@/lib/academics'
import { undoMembership } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, countingOf, enrollmentsOf, entriesOf, failsWithItsAuditEntry, insist, klass, member,
  membershipsOf, saved, unchanged, user, year, type TestClass,
} from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'
const NOVEMBER = '2030-11-10'
const FEBRUARY = '2031-02-10' // Semester 1 ended on January 15

let admin: string
let thisYear: string
let nextYear: string
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
  nextYear = await year(2031)
})

type Options = { offeringIds?: string[]; today?: string; date?: string; confirmed?: string[] }
const transfer = (
  membershipId: string,
  to: Pick<TestClass, 'id'>,
  { offeringIds = [], today = NOVEMBER, date = today, confirmed = [] }: Options = {}
) => transferStudent(at(admin, today), { membershipId, classId: to.id, offeringIds, date, confirmed })

/** Class a is of year 1 and class b of year 2. They share فقه, and تفسير is in both with its own offering */
async function twoClasses(startedOn = START) {
  const a = await klass(thisYear, 1, ['فقه@1', 'تفسير@1', 'حديث@1', 'عقيدة@2'])
  const b = await klass(thisYear, 2, ['فقه@1', 'تفسير@1', 'نحو@1', 'سيرة@2'], { 'فقه@1': a.o['فقه@1'] })
  const s = await user('STUDENT')
  const old = await member(s, a, a.all, startedOn)
  return { a, b, s, old, id: old.id }
}

describe('a transfer (example B)', () => {
  it('moves, ends, links and starts subjects, with one action and one audit entry', async () => {
    const { a, b, s, old } = await twoClasses()
    const offeringIds = [b.o['نحو@1'], b.o['سيرة@2']]
    const { data, entries } = await entriesOf(() => transfer(old.id, b, { offeringIds }))
    const { membershipId } = await saved(Promise.resolve(data)) // 4 old and 3 new subjects are no W1
    expect(await membershipsOf(s)).toEqual([
      `${a.name} MAIN ${START} TRANSFERRED ${NOVEMBER}`, `${b.name} MAIN ${NOVEMBER}`,
    ])
    expect(await enrollmentsOf(s)).toEqual(
      [
        `${b.name} فقه@1 y2:CLASS counts`,
        `${a.name} تفسير@1 y1:CLASS TRANSFERRED ${NOVEMBER}`,
        `${b.name} تفسير@1 y2:CLASS counts linked`,
        `${a.name} حديث@1 y1:CLASS TRANSFERRED ${NOVEMBER}`,
        `${a.name} عقيدة@2 y1:CLASS TRANSFERRED ${NOVEMBER}`,
        `${b.name} نحو@1 y2:CLASS counts`,
        `${b.name} سيرة@2 y2:CLASS counts`,
      ].sort()
    )

    // The attendance of the moved subject belongs to the new class from the transfer date on
    const move = await db.enrollmentMove.findFirstOrThrow({
      where: { enrollmentId: old.enrollments[a.o['فقه@1']] }, include: { action: true },
    })
    expect(move).toMatchObject({
      fromMembershipId: old.id, toMembershipId: membershipId, movedOn: new Date(`${NOVEMBER}T00:00:00Z`),
    })
    expect(move.createdAt).toEqual(move.action.createdAt)
    const moved = await db.enrollment.findUniqueOrThrow({ where: { id: move.enrollmentId } })
    expect(moved.startedOn).toEqual(new Date(`${START}T00:00:00Z`)) // Without a break (13.3)

    const ended = [a.o['تفسير@1'], a.o['حديث@1'], a.o['عقيدة@2']].sort()
    const details = {
      actionId: move.actionId, studentId: s, classId: b.id, membershipId, date: NOVEMBER,
      enrolled: [b.o['تفسير@1'], ...offeringIds], fromClassId: a.id, moved: [a.o['فقه@1']],
      ended: expect.toSatisfy((ids) => `${[...ids].sort()}` === `${ended}`), warnings: [],
    }
    expect(entries).toEqual([{ userId: admin, action: 'class_student_transferred', details }])
  })

  it.each([
    ['2030-12-01', 'W4 W4'],
    ['2031-01-14', 'W4 W4'],
    ['2031-01-15', 'W1 W4 W4 W8'],
    ['2031-01-20', 'W1 W4 W4 W8'],
  ])('is judged on %s when it is recorded in February, and can be undone', async (date, warnings) => {
    const { a, b, s, id } = await twoClasses()
    const before = await countingOf(s)
    const offeringIds = b.all.filter((o) => o !== a.o['فقه@1'])
    await confirm(warnings, (confirmed) => transfer(id, b, { offeringIds, today: FEBRUARY, date, confirmed }))
    const inNewClass = [`${b.name} نحو@1 y2:CLASS counts`, `${b.name} سيرة@2 y2:CLASS counts`]
    const early = [
      `${b.name} فقه@1 y2:CLASS counts`,
      `${a.name} تفسير@1 y1:CLASS TRANSFERRED ${date}`,
      `${b.name} تفسير@1 y2:CLASS counts linked`,
      `${a.name} حديث@1 y1:CLASS TRANSFERRED ${date}`,
    ]
    const completed = [
      `${a.name} فقه@1 y1:CLASS counts`,
      `${a.name} تفسير@1 y1:CLASS counts`,
      `${b.name} تفسير@1 y2:CLASS counts`, // Admin selected it again
      `${a.name} حديث@1 y1:CLASS counts`,
    ]
    expect(await enrollmentsOf(s)).toEqual(
      [
        ...inNewClass, ...(date < '2031-01-15' ? early : completed),
        `${a.name} عقيدة@2 y1:CLASS TRANSFERRED ${date}`,
      ].sort()
    )
    expect(await membershipsOf(s)).toEqual([`${a.name} MAIN ${START} TRANSFERRED ${date}`, `${b.name} MAIN ${date}`])

    await saved(insist((confirmed) => undoMembership(at(admin, FEBRUARY), { membershipId: id, confirmed })))
    expect(await countingOf(s)).toEqual(before)
  })

  it('takes only what is selected and what continues, and leaves subjects with other classes', async () => {
    const { b, s, id } = await twoClasses()
    const other = await klass(thisYear, 3, ['أصول@1'])
    await member(s, other, other.all, START, { kind: 'SUBJECT_ONLY' })
    await saved(transfer(id, b))
    expect(await countingOf(s)).toEqual(
      [
        `${b.name} فقه@1 y2:CLASS counts`, `${b.name} تفسير@1 y2:CLASS counts linked`,
        `${other.name} أصول@1 y3:CLASS counts`,
      ].sort()
    )
    expect(await membershipsOf(s)).toContain(`${other.name} SUBJECT_ONLY ${START}`)
  })
})

describe('warnings', () => {
  it('W1 only when the count rises, and W8 for what is left after the transfer', async () => {
    const { a, b, s, id } = await twoClasses()
    const other = await klass(thisYear, 3, ['تفسير@1'])
    const single = { kind: 'SUBJECT_ONLY' } as const
    await member(s, other, other.all, START, single)
    // 4 subjects in semester 1 before and after
    const offeringIds = [b.o['نحو@1']]
    await confirm('W8', (confirmed) => transfer(id, b, { offeringIds, confirmed }))

    const t = await user('STUDENT')
    const old = await member(t, a, [a.o['فقه@1']], START)
    await member(t, other, other.all, START, single)
    const run = (confirmed: string[] = []) =>
      transfer(old.id, b, { offeringIds: [b.o['نحو@1'], b.o['تفسير@1']], confirmed })
    const seen = await unchanged(run)
    expect(!seen.success && 'warnings' in seen && seen.warnings).toMatchObject([
      {
        student: { id: t },
        warnings: [
          { code: 'W1', params: { count: 4, semester: 'FIRST', subjects: ['تفسير', 'تفسير', 'فقه', 'نحو'] } },
          { code: 'W8', params: { subject: 'تفسير' } },
        ],
      },
    ])
    await confirm('W1 W8', run)
  })

  it('W9, W11 and W12, saved with the entry', async () => {
    const { s, id } = await twoClasses()
    const c = await klass(nextYear, 3, ['فقه@1'])
    await db.user.update({ where: { id: s }, data: { deactivatedAt: new Date() } })
    const { entries } = await entriesOf(() =>
      confirm('W11 W12 W9', (confirmed) => transfer(id, c, { offeringIds: c.all, confirmed }))
    )
    expect(entries).toMatchObject([{ details: { warnings: [{ code: 'W9' }, { code: 'W11' }, { code: 'W12' }] } }])
  })
})

describe('refuses, and saves nothing', () => {
  it.each([
    ['in the future', '2030-11-11'],
    ['before the start of the old membership', '2030-10-04'],
    ['before the academic year', '2030-08-31'],
  ])('a date %s', async (_, date) => {
    const { b, id } = await twoClasses('2030-10-05')
    expect(await unchanged(() => transfer(id, b, { date }))).toEqual({
      success: false, error: 'academics.transferDateInvalid', field: 'date',
    })
  })

  it('an earlier date before the academic year of the new class, but not today', async () => {
    const { id } = await twoClasses()
    const c = await klass(nextYear, 1, [])
    expect(codes(await unchanged(() => transfer(id, c, { today: '2031-07-10', date: '2031-07-09' })))).toBe(
      'academics.transferDateInvalid'
    )
    await confirm('W12', (confirmed) => transfer(id, c, { today: '2031-07-10', confirmed }))
  })

  it('the same class, and a membership that is not the open main one', async () => {
    const { a, b, s, id } = await twoClasses()
    expect(codes(await unchanged(() => transfer(id, a)))).toBe('academics.alreadyInClass')
    const other = await klass(thisYear, 3, ['أصول@1'])
    const single = await member(s, other, other.all, START, { kind: 'SUBJECT_ONLY' })
    const stale = async (membershipId: string, to: Pick<TestClass, 'id'>, offeringIds: string[] = []) =>
      expect(codes(await unchanged(() => transfer(membershipId, to, { offeringIds })))).toBe('academics.staleData')
    await stale(single.id, b)
    await stale(NOBODY, b)
    await stale(id, { id: NOBODY })
    await stale(id, b, other.all)
    const left = { membershipId: id, kind: 'LEFT', reason: 'x', endedOn: NOVEMBER } as const
    await saved(endMembership(at(admin, NOVEMBER), left))
    await stale(id, b)
  })

  it('without its audit entry', async () => {
    const { b, id } = await twoClasses()
    const input = { membershipId: id, classId: b.id, offeringIds: b.all, date: NOVEMBER, confirmed: [] }
    await failsWithItsAuditEntry(at(admin, NOVEMBER), (ctx) => transferStudent(ctx, input))
  })
})

describe('transferStudentAction', () => {
  let membershipId: string
  let to: TestClass
  beforeAll(async () => {
    const y = await year(2026)
    const from = await klass(y, 1, ['فقه@2'])
    to = await klass(y, 1, ['فقه@2'])
    membershipId = (await member(await user('STUDENT'), from, from.all, '2026-09-01')).id
  })
  const valid = () => ({
    membershipId, classId: to.id, offeringIds: to.all, date: new Date().toISOString().slice(0, 10), confirmed: [],
  })
  itIsAnAdminAction(transferStudentAction, valid, [
    { membershipId: 'x' }, { classId: 'x' }, { offeringIds: ['x'] }, { offeringIds: Array(21).fill(NOBODY) },
    { date: '' }, { confirmed: ['x'] }, { studentId: NOBODY },
  ])

  it('saves', async () => {
    await logInAs('ADMIN')
    expect(await transferStudentAction(valid())).toEqual({
      success: true, data: { membershipId: expect.stringMatching(/^[0-9a-f-]{36}$/) },
    })
    expect(refresh).toHaveBeenCalledOnce()
  })
})
