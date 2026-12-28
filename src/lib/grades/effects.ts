import type { Prisma } from '@/generated/prisma/client'
import type { ExamType } from '@/generated/prisma/enums'
import { compareArabic } from '@/lib/arabic'
import { recordChange, stopFor, type Change, type Outcome } from '@/lib/academics/change'
import { groupWarnings, withoutNames, type GradeChange, type Warning, type WarningGroup } from '@/lib/academics/warnings'
import * as rows from '@/lib/db/queries/grade-changes'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import { settleStudents } from './automatic'
import { hundredths } from './display'
import { equal } from './fraction'
import { partialText, studentSubject, totalText } from './student-view'
import {
  counts, movedGrade, movedIsAwaited, partsOf, resultNow, samePoints, subjectGrade, type EnrollmentFact, type PartGrade, type SubjectGrade,
} from './subject'

export type Options<T> = {
  /** Warnings of the action itself. They come first in the same dialog */
  groups?: WarningGroup[]
  confirmed: string[]
  /** The exams that this change is about: their present results go into final grades. The others stay as they were written down (3.7) */
  refresh?: string[]
  /**
   * For percentages and corrected exams. One audit entry for every final grade that changes (15.1), and a result that
   * waits for a decision of admin goes on waiting (7.5)
   */
  recalculated?: boolean
  /** 6.10: that a student sees less is what the end of a release says, so there is no W49 for it */
  endsReleases?: boolean
  /** Writes the audit entries of the action itself, with every warning that admin confirmed (AS 1.9) */
  log?: (confirmed: WarningGroup[], saved: T) => Promise<void>
}

type Effect = {
  was: EnrollmentFact; e: EnrollmentFact
  old: SubjectGrade; now: SubjectGrade
  /** The student sees another grade than before */
  seen: boolean
}

/**
 * The frame of every change that can change a grade (2.7, 2.8, 2.10, 5.9, 7.2 to 7.4, 7.7). The subjects are locked already.
 * It makes the change, compares all grades before and after, and returns the warnings. Then runChange() takes everything back
 */
export async function withGradeEffects<T, Other extends { success: false } = never>(
  c: Change, scope: rows.Scope, options: Options<T>, change: () => Promise<Outcome<T> | Other>
): Promise<Outcome<T> | Other> {
  // The warnings have the names and grades of other students
  if (c.role !== 'ADMIN') throw new Error('Only a change of admin has these effects')
  const { now } = c // The same moment for both, so time alone changes nothing
  const ids = await rows.affectedEnrollments(c.tx, scope)
  const before = new Map((await loadFacts(c.tx, ids, now)).map((e) => [e.id, e]))
  const outcome = await change()
  if (!outcome.success) return outcome

  const after = await loadFacts(c.tx, ids, now)
  const used = refreshUsed(before, after, options)
  const effects = after.map((e): Effect => {
    // 7.3: a final grade without one of its parts is not final any more
    if (e.releasedAt && !subjectGrade(e).complete) e.releasedAt = null
    const was = before.get(e.id)!
    const [old, grade] = [subjectGrade(was), subjectGrade(e)]
    const [saw, sees] = [shownTo(was, old), shownTo(e, grade)]
    const isEnd = options.endsReleases && was.releasedAt !== null && !e.releasedAt
    return { was, e, old, now: grade, seen: !isEnd && saw !== null && saw !== sees }
  })

  const groups = [...(options.groups ?? []), ...(await effectWarnings(c, effects))]
  const stopped = stopFor(c, groups, options.confirmed)
  if (stopped) return stopped

  await options.log?.(groups, outcome.data)
  const by = { by: c.actorId!, now: c.now }
  const ended = effects.filter(({ was, e }) => was.releasedAt && !e.releasedAt)
  const endedIds = ended.map(({ e }) => e.id)
  await rows.insertDecisions(c.tx, 'USED', used.filter((row) => !endedIds.includes(row.enrollmentId)), by)
  await rows.endReleases(c.tx, endedIds, by)
  await recordChange(c, effects.flatMap((x) => entryOf(x, ended.includes(x), options, groups)))

  const touched = effects.filter(({ old, now: grade }) => old.final !== grade.final || old.passed !== grade.passed)
  if (touched.length > 0) {
    const students = [...new Set(touched.map(({ e }) => e.studentId))]
    c.afterCommit.push(() => settleStudents(students, c.clock))
  }
  return outcome
}

