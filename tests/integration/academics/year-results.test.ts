import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordYearResultAction, withdrawYearResultAction } from '@/app/actions/class-students'
import {
  addStudents, endMembership, getStudentClasses, type Outcome,
} from '@/lib/academics'
import { markAddedByMistake, recordYearResult, undoMembership, withdrawYearResult } from '@/lib/academics/placing'
import { enrollmentStatus, leftOutSubjects } from '@/lib/academics/rules'
import { db } from '@/lib/db'
import { loadStudents } from '@/lib/db/queries/academic-state'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, countingOf, enrollmentsOf, entriesOf, failsWithItsAuditEntry, insist, klass, member,
  membershipsOf, saved, subject, tally, unchanged, user, year, type TestClass,
} from './world'

// The rules of this spec alone. The students here have no grades, so every result would also get W53 or W54:
// tests/integration/grades/lists.test.ts has these two with the real grades
vi.mock('@/lib/academics/later-specs', () => ({ resultWarnings: vi.fn(async () => []), placeAfter: vi.fn(async () => {}) }))

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'
const FEBRUARY = '2031-02-10' // Semester 1 ended on January 15
const LAST_DAY = '2031-06-30' // Of semester 2
const JULY = '2031-07-05'
const [FIQH, HADITH] = ['فقه@1', 'حديث@2']

let admin: string
let [thisYear, nextYear] = ['', '']
let c: TestClass
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
  nextYear = await year(2031)
})
beforeEach(async () => {
  c = await klass(thisYear, 1, [FIQH, HADITH])
})

const inClass = async (target = c, startedOn = START, offeringIds = target.all) => {
  const s = await user('STUDENT')
  return { s, ...(await member(s, target, offeringIds, startedOn)) }
}
const record = (ids: string[], result: 'PASSED' | 'STAYED' = 'PASSED', today = JULY, confirmed: string[] = []) =>
  recordYearResult(at(admin, today), { memberships: ids.map((id) => ({ id })), result, confirmed })
const withdraw = (membershipId: string, today = JULY, confirmed: string[] = []) =>
  withdrawYearResult(at(admin, today), { membershipId, confirmed })
const leave = (membershipId: string, today = FEBRUARY) =>
  endMembership(at(admin, today), { membershipId, kind: 'LEFT', reason: 'سفر', endedOn: today })
const rowOf = (id: string) => db.classMembership.findUniqueOrThrow({ where: { id } })
const statusesOf = async (s: string, today: string) => {
  const state = (await loadStudents(db, [s])).get(s)!
  return state.enrollments.map((e) => `${e.offering.subject} ${enrollmentStatus(state, e, today)}`).sort()
}

