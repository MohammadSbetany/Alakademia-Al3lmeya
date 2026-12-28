import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { placeStudentAction, placeStudentsAction } from '@/app/actions/student-record'
import {
  getStudentClasses, placeStudent, placeStudents, waitingReasons, type Placement,
} from '@/lib/academics'
import { markAddedByMistake, recordRecitation, recordYearResult, setNextClass, withdrawYearResult } from '@/lib/academics/placing'
import { leftOutSubjects } from '@/lib/academics/rules'
import { db } from '@/lib/db'
import { countWaiting, findWaiting } from '@/lib/db/queries/academic-lists'
import { loadClasses, loadStudents } from '@/lib/db/queries/academic-state'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, countingOf, enrollmentsOf, entriesOf, failsWithItsAuditEntry, inAnyOrder, insist, klass,
  member, membershipsOf, saved, tally, unchanged, user, year, type TestClass,
} from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'
const JULY = '2031-07-05'
const SEPTEMBER = '2031-09-05'

let admin: string
let [thisYear, nextYear, thirdYear] = ['', '', '']
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
  nextYear = await year(2031)
  thirdYear = await year(2032)
})

type Result = 'PASSED' | 'STAYED'
const give = (membershipId: string, result: Result, today = JULY) =>
  // The students have no grades, so admin confirms W53 or W54 (spec 8)
  saved(insist((confirmed) => recordYearResult(at(admin, today), { memberships: [{ id: membershipId }], result, confirmed })))

/** A student who finished this class, with all its subjects or only some of them */
const finished = async (from: TestClass, result: Result = 'PASSED', offeringIds = from.all) => {
  const s = await user('STUDENT')
  const { id } = await member(s, from, offeringIds, START)
  await give(id, result)
  return { s, id }
}
type Options = Partial<Omit<Placement, 'membershipId' | 'classId'>> & { today?: string; confirmed?: string[] }
const place = (membershipId: string, to: { id: string; all: string[] }, options: Options = {}) => {
  const { today = SEPTEMBER, offeringIds = to.all, singles = [], confirmed = [] } = options
  return placeStudent(at(admin, today), { membershipId, classId: to.id, offeringIds, singles, confirmed })
}
const stateOf = async (s: string) => (await loadStudents(db, [s])).get(s)!

