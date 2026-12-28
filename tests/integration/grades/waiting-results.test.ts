import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { waitingCandidates, waitingResults } from '@/lib/db/queries/grade-lists'
import { gradesInClass } from '@/lib/db/queries/student-grades'
import { ACTIVITIES, hundredths, pendingResults, subjectGrade } from '@/lib/grades'
import { decideResult } from '@/lib/grades/operations'
import { resultKey } from '@/lib/grades/staff-view'
import { totalText } from '@/lib/grades/student-view'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import { codes, confirm, entriesOf, failsWithItsAuditEntry, fingerprints, saved, tally, unchanged } from '../academics/world'
import { NOW as LATER, randomWorld } from './helpers/random-world'
import {
  asAdmin, asTeacher, enter, factOf, fill, gradeSchool, newMakeup, parts, release, sit, transfer, type School, type Student,
} from './world'

const A = 'a@1'
const stale = { success: false, error: 'academics.staleData' }
/** After the makeup exam of makeup() */
const AFTER = new Date('2027-06-22T09:00:00Z')
const grade = async (id: string, now = AFTER) => { const g = subjectGrade(await factOf(id, now)); return [totalText(g, 60), g.final] }
/** The list, only of this enrollment, for example ['20/20 instead of 10/20'] */
const waiting = async (id: string, now = AFTER) => (await waitingResults(db, now)).filter((x) => x.enrollment.id === id)
const list = async (id: string, now = AFTER) => (await waiting(id, now)).map(({ inUse, result }) =>
  `${hundredths(result.points)}/${hundredths(result.total)} instead of ${hundredths(inUse!.points)}/${hundredths(inUse!.total)}`)
const shownIn = async (id: string) => resultKey((await waiting(id))[0].result)
const decide = (s: School, enrollmentId: string, examId: string, use: boolean, result: string, ctx = asAdmin(s.admin, AFTER)) =>
  (confirmed: string[]) => decideResult(ctx, { enrollmentId, examId, use, result, confirmed })
const correct = (examId: string, points: number, correctedAt = AFTER) => db.$transaction([
  db.examQuestion.updateMany({ where: { examId, position: 1 }, data: { points } }),
  db.exam.update({ where: { id: examId }, data: { correctedAt } }),
])

/** Final with 75: 10 of 20, 20 of 20 and 15 of 20 */
async function one() {
  const s = await gradeSchool()
  const [student] = s.students
  const id = student.e[A]
  await fill(s, student, A, 10, 20, '15')
  await release(s, id)
  return { s, student, id, ...s.exams[A] }
}
/** After the release. The results of the exam stay released for the others */
async function makeup(s: School, student: Student, examId: string, points: 0 | 10 | 20) {
  await db.exam.update({ where: { id: examId }, data: { releasedAt: new Date('2026-11-12T09:00:00Z') } })
  const at = new Date('2027-06-21T09:00:00Z')
  return sit(student.id, examId, points, { id: await newMakeup(s, student.id, examId, at.toISOString(), '2027-06-21T12:00:00Z'), at })
}