// ---- The results that a final grade uses ----


/**
 * New USED points for the final grades (3.7), also in `after` itself. An exam that does not belong to this change keeps its points,
 * unless it had 0% or was cancelled until now: then it was no part of the final grade, and an old row can be from an earlier release
 */
function refreshUsed(
  before: Map<string, EnrollmentFact>, after: EnrollmentFact[], { refresh = [], recalculated = false }: Options<never>
): rows.NewDecision[] {
  const all = [...before.values(), ...after].flatMap((e) => partsOf(e.offering))
  const types = new Set<ExamType>(all.flatMap((p) => (p.exam && refresh.includes(p.key) ? [p.exam.type] : [])))
  const decisions: rows.NewDecision[] = []
  // An old enrollment before the ones that take its grades
  for (const e of after.toSorted((a, b) => depth(a) - depth(b))) {
    if (!e.releasedAt) continue
    const old = partsOf(before.get(e.id)!.offering)
    for (const p of partsOf(e.offering)) {
      if (!p.exam || !counts(p) || e.entered.get(p.key)?.value) continue
      const isNew = !old.some((x) => x.key === p.key && counts(x))
      const had = isNew ? undefined : e.used.get(p.key)
      const direct = refresh.includes(p.key)
      if (had && !direct && !(had.movedFromId && types.has(p.exam.type))) continue
      const moved = had?.movedFromId ? movedGrade(e, p) : null
      const live = (!direct && moved) || resultNow(e, p)
      if (!live) {
        // 3.3: only an own makeup exam hides the result, here or in the old class, so the final grade stays as it was
        const isHidden = (p.exam.released && e.results.get(p.key)?.visible === false) || (!had?.attemptId && movedIsAwaited(e, p))
        if (!isHidden) e.used.delete(p.key)
        continue
      }
      // Another attempt arrived after the release. It waits for a decision, and a correction is none
      const isOther = had && (had.attemptId !== live.attemptId || had.movedFromId !== live.movedFromId)
      const isGone = had?.movedFromId && !moved && !movedIsAwaited(e, p) // For example the exam of the old class was cancelled
      if (recalculated && isOther && !isGone) continue
      if (!samePoints(had, live)) decisions.push(toDecision(e, p.key, live))
      e.used.set(p.key, { ...live, kind: 'USED', number: 0 })
    }
  }
  return decisions
}
const depth = (e: EnrollmentFact): number => (e.transferredFrom ? 1 + depth(e.transferredFrom) : 0)

/** The points have at most 2 decimals, so nothing is lost */
export const toDecision = (
  e: EnrollmentFact, examId: string, { attemptId, movedFromId, points, total }: PartGrade
): rows.NewDecision => ({
  enrollmentId: e.id, offeringId: e.offering.id, examId, attemptId, movedFromId, points: hundredths(points), total: hundredths(total),
})

// ---- Warnings and entries ----

/** For staff: the grade as the dialog and the audit log show it */
export const staffText = (g: SubjectGrade, passMark: number): string => (g.final ? totalText(g, passMark) : partialText(g.parts)) ?? '-'

/** What a student sees of the grade, to compare it. Null: no grade yet, so nothing that could change */
function shownTo(e: EnrollmentFact, g: SubjectGrade): string | null {
  const view = studentSubject(e, g)
  if (!view || view.state === 'MOVED' || !view.grade) return null
  return JSON.stringify([view.state, view.grade, view.passed, view.parts.filter((p) => p.grade && !p.notCounted)])
}

const sameGrade = ({ old, now }: Pick<Effect, 'old' | 'now'>) =>
  old.final === now.final && old.passed === now.passed && equal(old.value, now.value) && equal(old.total, now.total)