describe('placeStudent', () => {
  it('saves one action and one audit entry. The old class stays as it was', async () => {
    const [a, b] = [await klass(thisYear, 1, ['فقه@1', 'حديث@2']), await klass(nextYear, 2, ['نحو@1', 'صرف@2'])]
    const { s, id } = await finished(a)
    const before = await db.classMembership.findUniqueOrThrow({ where: { id } })
    const { data, entries } = await entriesOf(() => saved(place(id, b)))
    const row = await db.classMembership.findUniqueOrThrow({ where: { id: data.membershipId } })
    expect(entries).toEqual([
      {
        userId: admin, action: 'class_student_added',
        details: {
          actionId: row.startActionId, studentId: s, classId: b.id, membershipId: row.id, date: SEPTEMBER,
          enrolled: b.all, warnings: [],
        },
      },
    ])
    expect(await membershipsOf(s)).toEqual([`${a.name} MAIN ${START} PASSED`, `${b.name} MAIN ${SEPTEMBER}`])
    expect(await enrollmentsOf(s)).toEqual(
      [
        `${a.name} فقه@1 y1:CLASS counts`, `${a.name} حديث@2 y1:CLASS counts`,
        `${b.name} نحو@1 y2:CLASS counts`, `${b.name} صرف@2 y2:CLASS counts`,
      ].sort()
    )
    expect(await db.classMembership.findUniqueOrThrow({ where: { id } })).toEqual(before)
    expect((await getStudentClasses(s)).map((c) => c.label).sort()).toEqual(['CURRENT', 'PASSED'])
  })

  it('example A: repeats a year, and takes a left-out subject two years later', async () => {
    const names = ['فقه@1', 'تفسير@1', 'حديث@2']
    const [a, b] = [await klass(thisYear, 1, names), await klass(nextYear, 1, names)]
    const [c, d] = [await klass(thirdYear, 2, ['نحو@1', 'صرف@1', 'سيرة@2']), await klass(thirdYear, 1, ['تفسير@1'])]
    const { s, id } = await finished(a, 'STAYED', [a.o['فقه@1'], a.o['حديث@2']])
    const second = await saved(place(id, b, { offeringIds: [b.o['فقه@1']] }))
    const leftOut = async () => leftOutSubjects(await stateOf(s)).map((x) => [x.subject, x.studyYear, x.className])
    expect(await leftOut()).toEqual([['تفسير', 1, a.name]])

    await give(second.membershipId, 'PASSED', '2032-07-05')
    const singles = [{ classId: d.id, offeringId: d.o['تفسير@1'] }]
    await saved(place(second.membershipId, c, { singles, today: '2032-09-05' }))
    expect(await countingOf(s)).toEqual(
      [
        `${a.name} فقه@1 y1:CLASS counts`, `${a.name} حديث@2 y1:CLASS counts`, `${b.name} فقه@1 y1:REPEAT counts`,
        `${c.name} نحو@1 y2:CLASS counts`, `${c.name} صرف@1 y2:CLASS counts`, `${c.name} سيرة@2 y2:CLASS counts`,
        `${d.name} تفسير@1 y1:LEFT_OUT counts`,
      ].sort()
    )
    expect(await leftOut()).toEqual([])
    const labels = Object.fromEntries((await getStudentClasses(s)).map((x) => [x.name, x.label]))
    expect(labels).toMatchObject({ [a.name]: 'STAYED', [b.name]: 'PASSED', [c.name]: 'CURRENT' })
  })

  it('the same study year again with all, some and none of the subjects. What was completed is never left out', async () => {
    const names = ['فقه@1', 'حديث@2']
    const [a, b] = [await klass(thisYear, 1, names), await klass(nextYear, 1, names)]
    for (const again of [b.all, [b.o['فقه@1']], []]) {
      const { s, id } = await finished(a, 'STAYED')
      await saved(place(id, b, { offeringIds: again }))
      const counting = await countingOf(s)
      expect(counting.filter((text) => text.startsWith(`${a.name} `))).toHaveLength(2)
      expect(counting.filter((text) => text.includes('y1:REPEAT'))).toHaveLength(again.length)
      expect(leftOutSubjects(await stateOf(s))).toEqual([])
    }
  })

  it('repeats a subject with another class beside the new subjects (15.7)', async () => {
    const [a, b] = [await klass(thisYear, 1, ['فقه@1']), await klass(nextYear, 2, ['نحو@1'])]
    const first = await klass(nextYear, 1, ['فقه@1'])
    const { s, id } = await finished(a)
    await saved(place(id, b, { singles: [{ classId: first.id, offeringId: first.o['فقه@1'] }] }))
    expect(await membershipsOf(s)).toEqual(
      expect.arrayContaining([`${b.name} MAIN ${SEPTEMBER}`, `${first.name} SUBJECT_ONLY ${SEPTEMBER}`])
    )
    expect(await countingOf(s)).toContain(`${first.name} فقه@1 y1:REPEAT counts`)
    expect(await db.studentAction.count({ where: { studentId: s, recordedById: admin } })).toBe(2) // Result and placement
  })

  it('an error in one single subject saves nothing', async () => {
    const [a, b] = [await klass(thisYear, 1, []), await klass(nextYear, 2, ['نحو@1'])]
    const other = await klass(nextYear, 3, ['منطق@1', 'أصول@2'])
    const { id } = await finished(a)
    const good = { classId: other.id, offeringId: other.o['منطق@1'], countedStudyYear: 3 as const }
    const wrong = { ...good, offeringId: other.o['أصول@2'] }
    const errors: [object, string][] = [
      [{ classId: null }, 'academics.classRequired'],
      [{ classId: NOBODY }, 'academics.classRequired'],
      [{ classId: b.id }, 'academics.classRequired'], // Not a subject of this class
      [{ countedStudyYear: undefined }, 'academics.studyYearRequired'],
      [good, 'academics.alreadyInOffering'], // Twice
    ]
    for (const [change, error] of errors) {
      const singles = [good, { ...wrong, ...change }]
      expect([change, codes(await unchanged(() => place(id, b, { singles })))]).toEqual([change, error])
    }
    // The class lost the subject while the page was open
    await db.classSubject.updateMany({ where: { offeringId: wrong.offeringId }, data: { removedAt: new Date(`${SEPTEMBER}T00:00:00Z`) } })
    expect(codes(await unchanged(() => place(id, b, { singles: [good, wrong] })))).toBe('academics.classRequired')
    expect(codes(await place(id, b, { singles: [good] }))).toBe('saved')
  })

  it('W15: a class that does not follow from the result', async () => {
    const a = await klass(thisYear, 2, [])
    const [same, next, early] = [await klass(nextYear, 2, []), await klass(nextYear, 3, []), await klass(thisYear, 3, [])]
    const [passed, stayed] = [await finished(a), await finished(a, 'STAYED')]
    const recitation = { id: crypto.randomUUID(), studentId: passed.s, result: 'PASSED', recitedOn: START } as const
    await saved(recordRecitation(at(admin, JULY), recitation))
    const first = await unchanged(() => place(passed.id, same))
    expect(first).toMatchObject({ warnings: [{ student: { id: passed.s }, warnings: [{ code: 'W15', params: { studyYear: 3 } }] }] })
    const again = await unchanged(() => place(stayed.id, { ...next, all: [] }))
    expect(again).toMatchObject({ warnings: [{ warnings: [{ code: 'W11' }, { code: 'W15', params: { studyYear: 2 } }] }] })
    // The right study year, but not in a later year. Both classes have the same days
    expect(codes(await unchanged(() => place(passed.id, early, { today: '2031-07-06' })))).toBe('W15')
    const { entries } = await entriesOf(() => confirm('W15', (confirmed) => place(passed.id, same, { confirmed })))
    expect(entries).toMatchObject([{ details: { warnings: [{ code: 'W15', params: { studyYear: 3 } }] } }])
  })

  it('W1, W4, W8 and W18 for the chosen subjects', async () => {
    const [a, b] = [await klass(thisYear, 1, ['فقه@1']), await klass(nextYear, 2, ['نحو@1', 'صرف@1', 'سيرة@1', 'منطق@2'])]
    const other = await klass(nextYear, 1, ['نحو@1', 'فقه@1'])
    const { s, id } = await finished(a)
    const single = (key: string, countedStudyYear?: 1 | 2) => ({ classId: other.id, offeringId: other.o[key], countedStudyYear })
    const seen: [string, Options][] = [
      ['W1', { singles: [single('فقه@1')] }],
      ['W1 W8', { singles: [single('نحو@1', 1)] }],
      ['W18', { offeringIds: [], singles: [single('فقه@1', 2)] }],
      ['W4 W4 W4', { today: '2032-02-10' }], // Semester 1 is over
    ]
    for (const [expected, options] of seen) {
      expect(codes(await unchanged(() => place(id, b, options)))).toBe(expected)
    }
    await confirm('W18', (confirmed) => place(id, b, { offeringIds: [], singles: [single('فقه@1', 2)], confirmed }))
    expect(await countingOf(s)).toContain(`${other.name} فقه@1 y2:ADMIN counts`)
  })

  it('W9 for a deactivated student, and W11 without the year 3 recitation', async () => {
    const [a, b] = [await klass(thisYear, 2, []), await klass(nextYear, 3, [])]
    const { s, id } = await finished(a)
    await db.user.update({ where: { id: s }, data: { deactivatedAt: new Date() } })
    await confirm('W11 W9', (confirmed) => place(id, b, { confirmed }))
  })

  it('W10: closes an open class that is older, and W55 for the same days', async () => {
    const [a, b] = [await klass(thisYear, 1, ['فقه@1']), await klass(nextYear, 2, [])]
    const { s, id } = await finished(a)
    // Two main classes: the older one was opened again later, for example after a corrected leaving
    const open = await klass(nextYear, 1, ['نحو@1'])
    const old = await member(s, open, open.all, '2031-09-01')
    await db.classMembership.update({ where: { id: old.id }, data: { openedAt: new Date('2030-08-01') } })
    await confirm('W10', (confirmed) => place(id, b, { confirmed }))
    expect(await membershipsOf(s)).toContain(`${open.name} MAIN 2031-09-01 TRANSFERRED ${SEPTEMBER}`)

    const left = await finished(a)
    await member(left.s, open, [], '2031-09-01', { leftOn: '2031-10-10' })
    await db.classMembership.updateMany({ where: { studentId: left.s, classId: open.id }, data: { openedAt: new Date('2030-08-01') } })
    expect(codes(await unchanged(() => place(left.id, b)))).toBe('W55')
  })

  it('refuses a membership that does not wait, the same class, and unknown IDs', async () => {
    const [a, b] = [await klass(thisYear, 1, ['فقه@1']), await klass(nextYear, 2, ['نحو@1'])]
    const [year4, open] = [await klass(thisYear, 4, []), await user('STUDENT')]
    const withoutResult = await member(open, a, [], START)
    const [done, mistake, placed, single] = [await finished(year4), await finished(a), await finished(a), await user('STUDENT')]
    await saved(markAddedByMistake(at(admin, JULY), { membershipId: mistake.id, confirmed: [] }))
    await saved(place(placed.id, b))
    const subjectOnly = await member(single, a, a.all, START, { kind: 'SUBJECT_ONLY', source: 'ADMIN' })
    await give(subjectOnly.id, 'PASSED')
    for (const id of [withoutResult.id, done.id, mistake.id, placed.id, subjectOnly.id, NOBODY]) {
      expect(codes(await unchanged(() => place(id, b)))).toBe('academics.staleData')
    }
    const { id } = await finished(a)
    expect(codes(await unchanged(() => place(id, { id: NOBODY, all: [] })))).toBe('academics.staleData')
    expect(codes(await unchanged(() => place(id, { ...b, all: a.all })))).toBe('academics.staleData')
    expect(codes(await place((await finished(year4, 'STAYED')).id, await klass(nextYear, 4, [])))).toBe('saved')
  })

  it('two placements at the same time: one main class. And with a withdrawal: never two', async () => {
    const [a, b, c] = [await klass(thisYear, 1, []), await klass(nextYear, 2, ['نحو@1']), await klass(nextYear, 2, [])]
    const { s, id } = await finished(a)
    const answers = await Promise.all([place(id, b), place(id, b), place(id, c)])
    expect(tally(answers)).toEqual({ saved: 1, 'academics.staleData': 2 })
    expect(await membershipsOf(s)).toHaveLength(2)

    const other = await finished(a)
    await Promise.all([
      place(other.id, b),
      insist((confirmed) => withdrawYearResult(at(admin, SEPTEMBER), { membershipId: other.id, confirmed })),
    ])
    const open = { studentId: other.s, kind: 'MAIN', endedOn: null, result: null, mistakeActionId: null } as const
    expect(await db.classMembership.count({ where: open })).toBe(1)
  })

  it('saves nothing without its audit entry', async () => {
    const [a, b] = [await klass(thisYear, 1, []), await klass(nextYear, 2, ['نحو@1'])]
    const { id } = await finished(a)
    await failsWithItsAuditEntry(at(admin, SEPTEMBER), (ctx) =>
      placeStudent(ctx, { membershipId: id, classId: b.id, offeringIds: b.all, singles: [], confirmed: [] })
    )
  })
})