describe('recordYearResult', () => {
  it.each(['PASSED', 'STAYED'] as const)('%s: one action, one audit entry, and nothing else changes', async (result) => {
    const { s, id } = await inClass()
    const before = await enrollmentsOf(s)
    const { data, entries } = await entriesOf(() => record([id], result))
    expect(data).toEqual({ success: true, data: null })
    const { resultActionId, resultAt } = await rowOf(id)
    expect(entries).toEqual([
      {
        userId: admin, action: 'year_result_recorded',
        details: {
          actionId: resultActionId, studentId: s, classId: c.id, membershipId: id, old: null, new: result, warnings: [],
        },
      },
    ])
    expect(resultAt?.toISOString().slice(0, 10)).toBe(JULY)
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${START} ${result}`])
    expect(await enrollmentsOf(s)).toEqual(before)
    expect((await getStudentClasses(s)).map((row) => row.label)).toEqual([result])
  })

  it('W13 until the last day of semester 2. Then the active subjects are completed', async () => {
    const { s, id } = await inClass()
    expect(await statusesOf(s, FEBRUARY)).toEqual(['حديث ACTIVE', 'فقه COMPLETED'])
    expect(codes(await unchanged(() => record([id], 'PASSED', LAST_DAY)))).toBe('W13')
    const { entries } = await entriesOf(() => confirm('W13', (confirmed) => record([id], 'PASSED', FEBRUARY, confirmed)))
    expect(entries).toMatchObject([{ details: { warnings: [{ code: 'W13', params: {} }] } }])
    expect(await statusesOf(s, FEBRUARY)).toEqual(['حديث COMPLETED', 'فقه COMPLETED'])
    const other = await inClass()
    expect(codes(await record([other.id], 'PASSED', '2031-07-01'))).toBe('saved')
  })

  it('W14: a student who left gets the label, and keeps the end date, the reason and the ended subjects', async () => {
    const { s, id } = await inClass()
    await saved(leave(id))
    const [before, enrollments] = [await rowOf(id), await enrollmentsOf(s)]
    const first = await unchanged(() => record([id], 'STAYED'))
    expect(first).toMatchObject({ warnings: [{ warnings: [{ code: 'W14', params: { label: 'STAYED' } }] }] })
    await confirm('W13 W14', (confirmed) => record([id], 'STAYED', FEBRUARY, confirmed))
    const { endedOn, endKind, endActionId } = before
    expect(await rowOf(id)).toMatchObject({ endedOn, endKind, endActionId, result: 'STAYED' })
    expect(await enrollmentsOf(s)).toEqual(enrollments)
    expect(enrollments).toContain(`${c.name} ${HADITH} y1:CLASS LEFT ${FEBRUARY}`)
    expect((await getStudentClasses(s)).map((row) => row.label)).toEqual(['STAYED'])
  })

  it('changes a result without moving its date. W17 when there is a later class, which stays', async () => {
    const { s, id } = await inClass()
    await saved(record([id]))
    const { resultAt, resultActionId } = await rowOf(id)
    const { entries } = await entriesOf(() => record([id], 'STAYED', '2031-07-10'))
    expect(entries).toMatchObject([{ action: 'year_result_changed', details: { old: 'PASSED', new: 'STAYED' } }])
    const after = await rowOf(id)
    expect(after).toMatchObject({ result: 'STAYED', resultAt })
    expect(after.resultActionId).not.toBe(resultActionId)

    const next = await klass(nextYear, 1, ['نحو@1'])
    const later = await member(s, next, next.all, '2031-09-01')
    const laterRow = await rowOf(later.id)
    const again = await unchanged(() => record([id], 'PASSED', '2031-09-05'))
    expect(again).toMatchObject({ warnings: [{ warnings: [{ code: 'W17', params: { class: next.name } }] }] })
    await confirm('W17', (confirmed) => record([id], 'PASSED', '2031-09-05', confirmed))
    expect(await rowOf(later.id)).toEqual(laterRow)
    // The last class itself, and a later one that was only a mistake
    await confirm('W13', (confirmed) => record([later.id], 'PASSED', '2031-09-06', confirmed))
    expect(codes(await record([later.id], 'STAYED', '2031-09-07'))).toBe('saved')
    await saved(markAddedByMistake(at(admin, '2031-09-08'), { membershipId: later.id, confirmed: [] }))
    expect(codes(await record([id], 'STAYED', '2031-09-08'))).toBe('saved')
  })

  it('the same result again saves nothing, also at the same time', async () => {
    const { s, id } = await inClass()
    expect(tally(await Promise.all([record([id]), record([id]), record([id, id])]))).toEqual({ saved: 3 })
    expect(await db.studentAction.count({ where: { studentId: s, recordedById: admin } })).toBe(1)
    expect(await unchanged(() => record([id]))).toEqual({ success: true, data: null })
  })

  it('several students: one warning each, and one action and audit entry each', async () => {
    const [a, b, left] = [await inClass(), await inClass(), await inClass()]
    await saved(leave(left.id))
    await saved(insist((confirmed) => record([b.id], 'PASSED', FEBRUARY, confirmed))) // Has the result already
    const ids = [a.id, b.id, left.id]
    const first = await unchanged(() => record(ids, 'PASSED', FEBRUARY))
    if (first.success || !('warnings' in first)) throw new Error('no warnings')
    expect(first.warnings.map((g) => [g.student?.id, ...g.warnings.map((w) => w.code)])).toEqual([
      [a.s, 'W13'], [left.s, 'W13', 'W14'],
    ])
    // Only one of the two was confirmed
    const one = [first.warnings[0].fingerprint]
    expect(codes(await unchanged(() => record(ids, 'PASSED', FEBRUARY, one)))).toBe('W13 W13 W14')
    const { entries } = await entriesOf(() => confirm('W13 W13 W14', (confirmed) => record(ids, 'PASSED', FEBRUARY, confirmed)))
    expect(entries).toHaveLength(2)
    // The warning that somebody left is only in the entry of this student
    const details = entries.map((e) => (e as { details: { studentId: string; warnings: { code: string }[] } }).details)
    expect(new Map(details.map((x) => [x.studentId, x.warnings.map((w) => w.code)]))).toEqual(
      new Map([[a.s, ['W13']], [left.s, ['W13', 'W14']]])
    )
    const rows = await Promise.all(ids.map(rowOf))
    expect(rows.map((row) => row.result)).toEqual(['PASSED', 'PASSED', 'PASSED'])
    expect(new Set(rows.map((row) => row.resultActionId)).size).toBe(3)
  })

  it('single subjects: only when all of them are completed, and then without W13', async () => {
    const single = async (names: string[]) => {
      const s = await user('STUDENT')
      return member(s, c, names.map((name) => c.o[name]), START, { kind: 'SUBJECT_ONLY', source: 'ADMIN' })
    }
    const [completed, active, both] = [await single([FIQH]), await single([HADITH]), await single([FIQH, HADITH])]
    for (const { id } of [active, both]) {
      expect(codes(await unchanged(() => record([id], 'PASSED', FEBRUARY)))).toBe('academics.staleData')
    }
    expect(codes(await record([completed.id], 'PASSED', FEBRUARY))).toBe('saved')
    expect(codes(await record([completed.id], 'STAYED', FEBRUARY))).toBe('saved')
    expect(codes(await record([active.id, both.id]))).toBe('saved') // After semester 2
    // All subjects ended early
    const gone = await single([HADITH])
    await saved(leave(gone.id))
    expect(codes(await unchanged(() => record([gone.id])))).toBe('academics.staleData')
  })

  it('refuses a mistake and an unknown membership, and then saves none of them', async () => {
    const [a, mistake] = [await inClass(), await inClass()]
    await saved(markAddedByMistake(at(admin, JULY), { membershipId: mistake.id, confirmed: [] }))
    for (const wrong of [mistake.id, NOBODY]) {
      expect(codes(await unchanged(() => record([a.id, wrong])))).toBe('academics.staleData')
    }
  })

  it('as an automatic change: goes on with W13, and stops for W14 and W17', async () => {
    const [a, left] = [await inClass(), await inClass()]
    await saved(leave(left.id))
    const automatic = (id: string, result: 'PASSED' | 'STAYED' = 'PASSED') =>
      recordYearResult(at('automatic', FEBRUARY), { memberships: [{ id }], result, confirmed: [] })
    const { data, entries } = await entriesOf(() => automatic(a.id))
    expect(codes(data)).toBe('saved')
    expect(entries).toMatchObject([{ userId: null, details: { automatic: true, warnings: [{ code: 'W13' }] } }])
    expect(codes(await unchanged(() => automatic(left.id)))).toBe('W13 W14')
    const next = await klass(nextYear, 2, ['نحو@1'])
    await member(a.s, next, next.all, '2031-09-01')
    expect(codes(await unchanged(() => automatic(a.id, 'STAYED')))).toBe('W17')
  })

  it('saves nothing without its audit entry', async () => {
    const { id } = await inClass()
    await failsWithItsAuditEntry(at(admin, JULY), (ctx) =>
      recordYearResult(ctx, { memberships: [{ id }], result: 'PASSED', confirmed: [] })
    )
  })
})

describe('withdrawYearResult', () => {
  it('opens the membership again, with its active subjects', async () => {
    const { s, id } = await inClass(c, START, [c.o[FIQH]])
    await saved(insist((confirmed) => record([id], 'PASSED', FEBRUARY, confirmed)))
    const { openedAt } = await rowOf(id)
    const { data, entries } = await entriesOf(() => withdraw(id, FEBRUARY))
    expect(data).toEqual({ success: true, data: null })
    const details = { studentId: s, classId: c.id, membershipId: id, old: 'PASSED', warnings: [] }
    expect(entries).toEqual([
      { userId: admin, action: 'year_result_withdrawn', details: { ...details, actionId: expect.any(String) } },
    ])
    const row = await rowOf(id)
    expect(row).toMatchObject({ result: null, resultAt: null, resultActionId: null })
    expect(row.openedAt > openedAt).toBe(true)
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${START}`])
    expect(leftOutSubjects((await loadStudents(db, [s])).get(s)!).map((x) => x.subject)).toEqual(['حديث'])
    expect(codes(await unchanged(() => withdraw(id, FEBRUARY)))).toBe('academics.staleData')
  })

  it('W10 and W55: closes the newer class, and takes a shared subject along', async () => {
    const { s, id } = await inClass()
    await saved(insist((confirmed) => record([id], 'PASSED', FEBRUARY, confirmed)))
    const b = await klass(thisYear, 2, ['نحو@1', 'نحو@2', 'صرف@2'])
    // The first class got the subject after its result
    const added = { classId: c.id, offeringId: b.o['نحو@2'], subjectId: await subject('نحو'), semester: 'SECOND' } as const
    await db.classSubject.create({ data: added })
    const newer = await member(s, b, b.all, '2031-02-11')
    const { entries } = await entriesOf(() => confirm('W10 W55', (confirmed) => withdraw(id, '2031-02-20', confirmed)))
    expect(await membershipsOf(s)).toEqual([
      `${c.name} MAIN ${START}`, `${b.name} MAIN 2031-02-11 TRANSFERRED 2031-02-20`,
    ])
    expect(await enrollmentsOf(s)).toEqual(
      [
        `${c.name} ${FIQH} y1:CLASS counts`, `${c.name} ${HADITH} y1:CLASS counts`,
        `${c.name} نحو@2 y1:CLASS counts`, // Moved, and counts for the year of this class now
        `${b.name} نحو@1 y2:CLASS counts`, // Completed there
        `${b.name} صرف@2 y2:CLASS TRANSFERRED 2031-02-20`,
      ].sort()
    )
    // The entries of one change come in any order
    expect(entries.find((e) => (e as { action: string }).action === 'year_result_withdrawn')).toMatchObject({
      details: {
        warnings: [
          { code: 'W10', params: { class: b.name } },
          { code: 'W55', params: { class: b.name, from: '2031-02-11', to: '2031-02-19' } },
        ],
      },
    })
    expect(entries.find((e) => (e as { action: string }).action === 'class_student_transferred')).toMatchObject({
      details: { fromClassId: b.id, classId: c.id, moved: [b.o['نحو@2']], ended: [b.o['صرف@2']], enrolled: [] },
    })
    expect(entries).toHaveLength(2)
    expect(codes(await undoMembership(at(admin, '2031-02-21'), { membershipId: newer.id, confirmed: [] }))).toBe('W10 W55')
  })

  it('W9 and W11, and an open membership in the same class', async () => {
    const third = await klass(thisYear, 3, [HADITH])
    const { s, id } = await inClass(third)
    await saved(record([id]))
    await db.user.update({ where: { id: s }, data: { deactivatedAt: new Date() } })
    await confirm('W11 W9', (confirmed) => withdraw(id, JULY, confirmed))

    const other = await inClass()
    await saved(record([other.id]))
    await member(other.s, c, [], '2031-07-01')
    expect(codes(await unchanged(() => withdraw(other.id)))).toBe('academics.alreadyInClass')
  })

  it('a student who left before is "left" again, and a newer class stays', async () => {
    const { s, id } = await inClass()
    await saved(leave(id))
    const [before, enrollments] = [await rowOf(id), await enrollmentsOf(s)]
    await saved(insist((confirmed) => record([id], 'PASSED', FEBRUARY, confirmed)))
    const b = await klass(thisYear, 1, [])
    await member(s, b, [], '2031-02-11')
    expect(codes(await withdraw(id, '2031-02-12'))).toBe('saved')
    expect(await rowOf(id)).toEqual({ ...before, updatedAt: expect.any(Date) })
    expect(await enrollmentsOf(s)).toEqual(enrollments)
    expect((await membershipsOf(s)).at(-1)).toBe(`${b.name} MAIN 2031-02-11`)
  })

  it('refuses a membership without a result, a mistake on top of it, and an unknown one', async () => {
    const [open, marked] = [await inClass(), await inClass()]
    await saved(record([marked.id]))
    await saved(markAddedByMistake(at(admin, JULY), { membershipId: marked.id, confirmed: [] }))
    for (const id of [open.id, marked.id, NOBODY]) {
      expect(codes(await unchanged(() => withdraw(id)))).toBe('academics.staleData')
    }
  })

  it('two requests at the same time: one withdraws. And with a new class at the same time: one main class', async () => {
    const { s, id } = await inClass()
    await saved(record([id]))
    expect(tally(await Promise.all([withdraw(id), withdraw(id)]))).toEqual({ saved: 1, 'academics.staleData': 1 })
    await saved(record([id]))
    const b = await klass(thisYear, 1, [])
    const add = { classId: b.id, studentIds: [s], offeringIds: [], startedOn: JULY, confirmed: [] }
    await Promise.all([withdraw(id), addStudents(at(admin, JULY), add)])
    const open = await db.classMembership.count({
      where: { studentId: s, kind: 'MAIN', endedOn: null, result: null, mistakeActionId: null },
    })
    expect(open).toBe(1)
  })

  it('saves nothing without its audit entry', async () => {
    const { id } = await inClass()
    await saved(record([id]))
    await failsWithItsAuditEntry(at(admin, JULY), (ctx) => withdrawYearResult(ctx, { membershipId: id, confirmed: [] }))
  })
})

