import { compareArabic } from '@/lib/arabic'
import { DONE, fail, recordChange, runChange, stopFor, type Change, type Confirmed, type Op, type Outcome } from '@/lib/academics/change'
import { groupWarnings, type Warning, type WarningGroup } from '@/lib/academics/warnings'
import * as rows from '@/lib/db/queries/grade-changes'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import { lockExam } from '@/lib/exams/access'
import { messages } from '@/lib/i18n'
import { settleStudents } from './automatic'
import { exactText, hundredths, readNumber } from './display'
import { confirmedFor, confirmedForAll, placeOf, staffText, toDecision, withGradeEffects } from './effects'
import { compare, decimal, equal, sum, whole, ZERO } from './fraction'
import { lockSubjects } from './locks'
import { entryKey, resultKey, resultKeyOf } from './staff-view'
import { partName } from './student-view'
import {
  ACTIVITIES, countsNowhere, gradeInUse, isReady, partsOf, pendingResults, resultNow, samePoints, subjectGrade, worth, type EnrollmentFact,
} from './subject'

// The changes of admin. The lock order is in question-bank/locks.ts

const adminOnly = (c: Change): Outcome<never> | null => (c.role === 'ADMIN' ? null : fail('auth.actionForbidden'))

// ---- Percentages (2.2 to 2.9) ----

/** `exams` by exam ID, without demo and cancelled exams */
export type Shares = { activities: string; exams: Record<string, string> }
const byPart = ({ activities, exams }: Shares) => new Map([...Object.entries(exams), [ACTIVITIES, activities]])

export const changePercentages: Op<{ offeringId: string; seen: Shares; wanted: Shares } & Confirmed> = (ctx, input) =>
  runChange<null>(ctx, async (c) => {
    const refused = adminOnly(c)
    if (refused) return refused
    const { offeringId, confirmed } = input
    await lockSubjects(c, { offeringIds: [offeringId] })
    const saved = await rows.percentagesOf(c.tx, offeringId)
    const [seen, wanted] = [byPart(input.seen), byPart(input.wanted)]
    // An exam was added or cancelled
    if (!saved || wanted.size !== saved.size || [...saved.keys()].some((key) => !wanted.has(key))) return fail('academics.staleData')

    const changed = new Map<string, string>()
    for (const [key, old] of saved) {
      const value = readNumber(wanted.get(key)!, '100')
      if (!value) return fail('grades.percentageInvalid', key)
      if (equal(decimal(value), decimal(old))) continue
      if (exactText(seen.get(key) ?? '') !== exactText(old)) return fail('academics.staleData')
      changed.set(key, value)
    }
    if (changed.size === 0) return DONE // 15.4

    const exams = [...changed.keys()].filter((key) => key !== ACTIVITIES)
    for (const id of exams.toSorted()) await lockExam(c, id)
    const total = hundredths(sum([...saved].map(([key, old]) => decimal(changed.get(key) ?? old))))
    return withGradeEffects<null>(c, { offeringId }, {
      confirmed, recalculated: true,
      log: (groups) => recordChange(c, [{
        action: 'grade_percentages_changed',
        details: {
          offeringId, old: Object.fromEntries([...changed.keys()].map((key) => [key, exactText(saved.get(key)!)])),
          new: Object.fromEntries(changed), total, warnings: confirmedFor(groups),
        },
      }]),
    }, async () => {
      await rows.savePercentages(c.tx, offeringId, changed)
      return DONE
    })
  }, null)

// ---- Pass mark (5.8 to 5.10) ----

export const changePassMark: Op<{ academicYearId: string; seen: number; passMark: string } & Confirmed> = (ctx, input) =>
  runChange<null>(ctx, async (c) => {
    const refused = adminOnly(c)
    if (refused) return refused
    const { academicYearId, seen, confirmed } = input
    const text = readNumber(input.passMark, '100')
    if (!text || text === '0' || text.includes('.')) return fail('grades.passMarkInvalid', 'passMark')
    const passMark = parseInt(text, 10)
    await lockSubjects(c, { academicYearId })
    const old = await rows.lockPassMark(c.tx, academicYearId)
    if (old === null) return fail('academics.staleData')
    if (old === passMark) return DONE
    if (old !== seen) return fail('academics.staleData')
    return withGradeEffects<null>(c, { academicYearId }, {
      confirmed,
      log: (groups) => recordChange(c, [{
        action: 'pass_mark_changed', details: { academicYearId, old, new: passMark, warnings: confirmedForAll(groups) },
      }]),
    }, async () => {
      await rows.savePassMark(c.tx, academicYearId, passMark)
      return DONE
    })
  }, null)

