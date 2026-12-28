import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, expect, it } from 'vitest'
import { endMembership, type ChangeContext, type Outcome } from '@/lib/academics'
import { undoMembership } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import { waitingResults } from '@/lib/db/queries/grade-lists'
import { insertRecitations } from '@/lib/db/queries/semester-recitations'
import { cancelExam, giveMakeups, restoreExam, setPoints, withdrawMakeup } from '@/lib/exams'
import { ACTIVITIES, isReady, pendingResults, samePoints, subjectGrade, type EnrollmentFact } from '@/lib/grades'
import { activitiesField, saveActivities } from '@/lib/grades/activities'
import { staffText } from '@/lib/grades/effects'
import {
  changePercentages, decideResult, endRelease, fillWithZero, releaseGrades, saveAdminGrade, type Shares,
} from '@/lib/grades/operations'
import { recordRecitations, setRequiredHizb } from '@/lib/grades/recitations'
import { adminRow, resultKey } from '@/lib/grades/staff-view'
import { codes, fingerprints, insist, saved, user } from '../academics/world'
import { teach } from '../lectures/world'
import { duringTheWait, waitingForLocks } from '../setup/locks'
import {
  asAdmin, asTeacher, factOf, fill, gradeSchool, newMakeup, NOW, parts, sit, type School, type Student,
} from './world'

// The table of §6.2 of the design: what happens at the same moment. A test in order holds the row of the subject until both
// requests wait for it, so without lockSubjects() it fails with "There were never 2 queries that wait for a lock"

const A = 'a@1'
type Run<T = unknown> = (confirmed: string[]) => Promise<Outcome<T>>