describe('placeStudents', () => {
  const placeAll = (membershipIds: string[], to: { id: string }, confirmed: string[] = [], today = SEPTEMBER) =>
    placeStudents(at(admin, today), { membershipIds, classId: to.id, confirmed })

  it('gives each student all subjects. Someone who took one of them before is refused, and named', async () => {
    const [a, b] = [await klass(thisYear, 1, ['فقه@1', 'حديث@2']), await klass(nextYear, 2, ['نحو@1', 'صرف@2'])]
    const [first, second, took] = [await finished(a), await finished(a), await finished(a)]
    const early = await klass(thisYear, 3, ['نحو@2'])
    await member(took.s, early, early.all, START, { kind: 'SUBJECT_ONLY', source: 'ADMIN' })
    const ids = [first.id, second.id, took.id, first.id]
    const { data, entries } = await entriesOf(() => saved(placeAll(ids, b)))
    const { fullName } = await db.user.findUniqueOrThrow({ where: { id: took.s } })
    expect(data).toEqual({ refused: [{ studentId: took.s, name: fullName, error: 'academics.needsOwnPlacement' }] })
    expect(entries).toHaveLength(2)
    for (const { s } of [first, second]) {
      expect(await membershipsOf(s)).toEqual([`${a.name} MAIN ${START} PASSED`, `${b.name} MAIN ${SEPTEMBER}`])
      expect((await countingOf(s)).filter((text) => text.startsWith(`${b.name} `))).toHaveLength(2)
      expect(entries).toContainEqual({
        userId: admin, action: 'class_student_added',
        details: expect.objectContaining({ studentId: s, enrolled: inAnyOrder(b.all), warnings: [] }),
      })
    }
    expect(await membershipsOf(took.s)).toHaveLength(2)
    expect(codes(await unchanged(() => placeAll([took.id], b)))).toBe('academics.needsOwnPlacement')
  })

  it('repeating a year is a decision for each student. A subject that ended early was not taken', async () => {
    const [a, b] = [await klass(thisYear, 1, ['فقه@1']), await klass(nextYear, 1, ['فقه@1'])]
    const [repeats, left] = [await finished(a, 'STAYED'), await user('STUDENT')]
    const old = await member(left, a, a.all, START, { leftOn: '2030-10-01' })
    await saved(insist((confirmed) => recordYearResult(at(admin, JULY), { memberships: [{ id: old.id }], result: 'STAYED', confirmed })))
    expect((await saved(placeAll([repeats.id, old.id], b))).refused).toMatchObject([{ studentId: repeats.s }])
    expect(await countingOf(left)).toEqual([`${b.name} فقه@1 y1:CLASS counts`])
  })

  it('shows W4 once, and the other warnings for each student', async () => {
    const [a, b] = [await klass(thisYear, 1, []), await klass(nextYear, 2, ['نحو@1', 'صرف@2'])]
    const [first, second] = [await finished(a), await finished(a, 'STAYED')]
    await db.user.update({ where: { id: first.s }, data: { deactivatedAt: new Date() } })
    const run = (confirmed: string[]) => placeAll([first.id, second.id], b, confirmed, '2032-02-10')
    const outcome = await unchanged(() => run([]))
    if (outcome.success || !('warnings' in outcome)) throw new Error('no warnings')
    expect(outcome.warnings.map((g) => [g.student?.id, ...g.warnings.map((w) => w.code)])).toEqual([
      [undefined, 'W4'], [first.s, 'W9'], [second.s, 'W15'],
    ])
    await confirm('W15 W4 W9', run)
  })

  it('saves nobody when one of them does not wait any more, also at the same time', async () => {
    const [a, b] = [await klass(thisYear, 1, []), await klass(nextYear, 2, ['نحو@1'])]
    const all = [await finished(a), await finished(a), await finished(a)]
    const ids = all.map((x) => x.id)
    for (const [wrong, to] of [[NOBODY, b.id], [ids[1], NOBODY]]) {
      expect(codes(await unchanged(() => placeAll([ids[0], wrong], { id: to })))).toBe('academics.staleData')
    }
    const answers = await Promise.all([placeAll(ids, b), placeAll(ids, b), place(ids[0], b)])
    expect(answers.some((answer) => answer.success)).toBe(true)
    for (const { s } of all) expect((await membershipsOf(s)).length).toBeLessThanOrEqual(2)
    expect(codes(await unchanged(() => placeAll(ids, b)))).toBe('academics.staleData')
  })

  it('saves nothing without the audit entries', async () => {
    const [a, b] = [await klass(thisYear, 1, []), await klass(nextYear, 2, ['نحو@1'])]
    const membershipIds = [(await finished(a)).id, (await finished(a)).id]
    await failsWithItsAuditEntry(at(admin, SEPTEMBER), (ctx) =>
      placeStudents(ctx, { membershipIds, classId: b.id, confirmed: [] })
    )
  })
})

