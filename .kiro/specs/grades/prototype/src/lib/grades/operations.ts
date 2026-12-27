import { randomUUID } from 'node:crypto'
import { fail, recordChange, runChange, type Change, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { hebronDay } from '@/lib/academics/calendar'
import { groupWarnings, type Warning, type WarningGroup } from '@/lib/academics/warnings'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import { lockBank, stopFor } from '@/lib/exams/access'
import { settleStudents } from './automatic'
import { hundredths, readNumber } from './display'
import { enrollmentsOf, plain, saveUsed, staffText, toDecimal, withGradeEffects, withoutNames, type Entry } from './effects'
import { add, compare, decimal, equal, sum, ZERO } from './fraction'
import { partName } from './student-view'
import { ACTIVITIES, isReady, partsOf, pendingResults, resultNow, samePoints, subjectGrade, type EnrollmentFact, type Part } from './subject'

type Confirmed = { confirmed: string[] }
const done = { success: true as const, data: null }
const adminOnly = (c: Change) => (c.role === 'ADMIN' ? null : fail('auth.actionForbidden'))

/** The lock of all grades: the subjects, in the order of their IDs. Exams use the same one (QE §6.1), so nothing in here can change */
export async function lockSubjects(c: Change, where: { offeringIds: string[] } | { academicYearId: string } | { studentId: string }): Promise<void> {
  const ids = 'offeringIds' in where ? where.offeringIds : []
  const yearId = 'academicYearId' in where ? where.academicYearId : null, studentId = 'studentId' in where ? where.studentId : null
  await c.tx.$queryRaw`SELECT 1 FROM subjects WHERE id IN (
      SELECT o.subject_id FROM offerings o WHERE o.id = ANY(${ids}::uuid[]) OR o.academic_year_id = ${yearId}::uuid
        OR o.id IN (SELECT e.offering_id FROM enrollments e WHERE e.student_id = ${studentId}::uuid))
    ORDER BY id FOR NO KEY UPDATE`
  c.now = c.clock(); c.today = hebronDay(c.now)
}

// ---------------------------------------------------------------- Percentages and pass mark (2, 5.8 to 5.10)

export type Shares = { activities: string; exams: Record<string, string> }
export const changePercentages = (ctx: ChangeContext, input: { offeringId: string; seen: Shares; wanted: Shares } & Confirmed) => runChange<null>(ctx, async (c): Promise<Outcome<null>> => {
  const refused = adminOnly(c)
  if (refused) return refused
  const offering = await c.tx.offering.findUnique({ where: { id: input.offeringId }, select: { subjectId: true } })
  if (!offering || !(await lockBank(c, offering.subjectId))) return fail('academics.staleData')
  const now = await c.tx.offering.findUniqueOrThrow({ where: { id: input.offeringId }, include: { exams: { where: { type: { not: 'DEMO' }, cancelledAt: null }, orderBy: { id: 'asc' } } } })
  const saved: Record<string, string> = { [ACTIVITIES]: now.activitiesPercentage.toString(), ...Object.fromEntries(now.exams.map((x) => [x.id, x.percentage.toString()])) }
  const flat = (s: Shares): Record<string, string> => ({ ...s.exams, [ACTIVITIES]: s.activities })
  const seen = flat(input.seen), wanted = flat(input.wanted), next: Record<string, string> = {}
  if (Object.keys(wanted).sort().join() !== Object.keys(saved).sort().join()) return fail('academics.staleData') // An exam was added or cancelled
  for (const key of Object.keys(saved)) {
    const value = readNumber(wanted[key], '100')
    if (!value) return fail('grades.percentageInvalid', key)
    if (equal(decimal(value), decimal(saved[key]))) continue
    if (seen[key] === undefined || !equal(decimal(seen[key]), decimal(saved[key]))) return fail('academics.staleData')
    next[key] = value
  }
  const keys = Object.keys(next)
  if (keys.length === 0) return done // 15.4
  const total = hundredths(sum(Object.keys(saved).map((k) => decimal(next[k] ?? saved[k]))))
  return withGradeEffects<null>(c, await enrollmentsOf(c, { offeringId: input.offeringId }), { confirmed: input.confirmed, recalculated: true, log: (w) => recordChange(c, [{
    action: 'grade_percentages_changed', details: { offeringId: input.offeringId, old: Object.fromEntries(keys.map((k) => [k, saved[k]])), new: next, total, warnings: plain(w) },
  }]) }, async () => {
    if (next[ACTIVITIES]) await c.tx.offering.update({ where: { id: input.offeringId }, data: { activitiesPercentage: next[ACTIVITIES] } })
    for (const id of keys.filter((k) => k !== ACTIVITIES)) await c.tx.exam.update({ where: { id }, data: { percentage: next[id] } })
    return done
  })
}, null)

export const changePassMark = (ctx: ChangeContext, input: { academicYearId: string; seen: number; passMark: string } & Confirmed) => runChange<null>(ctx, async (c): Promise<Outcome<null>> => {
  const refused = adminOnly(c)
  if (refused) return refused
  const text = readNumber(input.passMark, '100')
  if (!text || !/^\d+$/.test(text) || text === '0') return fail('grades.passMarkInvalid', 'passMark')
  await lockSubjects(c, { academicYearId: input.academicYearId })
  const year = await c.tx.academicYear.findUnique({ where: { id: input.academicYearId } })
  if (!year) return fail('academics.staleData')
  if (year.passMark === Number(text)) return done
  if (year.passMark !== input.seen) return fail('academics.staleData')
  return withGradeEffects<null>(c, await enrollmentsOf(c, { academicYearId: year.id }), { confirmed: input.confirmed, log: (w) => recordChange(c, [{
    action: 'pass_mark_changed', details: { academicYearId: year.id, old: year.passMark, new: Number(text), warnings: plain(w) },
  }]) }, async () => {
    await c.tx.academicYear.update({ where: { id: year.id }, data: { passMark: Number(text) } })
    return done
  })
}, null)

// ---------------------------------------------------------------- Admin grades (3.5, 3.6, 4.2, 6.6, 7.1, 7.2)

async function lockEnrollments(c: Change, ids: string[]): Promise<EnrollmentFact[] | null> {
  const rows = await c.tx.enrollment.findMany({ where: { id: { in: ids } }, select: { offeringId: true } })
  await lockSubjects(c, { offeringIds: [...new Set(rows.map((r) => r.offeringId))] })
  const facts = await loadFacts(c.tx, [...new Set(ids)].sort(), c.now)
  return facts.length === new Set(ids).size ? facts : null
}
/** The next row of one part. `value` null: cleared or removed */
export async function enter(c: Change, e: EnrollmentFact, part: Part, value: string | null) {
  const outOf = value === null ? e.entered.get(part.key)!.outOf : part.percentage
  await c.tx.enteredGrade.create({ data: {
    id: randomUUID(), enrollmentId: e.id, offeringId: e.offering.id, examId: part.exam?.id ?? null, number: (e.entered.get(part.key)?.number ?? 0) + 1,
    value, outOf: toDecimal(outOf), savedById: c.actorId!, savedAt: c.now,
  } })
}
const partOf = (e: EnrollmentFact, key: string) => partsOf(e.offering).find((p) => p.key === key)
export const seenKey = (e: EnrollmentFact, key: string) => String(e.entered.get(key)?.number ?? 0)
const who = (e: EnrollmentFact) => ({ studentId: e.studentId, enrollmentId: e.id, offeringId: e.offering.id, classId: e.classId })

/** One part of one student. `value` empty: "إزالة علامة الإدارة". `seen`: the number of the entry that the page showed */
export const saveAdminGrade = (ctx: ChangeContext, input: { enrollmentId: string; part: string; seen: string; value: string } & Confirmed) => runChange<null>(ctx, async (c): Promise<Outcome<null>> => {
  const refused = adminOnly(c)
  if (refused) return refused
  const [e] = await lockEnrollments(c, [input.enrollmentId]) ?? []
  const part = e && partOf(e, input.part)
  if (!e || !part || e.mistake || compare(part.percentage, ZERO) === 0) return fail('academics.staleData') // 3.5: only a part
  const value = readNumber(input.value, toDecimal(part.percentage))
  if (value === undefined) return { ...fail('grades.valueInvalid', 'value'), params: { max: hundredths(part.percentage) } }
  const had = e.entered.get(part.key)
  const same = value === null ? !had?.value : had?.value && equal(had.value, decimal(value)) && equal(had.outOf, part.percentage)
  if (same) return done
  if (seenKey(e, part.key) !== input.seen) return fail('academics.staleData')
  const refresh = part.exam ? [part.exam.id] : []
  return withGradeEffects<null>(c, await enrollmentsOf(c, { enrollmentIds: [e.id] }), { confirmed: input.confirmed, refresh, log: (w) => recordChange(c, [{
    action: value === null ? 'admin_grade_removed' : 'admin_grade_saved', details: {
      ...who(e), part: part.key, old: had?.value ? toDecimal(had.value) : null, oldOutOf: had?.value ? toDecimal(had.outOf) : null,
      new: value, outOf: hundredths(part.percentage), warnings: plain(w, e.studentId),
    } }]) }, async () => {
    // A result that is there already was seen on this page, so it does not come to the list of 7.5
    const result = value !== null && part.exam ? resultNow(e, part) : null
    if (result && !result.missing && !samePoints(e.kept.get(part.key), result)) await saveUsed(c, [{ e, examId: part.key, grade: { ...result, kind: 'KEPT', number: 0 } }], 'KEPT')
    await enter(c, e, part, value)
    return done
  })
}, null)

/** 6.6. `missing`: the parts that the page showed for each student */
export const fillWithZero = (ctx: ChangeContext, input: { offeringId: string; missing: Record<string, string[]> }) => runChange<{ students: number }>(ctx, async (c) => {
  const refused = adminOnly(c)
  if (refused) return refused
  const facts = await lockEnrollments(c, Object.keys(input.missing))
  if (!facts || facts.length === 0 || facts.some((e) => e.offering.id !== input.offeringId || e.endedOn || e.mistake)) return fail('academics.staleData')
  const entries: Entry[] = []
  for (const e of facts) {
    const missing = subjectGrade(e).missing
    if (missing.length === 0) continue // Sent twice, or complete in the meantime
    if (missing.map((p) => p.key).sort().join() !== [...input.missing[e.id]].sort().join()) return fail('academics.staleData')
    for (const part of missing) {
      await enter(c, e, part, '0')
      entries.push({ action: 'admin_grade_saved', details: { ...who(e), part: part.key, old: null, new: '0', outOf: hundredths(part.percentage), missing: true } })
    }
  }
  await recordChange(c, entries)
  return { success: true, data: { students: facts.length } }
}, null)

// ---------------------------------------------------------------- Release (Requirement 6)

/** `ready`: for each offering the enrollments that the dialog showed, without those that admin took out */
export const releaseGrades = (ctx: ChangeContext, input: { offerings: { offeringId: string; ready: string[] }[] } & Confirmed) => runChange<{ released: number }>(ctx, async (c) => {
  const refused = adminOnly(c)
  if (refused) return refused
  await lockSubjects(c, { offeringIds: input.offerings.map((o) => o.offeringId) })
  const groups: WarningGroup[] = [], release: EnrollmentFact[] = []
  for (const { offeringId, ready } of input.offerings.toSorted((a, b) => a.offeringId.localeCompare(b.offeringId))) {
    const rows = await c.tx.enrollment.findMany({ where: { offeringId, endedOn: null, membership: { mistakeActionId: null } }, select: { id: true } })
    const facts = await loadFacts(c.tx, rows.map((r) => r.id), c.now), chosen = facts.filter((e) => ready.includes(e.id) && !e.releasedAt)
    if (new Set(ready).size !== facts.filter((e) => ready.includes(e.id)).length || !chosen.every((e) => isReady(e))) return fail('academics.staleData')
    if (chosen.length === 0) continue // Sent twice, or everybody was taken out
    release.push(...chosen)
    const o = facts[0].offering, total = hundredths(partsOf(o).reduce((x, p) => add(x, p.percentage), ZERO))
    const notReady = facts.filter((e) => !e.releasedAt && !isReady(e)).length
    const warnings: Warning[] = [
      ...(total !== '100' ? [{ code: 'W46', params: { total } } satisfies Warning] : []),
      ...(notReady > 0 ? [{ code: 'W47', params: { count: notReady } } satisfies Warning] : []),
      ...partsOf(o).flatMap((p): Warning[] => (p.exam && !p.exam.released && compare(p.percentage, ZERO) > 0 ? [{ code: 'W48', params: { exam: partName(p), subject: o.subject } }] : [])),
    ]
    groups.push(...groupWarnings({ id: o.id, name: o.subject }, warnings)) // One group for each offering, so admin can take it out
  }
  if (release.length === 0) {
    return input.offerings.some((o) => o.ready.length > 0) ? { success: true, data: { released: 0 } } : fail('grades.nothingReady') // 6.7
  }
  const stopped = stopFor(c, groups, input.confirmed)
  if (stopped) return stopped
  await saveUsed(c, release.flatMap((e) => partsOf(e.offering).flatMap((p) => {
    if (!p.exam || compare(p.percentage, ZERO) === 0 || e.entered.get(p.key)?.value) return []
    const live = resultNow(e, p)!
    return [{ e, examId: p.key, grade: { ...live, kind: 'USED' as const, number: 0 } }]
  })))
  await c.tx.gradeRelease.createMany({ data: release.map((e) => ({ enrollmentId: e.id, releasedAt: c.now, releasedById: c.actorId! })) })
  await recordChange(c, release.map((e): Entry => {
    const g = subjectGrade({ ...e, releasedAt: c.now })
    return { action: 'subject_grade_released', details: { ...who(e), grade: staffText(g, e.offering.passMark), passed: g.passed, warnings: groups.filter((x) => x.student?.id === e.offering.id).flatMap((x) => x.warnings).map(withoutNames) } }
  }))
  c.afterCommit.push(() => settleStudents([...new Set(release.map((e) => e.studentId))], c.clock)) // 10.12: the release is saved first
  return { success: true, data: { released: release.length } }
}, null)

/** 6.10. Here W51 and W52 only: that students see less is what the action says */
export const endRelease = (ctx: ChangeContext, input: { enrollmentIds: string[] } & Confirmed) => runChange<null>(ctx, async (c): Promise<Outcome<null>> => {
  const refused = adminOnly(c)
  if (refused) return refused
  const facts = await lockEnrollments(c, input.enrollmentIds)
  if (!facts) return fail('academics.staleData')
  const open = facts.filter((e) => e.releasedAt)
  if (open.length === 0) return done // Sent twice
  return withGradeEffects<null>(c, open.map((e) => e.id), { confirmed: input.confirmed, withoutSeen: true, log: async () => {} }, async () => {
    await c.tx.gradeRelease.updateMany({ where: { enrollmentId: { in: open.map((e) => e.id) }, endedAt: null }, data: { endedAt: c.now, endedById: c.actorId! } })
    return done
  })
}, null)

// ---------------------------------------------------------------- Results that wait for a decision (7.5, 7.6)

/** `result`: the attempt and the points that the page showed. Something else now: nothing is saved */
export const decideResult = (ctx: ChangeContext, input: { enrollmentId: string; examId: string; use: boolean; result: { points: string; total: string } } & Confirmed) => runChange<null>(ctx, async (c): Promise<Outcome<null>> => {
  const refused = adminOnly(c)
  if (refused) return refused
  const [e] = await lockEnrollments(c, [input.enrollmentId]) ?? []
  const waiting = e && pendingResults(e).find((p) => p.part.key === input.examId)
  if (!e || !waiting || !equal(waiting.result.points, decimal(input.result.points)) || !equal(waiting.result.total, decimal(input.result.total))) return fail('academics.staleData')
  const { part, result } = waiting
  const details = { ...who(e), examId: part.key, attemptId: result.attemptId, points: toDecimal(result.points), total: toDecimal(result.total) }
  if (!input.use) {
    await saveUsed(c, [{ e, examId: part.key, grade: { ...result, kind: 'KEPT', number: 0 } }], 'KEPT')
    await recordChange(c, [{ action: 'exam_result_declined', details }])
    return done
  }
  return withGradeEffects<null>(c, await enrollmentsOf(c, { enrollmentIds: [e.id] }), { confirmed: input.confirmed, refresh: [part.key], log: (w) => recordChange(c, [{ action: 'exam_result_accepted', details: { ...details, warnings: plain(w, e.studentId) } }]) }, async () => {
    if (e.entered.get(part.key)?.value) await enter(c, e, part, null)
    return done
  })
}, null)