/** Both requests wait for the subject, the first one in front. The answers are in the same order */
async function inOrder<X, Y>(s: School, first: () => Promise<X>, second: () => Promise<Y>): Promise<[X, Y]> {
  const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: s.c.o[A] } })
  let answers: [Promise<X>, Promise<Y>] | undefined
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM subjects WHERE id = ${subjectId}::uuid FOR NO KEY UPDATE`
    const one = first()
    await waitingForLocks(1)
    answers = [one, second()]
    await waitingForLocks(2)
  })
  return Promise.all(answers!)
}

let ticks = 0
/** Every look at the clock is a millisecond later, so the times say what was first */
const ticking = (ctx: ChangeContext): ChangeContext => ({ ...ctx, clock: () => new Date(NOW.getTime() + (ticks += 1)) })

const releaseOf = (s: School, students: Student[], ctx = asAdmin(s.admin)): Run<{ released: number }> => (confirmed) =>
  releaseGrades(ctx, { offerings: [{ offeringId: s.c.o[A], ready: students.map(({ e }) => e[A]) }], confirmed })
const type = (s: School, id: string, value: string, seen: string | null, ctx = asTeacher(s.teacher)) =>
  saveActivities(ctx, { offeringId: s.c.o[A], percentage: '20', grades: [{ id, value, seen: [seen] }] })
const entries = async (action: string, enrollmentId: string) =>
  (await db.auditLog.findMany({ where: { action, details: { path: ['enrollmentId'], equals: enrollmentId } }, orderBy: { createdAt: 'asc' } }))
    .map(({ details }) => details as { grade?: string; new?: string })
const grade = async (id: string, now = NOW) => { const e = await factOf(id, now); return staffText(subjectGrade(e), e.offering.passMark) }
const firstRow = (examId: string) => db.examQuestion.findFirstOrThrow({ where: { examId, position: 1 } })
/** The first question gets 30 points: 10 of 20 becomes 30 of 40, and 75 becomes 85 */
const correct = async (s: School, ctx = asAdmin(s.admin)): Promise<Run> => {
  const examId = s.exams[A].midterm
  const { id } = await firstRow(examId)
  return (confirmed) => setPoints(ctx, { examId, seen: { [id]: '10' }, points: '30', confirmed })
}

/** Ready with 75: 10 of 20, 20 of 20 and 15 of 20 */
async function ready(count = 1) {
  const s = await gradeSchool(count)
  for (const student of s.students) await fill(s, student, A, 10, 20, '15')
  return { s, students: s.students, id: s.students[0].e[A], ...s.exams[A], second: await user('ADMIN') }
}

describe('a release and the activities grade of a teacher (15.9)', () => {
  it('the teacher first: the release has the new grade', async () => {
    const { s, students, id } = await ready()
    const [typed, released] = await inOrder(s, () => type(s, id, '5', '15/1'), () => releaseOf(s, students)([]))
    expect([typed, released]).toMatchObject([{ data: { saved: true, values: { [id]: '5/1' }, released: [] } }, { data: { released: 1 } }])
    expect([await grade(id), await entries('subject_grade_released', id)]).toEqual(['65', [expect.objectContaining({ grade: '65' })]])
  })

  it('the release first: the teacher is refused with the name (4.11)', async () => {
    const { s, students, id } = await ready()
    const [released, typed] = await inOrder(s, () => releaseOf(s, students)([]), () => type(s, id, '5', '15/1'))
    expect([released, typed]).toMatchObject([{ data: { released: 1 } }, { data: { saved: true, values: {}, released: [{ id }] } }])
    expect([await grade(id), await entries('activities_grade_changed', id)]).toEqual(['75', []])
  })
})

describe('a release and a corrected exam', () => {
  it('the correction first: the release has the new points', async () => {
    const { s, students, id, midterm, second } = await ready()
    const run = await correct(s, asAdmin(second))
    const confirmed = fingerprints(await run([]))
    const answers = await inOrder(s, () => run(confirmed), () => releaseOf(s, students)([]))
    expect(answers.map(codes)).toEqual(['saved', 'saved'])
    expect([await grade(id), await parts(id)]).toEqual(['85', 'RESULT 30/40, RESULT 20/20, ACTIVITIES 15/20'])
    expect((await factOf(id)).used.get(midterm)).toMatchObject({ total: { n: 40n, d: 1n } })
  })

  it('the release first: admin sees the final grade in a new dialog, and the stored points follow', async () => {
    const { s, students, id, second } = await ready()
    const run = await correct(s, asAdmin(second))
    const confirmed = fingerprints(await run([])) // The partial grade of before
    const [released, corrected] = await inOrder(s, () => releaseOf(s, students)([]), () => run(confirmed))
    expect([codes(released), codes(corrected)]).toEqual(['saved', 'W28 W35 W49'])
    expect(await parts(id)).toBe('RESULT 10/20, RESULT 20/20, ACTIVITIES 15/20')
    await saved(run(fingerprints(corrected)))
    expect([await grade(id), await entries('subject_grade_recalculated', id)]).toEqual(['85', [expect.objectContaining({ old: '75', new: '85' })]])
    expect(pendingResults(await factOf(id))).toEqual([])
  })
})

describe('two teachers', () => {
  it('different students are both saved (4.8), the second one for the same student gets a conflict (4.9)', async () => {
    const { s, students: [a, b] } = await ready(2)
    const second = await user('TEACHER')
    await teach(s.c.o[A], second)
    const both = await inOrder(s, () => type(s, a.e[A], '1', '15/1'), () => type(s, b.e[A], '2', '15/1', asTeacher(second)))
    expect(both).toMatchObject([{ data: { values: { [a.e[A]]: '1/1' } } }, { data: { values: { [b.e[A]]: '2/1' } } }])
    const same = await inOrder(s, () => type(s, a.e[A], '3', '1/1'), () => type(s, a.e[A], '4', '1/1', asTeacher(second)))
    expect(same).toMatchObject([{ data: { saved: true } }, { data: { saved: false, conflicts: [{ id: a.e[A], value: '3/1' }] } }])
  })

  it('record the same recitation: one is saved, the other one gets the names, and their other students are saved (11.8)', async () => {
    const s = await gradeSchool(20, [A], { studyYear: 3 })
    const second = await user('TEACHER')
    await teach(s.c.o[A], second)
    await saved(setRequiredHizb(asAdmin(s.admin), { studyYear: 3, semester: 'FIRST', seen: [], numbers: [59] }))
    const ids = s.students.map(({ id }) => id)
    const record = (teacher: string, list: string[], result: 'PASSED' | 'NOT_PASSED') => saved(recordRecitations(asTeacher(teacher), {
      classId: s.c.id, semester: 'FIRST', recitedOn: '2027-01-10', hizb: [59], results: list.map((studentId) => ({ studentId, result })),
    }))
    const answers = await Promise.all([
      record(s.teacher, ids.slice(0, 15), 'PASSED'), record(second, ids.slice(5).toReversed(), 'NOT_PASSED'),
    ])
    expect(answers.map((x) => x.saved.length + x.refused.length)).toEqual([15, 15])
    expect(answers.flatMap((x) => x.saved).sort()).toEqual(ids.toSorted())
    for (const [i, by] of [s.teacher, second].entries()) {
      const rows = await db.semesterRecitation.findMany({ where: { recordedById: by, studentId: { in: ids } } })
      expect(rows.map((row) => row.studentId).sort()).toEqual(answers[i].saved.toSorted())
    }
  })
})

describe('a teacher whose assignment ends during the wait saves nothing', () => {
  const ends = (s: School) => () => db.teacherAssignment.updateMany({
    where: { offeringId: s.c.o[A], teacherId: s.teacher }, data: { endedOn: new Date('2027-01-10'), endedById: s.admin },
  })

  it('no activities grade (14.2)', async () => {
    const { s, id } = await ready()
    const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: s.c.o[A] } })
    const answer = await duringTheWait(
      (tx) => tx.$queryRaw`SELECT 1 FROM subjects WHERE id = ${subjectId}::uuid FOR NO KEY UPDATE`, () => type(s, id, '3', '15/1'), ends(s)
    )
    expect(answer).toMatchObject({ success: false, error: 'auth.actionForbidden' })
    expect(activitiesField(await factOf(id)).key).toBe('15/1')
  })

  it('no recitation (11.6)', async () => {
    const s = await gradeSchool(1, [A], { studyYear: 2 })
    const studentId = s.students[0].id
    await saved(setRequiredHizb(asAdmin(s.admin), { studyYear: 2, semester: 'FIRST', seen: [], numbers: [59] }))
    const [place, result, recitedOn] = [{ classId: s.c.id, semester: 'FIRST' }, 'PASSED', '2027-01-10'] as const
    const row = {
      ...place, academicYearId: s.yearId, studyYear: 2 as const, hizbNumbers: [59], recitedOn, recordedById: s.admin,
      rows: [{ id: randomUUID(), studentId, result }],
    }
    const answer = await duringTheWait(
      (tx) => insertRecitations(tx, row, NOW),
      () => recordRecitations(asTeacher(s.teacher), { ...place, recitedOn, hizb: [59], results: [{ studentId, result }] }),
      ends(s)
    )
    expect(answer).toMatchObject({ success: false, error: 'auth.actionForbidden' })
    expect(await db.semesterRecitation.count({ where: { studentId } })).toBe(0)
  })
})

it('two admins release the same offering: one release and one entry for each student', async () => {
  const { s, students, second } = await ready(3)
  const answers = await inOrder(s, () => releaseOf(s, students)([]), () => releaseOf(s, students, asAdmin(second))([]))
  expect(answers).toEqual([{ success: true, data: { released: 3 } }, { success: true, data: { released: 0 } }])
  for (const { e } of students) {
    expect(await db.gradeRelease.findMany({ where: { enrollmentId: e[A] } })).toMatchObject([{ releasedById: s.admin, endedAt: null }])
    expect(await entries('subject_grade_released', e[A])).toHaveLength(1)
  }
})

describe('a makeup exam', () => {
  const PERIOD = { startsAt: new Date('2027-06-25T09:00:00Z'), endsAt: new Date('2027-06-25T12:00:00Z') }

  it('given before the release: the student is not ready any more. Given after it: the final grade stays (3.3)', async () => {
    const { s, students, id, midterm, second } = await ready()
    const give: Run = (confirmed) => giveMakeups(asAdmin(second), { examId: midterm, studentIds: [students[0].id], ...PERIOD, confirmed })
    const other = await ready()
    const giveOther: Run = (confirmed) =>
      giveMakeups(asAdmin(other.second), { examId: other.midterm, studentIds: [other.students[0].id], ...PERIOD, confirmed })

    const confirmed = fingerprints(await give([]))
    expect((await inOrder(s, () => give(confirmed), () => releaseOf(s, students)([]))).map(codes)).toEqual(['saved', 'academics.staleData'])
    expect(await parts(id)).toBe('NO GRADE, RESULT 20/20, ACTIVITIES 15/20')

    const [released] = await inOrder(other.s, () => releaseOf(other.s, other.students)([]), () => insist(giveOther))
    expect(codes(released)).toBe('saved')
    expect(await db.examMakeup.count({ where: { examId: other.midterm } })).toBe(1)
    expect([await grade(other.id), await waitingOf([other.id], NOW)]).toEqual(['75', []])
  })

  it('withdrawn while admin uses its result: the grade never uses it without a sign', async () => {
    const LATER = new Date('2027-06-22T09:00:00Z')
    for (const isFirst of [true, false]) {
      const { s, students, id, midterm, second } = await ready()
      await saved(releaseOf(s, students)([]))
      await db.exam.update({ where: { id: midterm }, data: { releasedAt: new Date('2026-11-12T09:00:00Z') } })
      const startsAt = new Date('2027-06-21T09:00:00Z')
      const makeupId = await newMakeup(s, students[0].id, midterm, startsAt.toISOString(), '2027-06-21T12:00:00Z')
      await sit(students[0].id, midterm, 20, { id: makeupId, at: startsAt })
      const [waiting] = pendingResults(await factOf(id, LATER))
      const use: Run = (confirmed) =>
        decideResult(asAdmin(s.admin, LATER), { enrollmentId: id, examId: midterm, use: true, result: resultKey(waiting.result), confirmed })
      const withdraw: Run = (confirmed) => withdrawMakeup(asAdmin(second, LATER), { makeupId, confirmed })
      const [forUse, forWithdraw] = [fingerprints(await use([])), fingerprints(await withdraw([]))]
      const answers = isFirst
        ? await inOrder(s, () => use(forUse), () => withdraw(forWithdraw))
        : await inOrder(s, () => withdraw(forWithdraw), () => use(forUse))
      expect(answers.map(codes)).toEqual(isFirst ? ['saved', 'saved'] : ['saved', 'academics.staleData'])
      // Used first: the final grade stays, and the result that counts now waits for a decision (3.7)
      expect([await grade(id, LATER), await waitingOf([id], LATER)]).toEqual(isFirst ? ['95', [`${id} ${midterm}`]] : ['75', []])
    }
  })
})

const waitingOf = async (ids: string[], now: Date) =>
  (await waitingResults(db, now)).filter((x) => ids.includes(x.enrollment.id)).map((x) => `${x.enrollment.id} ${x.part.key}`)

const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)]
const deadlocks = async () => {
  const [row] = await db.$queryRaw<{ n: number }[]>`SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()`
  return row.n
}
const sharesOf = async (offeringId: string): Promise<Shares> => {
  const { activitiesPercentage, exams } = await db.offering.findUniqueOrThrow({
    where: { id: offeringId }, include: { exams: { where: { cancelledAt: null, type: { not: 'DEMO' } } } },
  })
  return { activities: activitiesPercentage.toString(), exams: Object.fromEntries(exams.map((exam) => [exam.id, exam.percentage.toString()])) }
}

it('200 random changes by 8 people: no deadlock, no lost change, and every stored grade fits', async () => {
  const keys = [A, 'b@1']
  const s = await gradeSchool(4, keys)
  for (const student of s.students) for (const key of keys) await fill(s, student, key, pick([0, 10, 20]), pick([10, 20]), '15')
  // Their results stay out while a student has a makeup exam
  await db.exam.updateMany({ where: { offeringId: { in: s.c.all } }, data: { releasedAt: new Date('2027-01-12T09:00:00Z') } })
  const admins = await Promise.all(Array.from({ length: 4 }, () => user('ADMIN')))
  const admin = () => ticking(asAdmin(pick([s.admin, ...admins])))
  const ids = s.students.flatMap(({ e }) => Object.values(e))
  const factsOf = (list: string[]) => loadFacts(db, list, new Date(NOW.getTime() + ticks))
  const inOffering = async (key: string) => factsOf(s.students.map(({ e }) => e[key]))
  const readyIn = async (key: string) => ({ offeringId: s.c.o[key], ready: (await inOffering(key)).filter((e) => isReady(e)).map(({ id }) => id) })
  const exam = () => s.exams[pick(keys)].midterm

  const operations: Record<string, () => Promise<Run | null>> = {
    release: async () => { const offerings = [await readyIn(pick(keys))]; const ctx = admin(); return (confirmed) => releaseGrades(ctx, { offerings, confirmed }) },
    'release both': async () => {
      const [offerings, ctx] = [await Promise.all(keys.toSorted(() => Math.random() - 0.5).map(readyIn)), admin()]
      return (confirmed) => releaseGrades(ctx, { offerings, confirmed })
    },
    'end a release': async () => { const [enrollmentIds, ctx] = [Object.values(pick(s.students).e), admin()]; return (confirmed) => endRelease(ctx, { enrollmentIds, confirmed }) },
    zero: async () => {
      const key = pick(keys)
      const missing = Object.fromEntries((await inOffering(key))
        .filter((e) => !e.releasedAt && !e.endedOn).map((e) => [e.id, subjectGrade(e).missing.map((p) => p.key)] as const).filter(([, list]) => list.length > 0))
      const ctx = admin()
      return Object.keys(missing).length === 0 ? null : (confirmed) => fillWithZero(ctx, { offeringId: s.c.o[key], missing, confirmed })
    },
    'admin grade': async () => {
      const [e] = await factsOf([pick(ids)])
      const { key, entry: seen, result: seenResult } = pick(adminRow(e).parts)
      const [value, ctx] = [pick(['5', '10', '']), admin()]
      return (confirmed) => saveAdminGrade(ctx, { enrollmentId: e.id, part: key, seen, seenResult, value, confirmed })
    },
    decide: async () => {
      const waiting = (await factsOf(ids)).flatMap(pendingResults)
      if (waiting.length === 0) return null
      const { enrollment, part, result } = pick(waiting)
      const [use, ctx] = [Math.random() < 0.7, admin()]
      return (confirmed) => decideResult(ctx, { enrollmentId: enrollment.id, examId: part.key, use, result: resultKey(result), confirmed })
    },
    points: async () => {
      const [row, points, ctx] = [await firstRow(exam()), pick(['5', '7.5', '20']), admin()]
      return (confirmed) => setPoints(ctx, { examId: row.examId, seen: { [row.id]: row.points.toString() }, points, confirmed })
    },
    percentages: async () => {
      const offeringId = s.c.o[pick(keys)]
      const [seen, activities, ctx] = [await sharesOf(offeringId), pick(['10', '20', '30']), admin()]
      return (confirmed) => changePercentages(ctx, { offeringId, seen, wanted: { ...seen, activities }, confirmed })
    },
    cancel: async () => { const [examId, ctx] = [exam(), admin()]; return (confirmed) => cancelExam(ctx, { examId, confirmed }) },
    restore: async () => {
      const found = await db.exam.findFirst({ where: { offeringId: { in: s.c.all }, cancelledAt: { not: null } } })
      const ctx = admin()
      return found && ((confirmed) => restoreExam(ctx, { examId: found.id, confirmed }))
    },
    'give a makeup exam': async () => {
      const [examId, studentIds, ctx] = [exam(), [pick(s.students).id], admin()]
      const period = { startsAt: NOW, endsAt: new Date('2027-06-21T12:00:00Z') }
      return (confirmed) => giveMakeups(ctx, { examId, studentIds, ...period, confirmed })
    },
    'withdraw a makeup exam': async () => {
      const found = await db.examMakeup.findFirst({ where: { exam: { offeringId: { in: s.c.all } }, withdrawnAt: null } })
      const ctx = admin()
      return found && ((confirmed) => withdrawMakeup(ctx, { makeupId: found.id, confirmed }))
    },
    teacher: async () => {
      const key = pick(keys)
      const [e] = await factsOf([pick(s.students).e[key]])
      const [ctx, percentage] = [ticking(asTeacher(s.teacher)), (await sharesOf(s.c.o[key])).activities]
      const grades = [{ id: e.id, value: pick(['5', '9', '']), seen: [activitiesField(e).key] }]
      return () => saveActivities(ctx, { offeringId: s.c.o[key], percentage, grades })
    },
    // A student leaves, and comes back
    leave: async () => {
      const { membershipId } = pick(s.students)
      const { endedOn } = await db.classMembership.findUniqueOrThrow({ where: { id: membershipId } })
      const ctx = admin()
      return endedOn
        ? (confirmed) => undoMembership(ctx, { membershipId, confirmed })
        : () => endMembership(ctx, { membershipId, kind: 'LEFT', reason: 'x', endedOn: '2027-06-19' })
    },
  }

  const before = await deadlocks()
  const names = Object.keys(operations)
  const work = [...Array.from({ length: 4 }, () => names).flat(), ...Array.from({ length: 200 - 4 * names.length }, () => pick(names))]
    .toSorted(() => Math.random() - 0.5)
  const answers: Record<string, string[]> = {}
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let name = work.pop(); name; name = work.pop()) {
      const run = await operations[name]()
      if (!run) continue
      // Another change can come between the dialog and the confirmation, so the dialog comes again. On a busy computer the
      // wait for the lock can reach its limit: nothing is saved, and a person tries again
      let answer = await run([])
      for (let tries = 0; tries < 8 && (codes(answer) === 'auth.busy' || fingerprints(answer).length > 0); tries++) {
        answer = await run(fingerprints(answer))
      }
      ;(answers[name] ??= []).push(codes(answer))
    }
  }))
  const all = Object.values(answers).flat()
  expect(all.filter((answer) => answer === 'saved').length).toBeGreaterThan(50)
  await sleep(1200) // PostgreSQL counts with a delay
  expect((await deadlocks()) - before).toBe(0)

  const facts = await factsOf(ids)
  expect((await waitingOf(ids, new Date(NOW.getTime() + ticks))).sort()).toEqual(
    facts.flatMap(pendingResults).map((x) => `${x.enrollment.id} ${x.part.key}`).sort()
  )
  for (const e of facts) await fits(e)
}, 90_000)

/** What must be true at any time, whatever ran at the same moment */
async function fits(e: EnrollmentFact) {
  const g = subjectGrade(e)
  if (!e.releasedAt) return
  if (!e.endedOn) expect(g.final).toBe(true)
  // The same attempt with other points is a correction that got lost. Another attempt may wait for admin
  for (const { inUse, result } of pendingResults(e)) {
    if (inUse!.source !== 'ADMIN') expect([inUse!.attemptId, samePoints(inUse!, result)]).not.toEqual([result.attemptId, false])
  }
  const last = e.entered.get(ACTIVITIES)!
  const { role } = await db.user.findUniqueOrThrow({ where: { id: last.savedById } })
  if (role === 'TEACHER') expect(last.savedAt.getTime()).toBeLessThan(e.releasedAt.getTime())
  // The audit log says what the grade is now, unless the last entry is an own one of admin, which has only the part
  const [entry] = await db.auditLog.findMany({
    where: { details: { path: ['enrollmentId'], equals: e.id }, action: { not: 'exam_result_declined' } }, orderBy: { createdAt: 'desc' }, take: 1,
  })
  const { grade: first, new: now } = entry.details as { grade?: string; new?: string }
  if (/^subject_grade_/.test(entry.action) && g.final) expect(now ?? first).toBe(staffText(g, e.offering.passMark))
}