describe('the waiting list', () => {
  /** The reasons of these students, by the ID of their old membership. Undefined: not on the list */
  const reasonsOf = async (ids: string[], withDeactivated = true) => {
    const rows = await findWaiting(db, withDeactivated, { skip: 0, take: 1_000 })
    expect(rows).toHaveLength(await countWaiting(db, withDeactivated))
    const states = await loadStudents(db, rows.map((row) => row.studentId))
    const classes = await loadClasses(db, rows.flatMap((row) => row.nextClassId ?? []))
    const found = new Map(
      rows.map((row) => [
        row.membershipId, waitingReasons(states.get(row.studentId)!, classes.get(row.nextClassId ?? '') ?? null).join(' '),
      ])
    )
    return ids.map((id) => found.get(id))
  }

  it('has each reason of 15.2, also several at once', async () => {
    const [first, second, fourth] = [await klass(thisYear, 1, []), await klass(thisYear, 2, []), await klass(thisYear, 4, [])]
    const next = await klass(nextYear, 2, [])
    const [passed, stayed] = [await finished(first), await finished(first, 'STAYED')]
    const [year2, stayed2] = [await finished(second), await finished(second, 'STAYED')]
    const [done, stayed4] = [await finished(fourth), await finished(fourth, 'STAYED')]
    const all = [passed, stayed, year2, stayed2, done, stayed4].map((x) => x.id)
    expect(await reasonsOf(all)).toEqual([
      'nextClass', 'chooseClass', 'recitation nextClass', 'chooseClass', undefined, 'chooseClass',
    ])
    await db.user.updateMany({ where: { id: { in: [year2.s, stayed.s] } }, data: { deactivatedAt: new Date() } })
    expect(await reasonsOf([year2.id, stayed.id])).toEqual(['recitation nextClass inactive', 'inactive'])
    expect(await reasonsOf([year2.id, stayed.id, passed.id], false)).toEqual([undefined, undefined, 'nextClass'])

    await saved(setNextClass(at(admin, JULY), { id: first.id, nextClassId: next.id }))
    expect(await reasonsOf([passed.id])).toEqual(['chooseClass'])
    // One that does not fit any more counts as not set
    await db.class.update({ where: { id: next.id }, data: { studyYear: 3 } })
    expect(await reasonsOf([passed.id])).toEqual(['nextClass'])

    const recite = (id: string, result: 'PASSED' | 'NOT_PASSED', recitedOn: string) =>
      saved(recordRecitation(at(admin, JULY), { id, studentId: year2.s, result, recitedOn }))
    await recite(crypto.randomUUID(), 'NOT_PASSED', '2031-07-01')
    expect(await reasonsOf([year2.id])).toEqual(['recitation nextClass inactive'])
    await recite(crypto.randomUUID(), 'PASSED', '2031-07-02')
    expect(await reasonsOf([year2.id])).toEqual(['nextClass inactive'])
  })

  it('looks only at the latest main class, and never at a mistake or at single subjects', async () => {
    const [a, b] = [await klass(thisYear, 1, []), await klass(nextYear, 2, [])]
    const { s, id } = await finished(a)
    const { membershipId } = await saved(place(id, b))
    expect(await reasonsOf([id, membershipId])).toEqual([undefined, undefined])
    await saved(markAddedByMistake(at(admin, SEPTEMBER), { membershipId, confirmed: [] }))
    expect(await reasonsOf([id, membershipId])).toEqual(['nextClass', undefined])
    const single = await member(s, b, [], SEPTEMBER, { kind: 'SUBJECT_ONLY' })
    expect(await reasonsOf([id, single.id])).toEqual(['nextClass', undefined])
    // Placed again after the mistake, in the same class
    expect(codes(await place(id, b, { today: '2031-09-06' }))).toBe('saved')
    expect(await reasonsOf([id])).toEqual([undefined])
  })

  it('is sorted by name, in pages', async () => {
    const all = await findWaiting(db, true, { skip: 0, take: 1_000 })
    const pages = [await findWaiting(db, true, { skip: 0, take: 3 }), await findWaiting(db, true, { skip: 3, take: 3 })]
    expect(pages.flat()).toEqual(all.slice(0, 6))
    const names = await db.user.findMany({ orderBy: [{ fullName: 'asc' }, { id: 'asc' }], select: { id: true } })
    const waiting = new Set(all.map((row) => row.studentId))
    expect(all.map((row) => row.studentId)).toEqual(names.map((x) => x.id).filter((id) => waiting.has(id)))
  })
})