// ---- Admin grades (3.5, 3.6, 7.1, 7.2) ----

/** One part of one student. An empty value removes the grade of admin. `seen` and `seenResult`: `entry` and `result` of the page (AdminPart) */
export const saveAdminGrade: Op<
  { enrollmentId: string; part: string; seen: string; seenResult: string | null; value: string } & Confirmed
> = (ctx, input) =>
  runChange<null>(ctx, async (c) => {
    const refused = adminOnly(c)
    if (refused) return refused
    const { enrollmentId, confirmed } = input
    await lockSubjects(c, { offeringIds: await rows.offeringsOf(c.tx, [enrollmentId]) })
    const [e] = await loadFacts(c.tx, [enrollmentId], c.now)
    const part = e && partsOf(e.offering).find((p) => p.key === input.part)
    if (!e || e.mistake || !part || compare(part.percentage, ZERO) === 0) return fail('academics.staleData')

    const max = hundredths(part.percentage)
    const value = readNumber(input.value, max)
    if (value === undefined) return { ...fail('grades.valueInvalid', 'value'), params: { max } }
    const last = e.entered.get(part.key)
    const had = last?.value ? { points: last.value, total: last.outOf } : null
    // 15.4. An older entry can be out of another percentage, and the page shows what it is worth now
    if (value === null ? !had : had && equal(worth(had, part.percentage), decimal(value))) return DONE
    if (entryKey(e, part.key) !== input.seen) return fail('academics.staleData')

    return withGradeEffects<null>(c, { enrollmentIds: [e.id] }, {
      confirmed, refresh: part.exam ? [part.key] : [],
      log: (groups) => recordChange(c, [{
        action: value === null ? 'admin_grade_removed' : 'admin_grade_saved',
        details: {
          ...placeOf(e), part: part.key, old: had && hundredths(had.points), oldOutOf: had && hundredths(had.total),
          new: value, outOf: max, warnings: confirmedFor(groups, e.studentId),
        },
      }]),
    }, async () => {
      const by = { by: c.actorId!, now: c.now }
      // Admin saw this result on the page, so it does not come to the list of 7.5. One that came out since then does, and later ones
      const wasSeen = value !== null && resultKeyOf(e, part) === input.seenResult
      const result = wasSeen && part.exam ? resultNow(e, part) : null
      if (result && !result.missing && !samePoints(e.kept.get(part.key), result)) {
        await rows.insertDecisions(c.tx, 'KEPT', [toDecision(e, part.key, result)], by)
      }
      await rows.insertEntry(c.tx, {
        enrollmentId: e.id, offeringId: e.offering.id, examId: part.exam?.id ?? null, number: (last?.number ?? 0) + 1,
        value, outOf: value === null ? hundredths(last!.outOf) : max,
      }, by)
      return DONE
    })
  }, null)

/** 6.6: counts what is missing as 0. `missing`: the parts that the page showed, by enrollment */
export const fillWithZero: Op<{ offeringId: string; missing: Record<string, string[]> } & Confirmed, { students: number }> = (ctx, input) =>
  runChange<{ students: number }>(ctx, async (c) => {
    const refused = adminOnly(c)
    if (refused) return refused
    const { offeringId, confirmed } = input
    const ids = Object.keys(input.missing)
    if (ids.length === 0 || ids.length > MAX_STUDENTS) return fail('academics.staleData')
    await lockSubjects(c, { offeringIds: [offeringId] })
    const open = new Set((await rows.openEnrollments(c.tx, [offeringId])).map(({ id }) => id))
    if (!ids.every((id) => open.has(id))) return fail('academics.staleData')

    const filled: { e: EnrollmentFact; entry: rows.NewEntry; part: string }[] = []
    for (const e of await loadFacts(c.tx, ids, c.now)) {
      const { missing } = subjectGrade(e)
      if (missing.length === 0) continue // Sent twice, or somebody entered the grade in the meantime
      const seen = new Set(input.missing[e.id])
      if (e.releasedAt || seen.size !== missing.length || !missing.every(({ key }) => seen.has(key))) return fail('academics.staleData')
      for (const { key, exam, percentage } of missing) {
        const number = (e.entered.get(key)?.number ?? 0) + 1
        filled.push({ e, part: key, entry: {
          enrollmentId: e.id, offeringId, examId: exam?.id ?? null, number, value: '0', outOf: hundredths(percentage),
        } })
      }
    }
    const done = { success: true, data: { students: ids.length } } as const
    if (filled.length === 0) return done
    // No grade is final here, but a student sees the 0 at once when the results of the exam are out (7.2, 12.3)
    return withGradeEffects<{ students: number }>(c, { enrollmentIds: [...new Set(filled.map(({ e }) => e.id))] }, {
      confirmed,
      log: (groups) => recordChange(c, filled.map(({ e, part, entry }) => ({
        action: 'admin_grade_saved',
        details: {
          ...placeOf(e), part, old: null, oldOutOf: null, new: '0', outOf: entry.outOf, missing: true,
          warnings: confirmedFor(groups, e.studentId),
        },
      }))),
    }, async () => {
      await rows.insertEntries(c.tx, filled.map(({ entry }) => entry), { by: c.actorId!, now: c.now })
      return done
    })
  }, null)

