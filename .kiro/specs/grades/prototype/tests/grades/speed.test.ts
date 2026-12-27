import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { db } from '@/lib/db'
import { hebronDay } from '@/lib/academics/calendar'
import { loadStudents } from '@/lib/academics/state'
import { loadFacts, loadStudentFacts } from '@/lib/db/queries/grade-facts'
import { readyEnrollments, waitingForResult, waitingResults } from '@/lib/db/queries/grade-lists'
import { changePercentages, releaseGrades } from '@/lib/grades/operations'
import { resultsByHand } from '@/lib/grades/automatic'
import { mainSituation, subjectOnlyChanges } from '@/lib/grades/situation'
import { adminRow } from '@/lib/grades/staff-view'
import { studentPage } from '@/lib/grades/student-view'
import { isReady, pendingResults } from '@/lib/grades/subject'
import { NOW, randomWorld } from './random-world'

it('the lists of admin find everybody, and the time of the pages', async () => {
  const w = await randomWorld(21, 1000), today = hebronDay(NOW), times: Record<string, string> = { world: JSON.stringify(w.counts) }
  const timed = async <T>(name: string, run: () => Promise<T>) => {
    let last: T, best = Infinity
    for (let i = 0; i < 3; i++) { const t = performance.now(); last = await run(); best = Math.min(best, performance.now() - t) }
    times[name] = `${Math.round(best)} ms`; return last!
  }
  const lists = await timed('the three lists together', async () => [await readyEnrollments(db, NOW), await waitingResults(db, NOW), await waitingForResult(db, NOW, today)] as const)
  // The same without the candidates: every enrollment and every student
  const all = await loadStudentFacts(db, w.students, NOW), mine = Map.groupBy(all, (f) => f.studentId), states = await loadStudents(db, w.students)
  const byHand = await resultsByHand(db, w.students)
  const id = (e: { id: string }) => e.id
  expect(lists[0].map(id).sort()).toEqual(all.filter((e) => isReady(e)).map(id).sort())
  const key = (p: ReturnType<typeof pendingResults>[number]) => `${p.enrollment.id} ${p.part.key}`
  expect(lists[1].map(key).sort()).toEqual(all.flatMap(pendingResults).map(key).sort())
  expect(lists[2].map((x) => x.studentId).sort()).toEqual(w.students.filter((s) => mainSituation(states.get(s)!, mine.get(s) ?? [], today).state !== 'NOT_YET' || subjectOnlyChanges(states.get(s)!, mine.get(s) ?? [], byHand).length > 0).sort())
  times.found = lists.map((l) => l.length).join(' ')

  const [big] = await db.$queryRaw<{ id: string; count: number }[]>`SELECT offering_id AS id, count(*)::int AS count FROM enrollments GROUP BY 1 ORDER BY 2 DESC LIMIT 1`
  const rows = (await db.enrollment.findMany({ where: { offeringId: big.id }, select: { id: true } })).map(id)
  await timed(`one offering with ${big.count} students`, async () => (await loadFacts(db, rows, NOW)).map(adminRow))
  await timed('the page of a student', async () => { const s = w.students[0]; return studentPage((await loadStudents(db, [s])).get(s)!, await loadStudentFacts(db, [s], NOW), today) })
  const ctx = { actor: { id: w.admin, role: 'ADMIN' as const }, ipAddress: null, clock: () => NOW }
  const offering = await db.offering.findUniqueOrThrow({ where: { id: big.id }, include: { exams: { where: { type: { not: 'DEMO' }, cancelledAt: null } } } })
  const seen = { activities: offering.activitiesPercentage.toString(), exams: Object.fromEntries(offering.exams.map((x) => [x.id, x.percentage.toString()])) }
  const wanted = { ...seen, activities: seen.activities === '25' ? '26' : '25' }
  const first = await timed('changed percentages: the dialog', () => changePercentages(ctx, { offeringId: big.id, seen, wanted, confirmed: [] }))
  if (first.success || !('warnings' in first)) throw new Error(JSON.stringify(first).slice(0, 300))
  const t = performance.now()
  expect((await changePercentages(ctx, { offeringId: big.id, seen, wanted, confirmed: first.warnings.map((g) => g.fingerprint) })).success).toBe(true)
  times['changed percentages: saved, with the results of these students'] = `${Math.round(performance.now() - t)} ms`
  const byOffering = Map.groupBy((await readyEnrollments(db, NOW)), (e) => e.offering.id), offerings = [...byOffering].slice(0, 60).map(([offeringId, l]) => ({ offeringId, ready: l.map(id) }))
  const ask = await releaseGrades(ctx, { offerings, confirmed: [] }), t2 = performance.now()
  const saved = await releaseGrades(ctx, { offerings, confirmed: 'warnings' in ask ? ask.warnings.map((g) => g.fingerprint) : [] })
  expect(saved.success).toBe(true)
  times[`release of ${offerings.length} offerings with ${offerings.flatMap((o) => o.ready).length} students, with their results`] = `${Math.round(performance.now() - t2)} ms`
  const members = await db.classMembership.count({ where: { resultAction: { recordedById: null }, resultAt: { gte: NOW } } })
  times['results recorded by these changes'] = String(members)
  writeFileSync('./speed.json', JSON.stringify(times, null, 1))
})
