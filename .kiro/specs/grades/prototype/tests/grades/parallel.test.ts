import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { endMembership, undoMembership } from '@/lib/academics/corrections'
import type { Outcome } from '@/lib/academics/change'
import { cancelExam, restoreExam, setPoints } from '@/lib/exams/operations'
import { loadFacts, loadStudentFacts } from '@/lib/db/queries/grade-facts'
import { saveActivities } from '@/lib/grades/activities'
import { staffText } from '@/lib/grades/effects'
import { changePercentages, endRelease, releaseGrades, saveAdminGrade } from '@/lib/grades/operations'
import { recordRecitations, setRequiredHizb } from '@/lib/grades/recitations'
import { subjectOnlyResult } from '@/lib/grades/situation'
import { ACTIVITIES, pendingResults, subjectGrade } from '@/lib/grades/subject'
import { random } from './random-world'
import { at, codes, db, fill, gradeSchool, NOW, ok, ready, release, type School } from './school'
import { klass, user } from '../world'

const admin = (s: School) => at(s.admin, 'ADMIN', NOW)
/** Confirms until it is saved. Another change in between can change the warnings (AS 1.8) */
async function push<T>(run: (confirmed: string[]) => Promise<Outcome<T>>): Promise<string> {
  let confirmed: string[] = []
  for (let i = 0; i < 6; i++) {
    const r = await run(confirmed)
    if (r.success || !('warnings' in r)) return codes(r)
    confirmed = r.warnings.map((g) => g.fingerprint)
  }
  return 'gave up'
}
/** What must be true at any time, whatever ran at the same time */
async function check(s: School) {
  const enrollments = await db.enrollment.findMany({ where: { offeringId: { in: s.offerings } }, select: { id: true } })
  const facts = await loadFacts(db, enrollments.map((e) => e.id), NOW), wrong: string[] = []
  const logs = await db.auditLog.findMany({ where: { action: { in: ['subject_grade_released', 'subject_grade_recalculated', 'admin_grade_saved', 'admin_grade_removed'] } }, orderBy: { createdAt: 'asc' } })
  for (const e of facts) {
    const g = subjectGrade(e)
    if (e.releasedAt && !g.complete) wrong.push('a release without all parts')
    if (e.releasedAt && !e.endedOn && pendingResults(e).some((x) => x.inUse?.source !== 'ADMIN')) wrong.push('a correction was lost')
    const open = await db.gradeRelease.findFirst({ where: { enrollmentId: e.id, endedAt: null } })
    const last = e.entered.get(ACTIVITIES)
    const by = last && await db.user.findUniqueOrThrow({ where: { id: last.savedById } })
    if (open && last && by!.role === 'TEACHER' && last.savedAt > open.releasedAt) wrong.push('a teacher after the release')
  }
  return { wrong, facts, logs }
}

it('a release and changes of the same grades (15.9)', async () => {
  const s = await gradeSchool(12, ['فقه@1']), [o] = s.offerings, x = s.exams[o]
  for (const [i, a] of s.students.entries()) await fill(s, a, 0, [i % 3, 2], '12')
  const teacher = at(s.teacher, 'TEACHER', NOW), second = await user('TEACHER')
  await db.teacherAssignment.create({ data: { offeringId: o, teacherId: second, startedOn: new Date('2026-09-01'), startedById: s.admin } })
  const save = (who: typeof teacher, ids: string[], value: string, seen = '12/1') => saveActivities(who, { offeringId: o, percentage: '20', grades: ids.map((id) => ({ id, value, seen: [seen] })) })
  // Two teachers: different students are both kept, the same student gives one conflict (4.8, 4.9)
  const ids = s.students.map((a) => a.e[0])
  const both = await Promise.all([save(teacher, ids.slice(0, 6), '13'), save(at(second, 'TEACHER', NOW), ids.slice(6), '14')])
  expect(both.map((r) => ok(r).conflicts.length)).toEqual([0, 0])
  const same = await Promise.all([save(teacher, [ids[0]], '15', '13/1'), save(at(second, 'TEACHER', NOW), [ids[0]], '16', '13/1')])
  expect(same.map((r) => ok(r).conflicts.length).sort()).toEqual([0, 1])
  const [q] = await db.examQuestion.findMany({ where: { examId: x.final } })
  const list = await ready(o)
  const [released, saved, points] = await Promise.all([
    push((confirmed) => releaseGrades(admin(s), { offerings: [{ offeringId: o, ready: list }], confirmed })),
    save(teacher, ids.slice(1, 6), '9', '13/1'),
    push((confirmed) => setPoints(admin(s), { examId: x.final, seen: { [q.id]: '10' }, points: '30', confirmed })),
  ])
  expect([released, points]).toEqual(['saved', 'saved'])
  const { wrong, facts } = await check(s)
  expect(wrong).toEqual([]); expect(facts.every((e) => subjectGrade(e).final)).toBe(true)
  const refused = ok(saved).released.length
  expect([0, 5]).toContain(refused) // All before the release, or all after it
  expect(facts.filter((e) => e.entered.get(ACTIVITIES)!.number === 3).length).toBe(refused === 0 ? 6 : 1)
})