// ---- Release of the subject grades (Requirement 6) ----

/** The limits of one request (design 11.4) */
export const MAX_OFFERINGS = 60
export const MAX_STUDENTS = 1000

/** `ready`: the enrollments that the dialog showed as ready, without those that admin took out (6.4) */
export const releaseGrades: Op<{ offerings: { offeringId: string; ready: string[] }[] } & Confirmed, { released: number }> = (ctx, input) =>
  runChange<{ released: number }>(ctx, async (c) => {
    const refused = adminOnly(c)
    if (refused) return refused
    const { offerings, confirmed } = input
    const offeringIds = offerings.map(({ offeringId }) => offeringId)
    const wanted = new Map(offerings.flatMap(({ offeringId, ready }) => ready.map((id) => [id, offeringId] as const)))
    if (wanted.size === 0) return fail('grades.nothingReady') // 6.7
    const isTwice = new Set(offeringIds).size !== offeringIds.length || wanted.size !== offerings.flatMap(({ ready }) => ready).length
    if (isTwice || offeringIds.length > MAX_OFFERINGS || wanted.size > MAX_STUDENTS) return fail('academics.staleData')

    await lockSubjects(c, { offeringIds })
    const open = await rows.openEnrollments(c.tx, offeringIds)
    const offeringOf = new Map(open.map((row) => [row.id, row.offeringId]))
    if ([...wanted].some(([id, offeringId]) => offeringOf.get(id) !== offeringId)) return fail('academics.staleData')
    const facts = await loadFacts(c.tx, open.filter(({ released }) => !released).map(({ id }) => id), c.now)
    const chosen = facts.filter(({ id }) => wanted.has(id)) // The others are released already
    if (!chosen.every((e) => isReady(e))) return fail('academics.staleData')
    if (chosen.length === 0) return { success: true, data: { released: 0 } }

    const groups = releaseWarnings(chosen, facts)
    const stopped = stopFor(c, groups, confirmed)
    if (stopped) return stopped
    const by = { by: c.actorId!, now: c.now }
    // 3.7: from now on, these points count
    await rows.insertDecisions(c.tx, 'USED', chosen.flatMap((e) => partsOf(e.offering).flatMap((p) =>
      !p.exam || compare(p.percentage, ZERO) === 0 || e.entered.get(p.key)?.value ? [] : [toDecision(e, p.key, resultNow(e, p)!)]
    )), by)
    await rows.insertReleases(c.tx, chosen.map(({ id }) => id), by)
    await recordChange(c, chosen.map((e) => {
      // The points that were just written down, so nothing needs to be loaded again. `e.used` still has those of an earlier release
      const grade = subjectGrade({ ...e, used: new Map(), releasedAt: c.now })
      return {
        action: 'subject_grade_released',
        details: {
          ...placeOf(e), grade: staffText(grade, e.offering.passMark), passed: grade.passed,
          warnings: confirmedFor(groups, e.offering.id),
        },
      }
    }))
    const students = [...new Set(chosen.map(({ studentId }) => studentId))]
    c.afterCommit.push(() => settleStudents(students, c.clock)) // 10.12: the release is saved first
    return { success: true, data: { released: chosen.length } }
  }, null)