async function effectWarnings(c: Change, effects: Effect[]): Promise<WarningGroup[]> {
  const seen = effects.filter((x) => x.seen)
  const finals = effects.filter((x) => x.old.final && !sameGrade(x))
  const crossing = finals.filter((x) => x.now.final && x.old.passed !== x.now.passed)
  const partial = finals.filter((x) => !x.now.final)
  if (seen.length + finals.length === 0) return []

  const names = await rows.namesOf(c.tx, [...new Set([...seen, ...finals].map(({ e }) => e.studentId))])
  const students = seen
    .map(({ was, e, old, now }): GradeChange => ({
      name: names.get(e.studentId)!, old: staffText(old, was.offering.passMark), new: staffText(now, e.offering.passMark),
    }))
    .sort((a, b) => compareArabic(a.name, b.name) || compareArabic(a.old, b.old) || compareArabic(a.new, b.new))
  const count = (list: Effect[]) => new Set(list.map(({ e }) => e.studentId)).size
  const general: Warning[] = []
  if (seen.length > 0) general.push({ code: 'W49', params: { count: count(seen), students } })
  if (crossing.length > 0) general.push({ code: 'W50', params: { count: count(crossing) } })
  if (partial.length > 0) general.push({ code: 'W51', params: { count: count(partial) } })

  // 7.8: the year result stays, so admin learns of it. One group for each student
  const results = await rows.mainResults(c.tx, finals.map(({ e }) => e.studentId))
  const recorded = new Map(finals.flatMap(({ e }) => {
    const label = results.get(`${e.studentId} ${e.offering.yearId}`)
    return label ? [[e.studentId, label] as const] : []
  }))
  const perStudent = [...recorded]
    .map(([id, label]) => ({ id, name: names.get(id)!, label }))
    .sort((a, b) => compareArabic(a.name, b.name) || compareArabic(a.id, b.id))
    .flatMap(({ label, ...student }) => groupWarnings(student, [{ code: 'W52', params: { label } }]))
  return [...groupWarnings(null, general), ...perStudent]
}

/**
 * The confirmed warnings for an audit entry: the general ones and those of this student (15.2). The names and grades of
 * W49 do not belong into the entry of one student, and the number says the same
 */
export const confirmedFor = (groups: WarningGroup[], studentId?: string): Prisma.InputJsonObject[] =>
  groups
    .filter(({ student }) => !student || student.id === studentId)
    .flatMap(({ warnings }) => warnings)
    .map(withoutNames)

/** For one entry about many students, without entries of their own: the warnings of each student, with the ID and no name (AS 1.9) */
export const confirmedForAll = (groups: WarningGroup[]): Prisma.InputJsonObject[] =>
  groups.flatMap((group) => confirmedFor([group], group.student?.id).map((w) => (group.student ? { ...w, studentId: group.student.id } : w)))

export const placeOf = (e: EnrollmentFact) => ({
  studentId: e.studentId, enrollmentId: e.id, offeringId: e.offering.id, classId: e.classId,
})
type Entry = Parameters<typeof recordChange>[1][number]

/**
 * The grade of an open release, also of a student who is out of the class: undoing that brings this final grade back, so a
 * correction in the meantime needs its entry too
 */
const releasedGrade = (e: EnrollmentFact) => subjectGrade({ ...e, endedOn: null, mistake: false })

function entryOf(effect: Effect, ended: boolean, { recalculated }: Options<never>, groups: WarningGroup[]): Entry[] {
  const { was, e } = effect
  let { old, now } = effect
  if (!ended) {
    if (!recalculated || !was.releasedAt || !e.releasedAt) return []
    if (e.endedOn || e.mistake) [old, now] = [releasedGrade(was), releasedGrade(e)]
    if (!old.final || !now.final || sameGrade({ old, now })) return []
  }
  return [{
    action: ended ? 'subject_grade_release_ended' : 'subject_grade_recalculated',
    details: {
      ...placeOf(e), old: staffText(old, was.offering.passMark), new: staffText(now, e.offering.passMark),
      warnings: confirmedFor(groups, e.studentId),
    },
  }]
}