describe('placeStudentAction', () => {
  let valid: object
  beforeAll(async () => {
    const [a, b] = [await klass(thisYear, 1, []), await klass(nextYear, 2, ['نحو@1'])]
    const { id } = await finished(a)
    valid = { membershipId: id, classId: b.id, offeringIds: b.all, singles: [], confirmed: [] }
  })
  itIsAnAdminAction(placeStudentAction, () => valid, [
    { membershipId: 'x' }, { classId: null }, { offeringIds: ['x'] }, { offeringIds: Array(21).fill(NOBODY) },
    { singles: undefined }, { singles: [{ classId: NOBODY }] }, { confirmed: ['x'] }, { studentId: NOBODY },
    { singles: [{ classId: NOBODY, offeringId: NOBODY, countedStudyYear: 5 }] },
  ])

  it('saves', async () => {
    await logInAs('ADMIN')
    const outcome = await placeStudentAction(valid)
    // It uses the real clock, and the academic year is later. So nothing warns
    expect(outcome).toEqual({ success: true, data: { membershipId: expect.stringMatching(/^[0-9a-f-]{36}$/) } })
    expect(refresh).toHaveBeenCalledOnce()
  })
})

describe('placeStudentsAction', () => {
  let valid: object
  beforeAll(async () => {
    const [a, b] = [await klass(thisYear, 1, []), await klass(nextYear, 2, ['نحو@1'])]
    valid = { membershipIds: [(await finished(a)).id, (await finished(a)).id], classId: b.id, confirmed: [] }
  })
  itIsAnAdminAction(placeStudentsAction, () => valid, [
    { membershipIds: [] }, { membershipIds: ['x'] }, { membershipIds: Array(101).fill(NOBODY) }, { classId: 'x' },
    { offeringIds: [] }, { singles: [] }, { confirmed: ['x'] },
  ])

  it('saves', async () => {
    await logInAs('ADMIN')
    expect(await placeStudentsAction(valid)).toEqual({ success: true, data: { refused: [] } })
    expect(refresh).toHaveBeenCalledOnce()
  })
})