describe('an old page (20.13)', () => {
  type Shown = 'PASSED' | 'STAYED' | null
  const recordShown = (result: 'PASSED' | 'STAYED', ...memberships: { id: string; shown: Shown }[]) =>
    recordYearResult(at(admin, JULY), { memberships, result, confirmed: [] })
  const withdrawShown = (membershipId: string, shown: 'PASSED' | 'STAYED') =>
    withdrawYearResult(at(admin, JULY), { membershipId, shown, confirmed: [] })

  it('does not replace a result that another admin recorded, for none of the students', async () => {
    const [a, b] = [await inClass(), await inClass()]
    expect(codes(await recordShown('PASSED', { id: a.id, shown: null }))).toBe('saved')
    const both = () => recordShown('STAYED', { id: b.id, shown: null }, { id: a.id, shown: null })
    expect(codes(await unchanged(both))).toBe('academics.staleData')
    // The new page shows it, and then it can be changed
    expect(codes(await recordShown('STAYED', { id: a.id, shown: 'PASSED' }, { id: b.id, shown: null }))).toBe('saved')
    // The result was withdrawn since
    await saved(withdraw(a.id))
    expect(codes(await unchanged(() => recordShown('PASSED', { id: a.id, shown: 'STAYED' })))).toBe('academics.staleData')
  })

  it('two admins at the same time: the second one is told', async () => {
    const { id } = await inClass()
    const answers = [recordShown('PASSED', { id, shown: null }), recordShown('STAYED', { id, shown: null })]
    expect(tally(await Promise.all(answers))).toEqual({ saved: 1, 'academics.staleData': 1 })
  })

  it('does not withdraw another result. The same request twice is saved', async () => {
    const { id } = await inClass()
    const send = () => recordShown('PASSED', { id, shown: null })
    expect(tally(await Promise.all([send(), send()]))).toEqual({ saved: 2 })
    expect(codes(await unchanged(() => withdrawShown(id, 'STAYED')))).toBe('academics.staleData')
    expect(tally(await Promise.all([withdrawShown(id, 'PASSED'), withdrawShown(id, 'PASSED')]))).toEqual({ saved: 2 })
    expect(await db.auditLog.count({ where: { action: 'year_result_withdrawn', details: { path: ['membershipId'], equals: id } } })).toBe(1)
  })
})