/** W46 to W48 and W56, one group for each offering, so admin sees which one it is. `facts`: everybody without a release */
function releaseWarnings(chosen: EnrollmentFact[], facts: EnrollmentFact[]): WarningGroup[] {
  const offerings = [...new Map(chosen.map(({ offering }) => [offering.id, offering])).values()]
  return offerings.sort((a, b) => (a.id < b.id ? -1 : 1)).flatMap((o) => {
    const students = facts.filter((e) => e.offering.id === o.id)
    const parts = partsOf(o).filter((p) => compare(p.percentage, ZERO) > 0)
    const total = sum(parts.map((p) => p.percentage))
    const notReady = students.filter((e) => !isReady(e)).length
    const warnings: Warning[] = []
    if (!equal(total, whole(100))) warnings.push({ code: 'W46', params: { total: hundredths(total) } })
    if (notReady > 0) warnings.push({ code: 'W47', params: { count: notReady } })
    for (const p of parts) {
      if (!p.exam || p.exam.released) continue
      // Nobody can take a draft, so there are no results to wait for: often the exam was on paper
      warnings.push({ code: p.exam.published ? 'W48' : 'W56', params: { exam: partName(p), subject: o.subject } })
    }
    // Two offerings can have the same subject. Then their classes tell which one it is
    const classes = [...new Set(students.map((e) => e.className))].sort(compareArabic).join(messages.ui.listSeparator)
    const isAlone = offerings.every((x) => x === o || x.subject !== o.subject)
    return groupWarnings({ id: o.id, name: isAlone ? o.subject : `${o.subject} (${classes})` }, warnings)
  })
}

/** 6.10. The grades are partial again, and open for teachers */
export const endRelease: Op<{ enrollmentIds: string[] } & Confirmed> = (ctx, input) =>
  runChange<null>(ctx, async (c) => {
    const refused = adminOnly(c)
    if (refused) return refused
    const ids = [...new Set(input.enrollmentIds)]
    if (ids.length === 0 || ids.length > MAX_STUDENTS) return fail('academics.staleData')
    await lockSubjects(c, { offeringIds: await rows.offeringsOf(c.tx, ids) })
    const facts = await loadFacts(c.tx, ids, c.now)
    if (facts.length !== ids.length) return fail('academics.staleData')
    const open = facts.filter((e) => e.releasedAt).map(({ id }) => id)
    if (open.length === 0) return DONE // Sent twice
    return withGradeEffects<null>(c, { enrollmentIds: open }, { confirmed: input.confirmed, endsReleases: true }, async () => {
      await rows.endReleases(c.tx, open, { by: c.actorId!, now: c.now })
      return DONE
    })
  }, null)

// ---- Results that wait for a decision (7.5, 7.6) ----

/** `use`: take the result, otherwise keep the grade in use. `result`: resultKey() of the list. Another one now: nothing is saved */
export const decideResult: Op<{ enrollmentId: string; examId: string; use: boolean; result: string } & Confirmed> = (ctx, input) =>
  runChange<null>(ctx, async (c) => {
    const refused = adminOnly(c)
    if (refused) return refused
    const { enrollmentId, examId, use, confirmed } = input
    await lockSubjects(c, { offeringIds: await rows.offeringsOf(c.tx, [enrollmentId]) })
    const [e] = await loadFacts(c.tx, [enrollmentId], c.now)
    const part = e && partsOf(e.offering).find((p) => p.key === examId)
    if (!e || !part?.exam) return fail('academics.staleData')
    const waiting = pendingResults(e).find((x) => x.part.key === examId)
    if (!waiting) {
      // Sent twice: the same decision is saved already
      const decided = use ? gradeInUse(e, part) : e.kept.get(examId)
      const isSaved = decided && !(use && e.entered.get(examId)?.value) && resultKey(decided) === input.result
      return isSaved && !countsNowhere(e) ? DONE : fail('academics.staleData')
    }
    const { result, inUse } = waiting
    if (resultKey(result) !== input.result) return fail('academics.staleData')

    const by = { by: c.actorId!, now: c.now }
    const details = {
      ...placeOf(e), examId, attemptId: result.attemptId, movedFromId: result.movedFromId,
      points: hundredths(result.points), total: hundredths(result.total),
      // The grade in use until now (15.2)
      old: inUse && hundredths(inUse.points), oldOutOf: inUse && hundredths(inUse.total),
    }
    if (!use) {
      await rows.insertDecisions(c.tx, 'KEPT', [toDecision(e, examId, result)], by)
      await recordChange(c, [{ action: 'exam_result_declined', details }])
      return DONE
    }
    const last = e.entered.get(examId)
    return withGradeEffects<null>(c, { enrollmentIds: [e.id] }, {
      confirmed, refresh: [examId],
      log: (groups) => recordChange(c, [{
        action: 'exam_result_accepted', details: { ...details, warnings: confirmedFor(groups, e.studentId) },
      }]),
    }, async () => {
      if (last?.value) {
        await rows.insertEntry(c.tx, {
          enrollmentId: e.id, offeringId: e.offering.id, examId, number: last.number + 1, value: null, outOf: hundredths(last.outOf),
        }, by)
      }
      return DONE
    })
  }, null)