it('two teachers record the same recitations at the same time (11.8)', async () => {
  const s = await gradeSchool(20, ['سيرة@2']), second = await user('TEACHER')
  await db.teacherAssignment.create({ data: { offeringId: s.offerings[0], teacherId: second, startedOn: new Date('2026-09-01'), startedById: s.admin } })
  const input = { academicYearId: s.yearId, semester: 'SECOND' as const, recitedOn: '2027-05-01' }, ids = s.students.map((x) => x.id)
  expect(codes(await recordRecitations(at(s.teacher, 'TEACHER', NOW), { ...input, results: [{ studentId: ids[0], result: 'PASSED' }] }))).toBe('semesterRecitation.hizbMissing')
  ok(await setRequiredHizb(admin(s), { studyYear: 1, semester: 'SECOND', seen: [], numbers: [59, 60] }))
  const [a, b] = (await Promise.all([
    recordRecitations(at(s.teacher, 'TEACHER', NOW), { ...input, results: ids.slice(0, 15).map((studentId) => ({ studentId, result: 'PASSED' })) }),
    recordRecitations(at(second, 'TEACHER', NOW), { ...input, results: ids.slice(5).toReversed().map((studentId) => ({ studentId, result: 'NOT_PASSED' })) }),
  ])).map(ok)
  expect([a.saved.length + b.saved.length, a.refused.length + b.refused.length]).toEqual([20, 10])
  expect(await db.semesterRecitation.count({ where: { studentId: { in: ids } } })).toBe(20)
})