it('all orders of leaving, result, mistake, withdrawal and undo', async () => {
  type Flags = { left: boolean; result: boolean; mistake: boolean }
  const steps: Record<string, { run: (id: string) => Promise<Outcome<unknown>>; next: (f: Flags) => Flags | null }> = {
    leave: {
      run: (id) => leave(id),
      next: (f) => (f.left || f.result || f.mistake ? null : { ...f, left: true }),
    },
    result: {
      run: (id) => insist((confirmed) => record([id], 'PASSED', FEBRUARY, confirmed)),
      next: (f) => (f.mistake ? null : { ...f, result: true }),
    },
    mistake: {
      run: (id) => markAddedByMistake(at(admin, FEBRUARY), { membershipId: id, confirmed: [] }),
      next: (f) => (f.mistake ? null : { ...f, mistake: true }),
    },
    withdraw: {
      run: (id) => insist((confirmed) => withdraw(id, FEBRUARY, confirmed)),
      next: (f) => (f.result && !f.mistake ? { ...f, result: false } : null),
    },
    undo: {
      run: (id) => insist((confirmed) => undoMembership(at(admin, FEBRUARY), { membershipId: id, confirmed })),
      next: (f) => (f.mistake ? { ...f, mistake: false } : f.left ? { ...f, left: false } : null),
    },
  }
  const orders = (names: string[]): string[][] =>
    names.length === 0 ? [[]] : names.flatMap((name) => orders(names.filter((x) => x !== name)).map((o) => [name, ...o]))

  for (const order of orders(Object.keys(steps))) {
    const { s, id } = await inClass()
    let flags: Flags = { left: false, result: false, mistake: false }
    // Twice, so each step also comes after each other one with more behind it
    for (const name of [...order, ...order]) {
      const next = steps[name].next(flags)
      const outcome = await steps[name].run(id)
      const at = `${order.join(' ')}: ${name}`
      expect([at, codes(outcome)]).toEqual([at, next ? 'saved' : 'academics.staleData'])
      flags = next ?? flags
      const row = await rowOf(id)
      const now = { left: !!row.endedOn, result: !!row.result, mistake: !!row.mistakeActionId }
      expect([at, now]).toEqual([at, flags])
      // Semester 1 was completed before. The subject of semester 2 ends with the leaving
      const counting = [
        ...(flags.mistake ? [] : [`${c.name} ${FIQH} y1:CLASS counts`]),
        ...(flags.mistake || flags.left ? [] : [`${c.name} ${HADITH} y1:CLASS counts`]),
      ]
      expect([at, await countingOf(s)]).toEqual([at, counting.sort()])
    }
  }
}, 180_000)