describe('a result that waits', () => {
  it('a makeup exam after the release: the final grade stays, until admin uses it (3.7, 7.5, 7.6)', async () => {
    const { s, student, id, midterm } = await one()
    const attemptId = await makeup(s, student, midterm, 20)
    const sees = async () => (await gradesInClass(db, student.id, s.c.id, AFTER))[0].view
    // While the makeup exam is open nobody knows a result
    expect(await list(id, new Date('2027-06-21T11:00:00Z'))).toEqual([])
    expect([await list(id), await grade(id)]).toEqual([['20/20 instead of 10/20'], ['75', true]])
    expect(await sees()).toMatchObject({ state: 'FINAL', grade: '75' })

    const { entries } = await entriesOf(() => shownIn(id).then((result) => confirm('W49', decide(s, id, midterm, true, result))))
    expect(entries).toEqual([{ userId: s.admin, action: 'exam_result_accepted', details: {
      studentId: student.id, enrollmentId: id, offeringId: s.c.o[A], classId: s.c.id, examId: midterm, attemptId, movedFromId: null,
      points: '20', total: '20', old: '10', oldOutOf: '20', warnings: [{ code: 'W49', params: { count: 1 } }],
    } }])
    expect([await list(id), await grade(id)]).toEqual([[], ['95', true]])
    expect(await sees()).toMatchObject({ state: 'FINAL', grade: '95' })
  })

  it('kept: no grade changes, and it comes back only when the result changes again (7.6)', async () => {
    const { s, student, id, midterm } = await one()
    await makeup(s, student, midterm, 20)
    const result = await shownIn(id)
    const { entries } = await entriesOf(() => saved(decide(s, id, midterm, false, result)([])))
    expect(entries).toMatchObject([{ action: 'exam_result_declined', details: { points: '20', total: '20', old: '10', oldOutOf: '20' } }])
    expect([await list(id), await grade(id)]).toEqual([[], ['75', true]])
    // Sent twice, and then the other button of an old page
    expect(await unchanged(() => decide(s, id, midterm, false, result)([]))).toEqual({ success: true, data: null })
    expect(await unchanged(() => decide(s, id, midterm, true, result)([]))).toMatchObject(stale)
    await correct(midterm, 30, new Date(AFTER.getTime() + 1000))
    expect(await list(id, new Date(AFTER.getTime() + 2000))).toEqual(['40/40 instead of 10/20'])
  })

  it('beside an admin grade: using it removes the admin grade (7.6)', async () => {
    const { s, id, midterm } = await one()
    await enter(s, id, midterm, '30')
    expect(await list(id)).toEqual(['10/20 instead of 30/40'])
    const result = await shownIn(id)
    await confirm('W49', decide(s, id, midterm, true, result))
    expect([await list(id), await parts(id), await grade(id)]).toEqual([[], 'RESULT 10/20, RESULT 20/20, ACTIVITIES 15/20', ['75', true]])
    expect(await db.enteredGrade.findMany({ where: { enrollmentId: id, examId: midterm }, orderBy: { number: 'asc' }, select: { value: true, savedById: true } }))
      .toMatchObject([{ savedById: s.admin }, { value: null, savedById: s.admin }])
    expect(await unchanged(() => decide(s, id, midterm, true, result)([]))).toEqual({ success: true, data: null })
    // A new admin grade: the old request does not remove it
    await enter(s, id, midterm, '31')
    await saved(decide(s, id, midterm, false, result)([]))
    expect(await unchanged(() => decide(s, id, midterm, true, result)([]))).toMatchObject(stale)
  })

  it('also before the release, and nothing submitted beside an admin grade is no result', async () => {
    const s = await gradeSchool()
    const [{ id: studentId, e }] = s.students
    const { midterm, final } = s.exams[A]
    await enter(s, e[A], midterm, '30')
    await enter(s, e[A], final, '30')
    expect(await list(e[A])).toEqual([])
    await sit(studentId, final, 10)
    expect(await list(e[A])).toEqual(['10/20 instead of 30/40'])
    await confirm('W49', decide(s, e[A], final, true, await shownIn(e[A])))
    expect(await parts(e[A])).toBe('ADMIN 30/40, RESULT 10/20, NO GRADE')
  })

  it('other points in total of an exam that nobody started, so it was not "corrected"', async () => {
    const s = await gradeSchool()
    const id = s.students[0].e[A]
    await enter(s, id, ACTIVITIES, '15')
    await release(s, id)
    await db.examQuestion.updateMany({ where: { examId: s.exams[A].final, position: 1 }, data: { points: 30 } })
    expect(await list(id)).toEqual(['0/40 instead of 0/20'])
  })

  it('corrected again after the page was opened: nothing is saved (15.8)', async () => {
    const { s, student, id, midterm } = await one()
    await makeup(s, student, midterm, 10)
    await correct(midterm, 30)
    const old = await shownIn(id)
    const confirmed = fingerprints(await decide(s, id, midterm, true, old)([]))
    await correct(midterm, 50)
    for (const use of [true, false]) expect(await unchanged(() => decide(s, id, midterm, use, old)(confirmed))).toMatchObject(stale)
    expect(await list(id)).toEqual(['50/60 instead of 10/20'])
  })

  it('W50 and W52 come too, and of two admins only one decides', async () => {
    const { s, student, id, final } = await one()
    await makeup(s, student, final, 0)
    const result = await shownIn(id)
    const confirmed = fingerprints(await decide(s, id, final, true, result)([]))
    expect(codes(await decide(s, id, final, true, result)([]))).toBe('W49 W50')
    const answers = await Promise.all([decide(s, id, final, true, result)(confirmed), decide(s, id, final, false, result)([])])
    expect(tally(answers)).toEqual({ saved: 1, 'academics.staleData': 1 })
  })

  it('of the old class after a transfer: a corrected exam (8.1)', async () => {
    const first = await gradeSchool(1)
    const second = await gradeSchool(0, [A], first)
    await fill(first, first.students[0], A, 10, 20, '15')
    const next = await transfer(first, first.students[0], second, '2027-01-12')
    const id = next.e[A]
    await release(first, id)
    // The exam of the new class can still be a draft
    await db.exam.update({ where: { id: second.exams[A].midterm }, data: { publishedAt: null } })
    await correct(first.exams[A].midterm, 30)
    expect(await list(id)).toEqual(['30/40 instead of 10/20'])
    const { entries } = await entriesOf(async () => confirm('W49', decide(first, id, second.exams[A].midterm, true, await shownIn(id))))
    expect(entries).toMatchObject([{ details: { attemptId: null, movedFromId: first.students[0].e[A] } }])
    expect([await list(id), await grade(id)]).toEqual([[], ['85', true]])
  })

  it('is only for admin, and nothing is saved for a wrong ID, a wrong result or without the entry', async () => {
    const { s, student, id, midterm, final } = await one()
    await makeup(s, student, midterm, 20)
    const result = await shownIn(id)
    for (const use of [true, false]) {
      for (const [enrollment, exam] of [[id, midterm], [randomUUID(), midterm]]) {
        expect(await unchanged(() => decide(s, enrollment, exam, use, result, asTeacher(s.teacher))([])))
          .toEqual({ success: false, error: 'auth.actionForbidden', field: undefined })
      }
      for (const [enrollment, exam, key] of [
        [randomUUID(), midterm, result], [id, final, result], [id, randomUUID(), result], [id, 'activities', result], [id, midterm, 'x'], [id, midterm, ''],
      ]) expect(await unchanged(() => decide(s, enrollment, exam, use, key)([]))).toMatchObject(stale)
      const confirmed = fingerprints(await decide(s, id, midterm, true, result)([]))
      await failsWithItsAuditEntry(asAdmin(s.admin, AFTER), (ctx) => decide(s, id, midterm, use, result, ctx)(confirmed))
    }
  })
})

it('a correction that changes no points makes nobody a candidate, so their grades are not loaded for ever', async () => {
  const { id, midterm } = await one()
  const { points } = await db.examQuestion.findFirstOrThrow({ where: { examId: midterm, position: 1 } })
  const isCandidate = async () => (await waitingCandidates(db)).includes(id)
  await correct(midterm, points.toNumber())
  expect([await isCandidate(), await list(id)]).toEqual([false, []])
  await correct(midterm, 30)
  expect([await isCandidate(), await list(id)]).toEqual([true, ['30/40 instead of 10/20']])
})

it('the list is the same as a search over all students', async () => {
  await randomWorld(7, 400)
  const all = (await db.enrollment.findMany({ select: { id: true }, orderBy: { id: 'asc' } })).map(({ id }) => id)
  const key = (x: ReturnType<typeof pendingResults>[number]) => `${x.enrollment.id} ${x.part.key} ${resultKey(x.result)}`
  for (const now of [LATER, new Date(LATER.getTime() + 200 * 3_600_000)]) {
    const search = (await loadFacts(db, all, now)).flatMap(pendingResults).map(key)
    expect(search.length).toBeGreaterThan(50)
    expect((await waitingResults(db, now)).map(key)).toEqual(search)
  }
}, 60_000)