it('many random changes at the same time: no deadlock, no lost change, results always fit the grades', async () => {
  const s = await gradeSchool(10), single = await klass(s.yearId, 1, []), r = random(Number(process.env.SEED ?? 5))
  for (const [i, a] of s.students.entries()) for (const k of [0, 1]) await fill(s, a, k, [1 + (i + k) % 2, 2], '15')
  await release(s, s.offerings[0], NOW, s.students.slice(0, 8).map((a) => a.e[0]))
  // The second offering becomes a subject-only class for the odd students: its result follows the grades
  await db.classSubject.create({ data: { classId: single.id, offeringId: s.offerings[1], subjectId: (await db.offering.findUniqueOrThrow({ where: { id: s.offerings[1] } })).subjectId, semester: 'SECOND' } })
  const only: string[] = []
  for (const a of s.students.filter((_, i) => i % 2 === 1)) {
    const action = await db.studentAction.create({ data: { studentId: a.id, recordedById: s.admin, createdAt: NOW } })
    const m = await db.classMembership.create({ data: { studentId: a.id, classId: single.id, kind: 'SUBJECT_ONLY', startedOn: new Date('2026-09-01'), startActionId: action.id, openedAt: NOW } })
    await db.enrollment.update({ where: { id: a.e[1] }, data: { membershipId: m.id } }); only.push(m.id)
  }
  const saved: Record<string, number> = {}, steps: [string, () => Promise<string>][] = [
    ['release', async () => { const o = r.pick(s.offerings); const list = await ready(o); return push((confirmed) => releaseGrades(admin(s), { offerings: [{ offeringId: o, ready: list }], confirmed })) }],
    ['release both', async () => { const lists = await Promise.all(s.offerings.toReversed().map(async (offeringId) => ({ offeringId, ready: await ready(offeringId) }))); return push((confirmed) => releaseGrades(admin(s), { offerings: lists, confirmed })) }],
    ['end', () => { const a = r.pick(s.students); return push((confirmed) => endRelease(admin(s), { enrollmentIds: a.e, confirmed })) }],
    ['admin grade', async () => {
      const id = r.pick(r.pick(s.students).e), [e] = await loadFacts(db, [id], NOW), part = r.pick([ACTIVITIES, e.offering.exams[0]?.id ?? ACTIVITIES]), value = r.pick(['0', '20', '10', '20'])
      return push((confirmed) => saveAdminGrade(admin(s), { enrollmentId: id, part, seen: String(e.entered.get(part)?.number ?? 0), value, confirmed }))
    }],
    ['points', async () => { const x = r.pick(Object.values(s.exams)); const [q] = await db.examQuestion.findMany({ where: { examId: x.final } }); return push((confirmed) => setPoints(admin(s), { examId: x.final, seen: { [q.id]: q.points.toString() }, points: String(r.int(1, 40)), confirmed })) }],
    ['percentages', async () => {
      const o = r.pick(s.offerings), row = await db.offering.findUniqueOrThrow({ where: { id: o }, include: { exams: { where: { cancelledAt: null } } } })
      const seen = { activities: row.activitiesPercentage.toString(), exams: Object.fromEntries(row.exams.map((x) => [x.id, x.percentage.toString()])) }
      return push((confirmed) => changePercentages(admin(s), { offeringId: o, seen, wanted: { ...seen, activities: r.pick(['20', '30', '10']) }, confirmed }))
    }],
    ['cancel', () => { const x = r.pick(Object.values(s.exams)); return push((confirmed) => cancelExam(admin(s), { examId: x.midterm, confirmed })) }],
    ['restore', () => { const x = r.pick(Object.values(s.exams)); return push((confirmed) => restoreExam(admin(s), { examId: x.midterm, confirmed })) }],
    ['teacher', async () => {
      const o = r.pick(s.offerings), id = s.students[r.int(0, 9)].e[s.offerings.indexOf(o)], row = await db.offering.findUniqueOrThrow({ where: { id: o } })
      return codes(await saveActivities(at(s.teacher, 'TEACHER', NOW), { offeringId: o, percentage: row.activitiesPercentage.toString(), grades: [{ id, value: r.pick(['5', '9']), seen: [null] }] }))
    }],
    ['structure', async () => { // A student leaves and comes back
      const m = await db.classMembership.findFirst({ where: { studentId: r.pick(s.students).id, kind: 'MAIN' } }), closed = m!.endedOn !== null
      return closed ? push((confirmed) => undoMembership(admin(s), { membershipId: m!.id, confirmed })) : codes(await endMembership(admin(s), { membershipId: m!.id, kind: 'LEFT', reason: 'سفر', endedOn: '2027-05-20' }))
    }],
  ]
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let i = 0; i < 25; i++) { const [name, step] = r.pick(steps), result = await step(); if (result === 'saved') saved[name] = (saved[name] ?? 0) + 1; else if (!['academics.staleData', 'grades.nothingReady', 'grades.valueInvalid', 'gave up'].includes(result)) throw new Error(`${name}: ${result}`) }
  }))
  expect(Object.keys(saved).length).toBe(steps.length)
  const { wrong, facts } = await check(s)
  expect(wrong).toEqual([])
  const members = await db.classMembership.findMany({ where: { id: { in: only } } })
  for (const m of members) {
    const mine = await loadStudentFacts(db, [m.studentId], NOW)
    expect([m.id, m.result]).toEqual([m.id, subjectOnlyResult(mine, m.id)])
  }
  // The last audit entry of a final grade says what the grade is now
  const said = await db.auditLog.findMany({ where: { action: { in: ['subject_grade_released', 'subject_grade_recalculated'] } }, orderBy: { createdAt: 'asc' } })
  const manual = new Set((await db.auditLog.findMany({ where: { action: 'admin_grade_saved' } })).map((l) => (l.details as { enrollmentId: string }).enrollmentId))
  let compared = 0
  for (const e of facts.filter((x) => subjectGrade(x).final && !manual.has(x.id))) {
    const last = said.filter((l) => (l.details as { enrollmentId: string }).enrollmentId === e.id).at(-1)!.details as { grade?: string; new?: string }
    expect(last.new ?? last.grade).toBe(staffText(subjectGrade(e), e.offering.passMark)); compared += 1
  }
  writeFileSync('./storm.json', JSON.stringify({ deadlocks: await db.$queryRaw`SELECT deadlocks::int FROM pg_stat_database WHERE datname = current_database()`, saved, final: facts.filter((e) => subjectGrade(e).final).length, compared }))
})