describe('Server Actions', () => {
  describe('recordYearResultAction', () => {
    const valid = () => ({ memberships: [{ id: NOBODY, shown: null }], result: 'PASSED', confirmed: [] })
    itIsAnAdminAction(recordYearResultAction, valid, [
      { memberships: [] }, { memberships: [NOBODY] }, { memberships: [{ id: 'x', shown: null }] },
      { memberships: [{ id: NOBODY }] }, { memberships: [{ id: NOBODY, shown: 'LEFT' }] }, { result: 'LEFT' }, { result: null },
      { confirmed: undefined }, { automatic: true },
    ])
  })
  describe('withdrawYearResultAction', () => {
    itIsAnAdminAction(withdrawYearResultAction, () => ({ membershipId: NOBODY, shown: 'PASSED', confirmed: [] }), [
      { membershipId: 'x' }, { shown: null }, { shown: undefined }, { confirmed: ['x'] },
    ])
  })

  it('save and refresh the page', async () => {
    await logInAs('ADMIN')
    const { s, id } = await inClass()
    const run = (confirmed: string[]) => recordYearResultAction({ memberships: [{ id, shown: null }], result: 'STAYED', confirmed })
    expect(codes(await insist(run))).toBe('saved')
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${START} STAYED`])
    expect(codes(await insist((confirmed) => withdrawYearResultAction({ membershipId: id, shown: 'STAYED', confirmed })))).toBe('saved')
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${START}`])
    expect(refresh).toHaveBeenCalled()
  })
})
