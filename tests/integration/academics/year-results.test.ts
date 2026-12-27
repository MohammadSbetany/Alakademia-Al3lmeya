import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { recordYearResultAction } from '@/app/actions/class-students'
import {
  endMembership, getStudentClasses, markAddedByMistake, recordYearResult,
} from '@/lib/academics'
import { enrollmentStatus } from '@/lib/academics/rules'
import { db } from '@/lib/db'
import { loadStudents } from '@/lib/db/queries/academic-state'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, enrollmentsOf, entriesOf, failsWithItsAuditEntry, insist, klass, member,
  membershipsOf, saved, tally, unchanged, user, year, type TestClass,
} from './world'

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
  recordYearResult(at(admin, today), { membershipIds: ids, result, confirmed })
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
    expect(new Set(entries.map((e) => (e as { details: { studentId: string } }).details.studentId))).toEqual(
      new Set([a.s, left.s])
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
      recordYearResult(at('automatic', FEBRUARY), { membershipIds: [id], result, confirmed: [] })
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
      recordYearResult(ctx, { membershipIds: [id], result: 'PASSED', confirmed: [] })
    )
  })
})

describe('Server Actions', () => {
  describe('recordYearResultAction', () => {
    const valid = () => ({ membershipIds: [NOBODY], result: 'PASSED', confirmed: [] })
    itIsAnAdminAction(recordYearResultAction, valid, [
      { membershipIds: [] }, { membershipIds: ['x'] }, { membershipIds: NOBODY }, { result: 'LEFT' }, { result: null },
      { confirmed: undefined }, { automatic: true },
    ])
  })
  it('save and refresh the page', async () => {
    await logInAs('ADMIN')
    const { s, id } = await inClass()
    const run = (confirmed: string[]) => recordYearResultAction({ membershipIds: [id], result: 'STAYED', confirmed })
    expect(codes(await insist(run))).toBe('saved')
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${START} STAYED`])
    expect(refresh).toHaveBeenCalled()
  })
})
