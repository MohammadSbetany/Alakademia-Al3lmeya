import { randomUUID } from 'node:crypto'
import type { ExamType } from '@/generated/prisma/enums'
import type { Prisma } from '@/generated/prisma/client'
import { recordChange, type Change, type Outcome } from '@/lib/academics/change'
import { groupWarnings, type GradeChange, type Warning, type WarningGroup } from '@/lib/academics/warnings'
import type { AuditAction } from '@/lib/audit'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import { stopFor } from '@/lib/exams/access'
import { settleStudents } from './automatic'
import { compare, equal, ZERO, type Fraction } from './fraction'
import { partialText, studentSubject, totalText } from './student-view'
import { partsOf, resultNow, samePoints, subjectGrade, type Decision, type EnrollmentFact, type SubjectGrade } from './subject'

export type Entry = { action: AuditAction; details: Prisma.InputJsonObject }

/** Every enrollment whose grade can change with this offering: its own, and those that a transfer took from it (8.1) */
export async function enrollmentsOf(c: Change, where: { offeringId: string } | { enrollmentIds: string[] } | { academicYearId: string }): Promise<string[]> {
  const offeringId = 'offeringId' in where ? where.offeringId : null, yearId = 'academicYearId' in where ? where.academicYearId : null
  const ids = 'enrollmentIds' in where ? where.enrollmentIds : []
  const rows = await c.tx.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE x (id) AS (
      SELECT e.id FROM enrollments e WHERE e.offering_id = ${offeringId}::uuid OR e.id = ANY(${ids}::uuid[])
        OR e.offering_id IN (SELECT o.id FROM offerings o WHERE o.academic_year_id = ${yearId}::uuid)
      UNION SELECT n.id FROM x JOIN enrollments n ON n.transferred_from_id = x.id)
    SELECT id FROM x ORDER BY id`
  return rows.map((r) => r.id)
}

/** For staff: the grade as the dialog and the audit log show it */
export const staffText = (g: SubjectGrade, passMark: number) =>
  g.final ? totalText(g, passMark) : compare(g.of, ZERO) > 0 ? partialText(g.value, g.of) : '-'

type Options<T> = {
  /** Warnings of the action itself. They come first in the same dialog */
  groups?: WarningGroup[]; confirmed: string[]
  /** The results of these exams go into final grades again. The other ones stay as they were written down (3.7) */
  refresh?: string[]
  /** One audit entry for every final grade that changes: only for percentages and corrected exams (15.1) */
  recalculated?: boolean
  /** 6.10: that students see less is what the action says, so there is no W49 */
  withoutSeen?: boolean
  /** Writes the audit entries of the action itself, with every warning that admin confirmed (AS 1.9) */
  log: (confirmed: WarningGroup[], saved: T) => Promise<void>
}
const visiblePart = (e: EnrollmentFact, g: SubjectGrade) => {
  const v = studentSubject(e, g)
  return !v || v.state === 'MOVED' ? null : v.grade && JSON.stringify([v.state, v.grade, v.passed, v.parts.filter((p) => p.grade && p.note !== 'NOT_COUNTED')])
}
const sameUsed = (a: Decision | undefined, b: Decision | undefined) => samePoints(a, b)

/**
 * The frame of every change that can change a grade: 1.2, 2.7, 2.8, 2.10, 5.9, 7.2 to 7.4, 7.7. The locks are held already.
 * It makes the change, compares all grades before and after, and stops with the warnings: runChange() then takes everything back
 */
export async function withGradeEffects<T, Other extends { success: false } = never>(
  c: Change, scope: string[], options: Options<T>, change: () => Promise<Outcome<T> | Other>
): Promise<Outcome<T> | Other> {
  const { groups = [], confirmed, refresh = [], recalculated = false } = options
  const before = new Map((await loadFacts(c.tx, scope, c.now)).map((e) => [e.id, e]))
  const outcome = await change()
  if (!outcome.success) return outcome
  const after = await loadFacts(c.tx, scope, c.now)
  const types = new Set<ExamType>([...before.values()].flatMap((e) => e.offering.exams).concat(after.flatMap((e) => e.offering.exams)).filter((x) => refresh.includes(x.id)).map((x) => x.type))

  const used: { e: EnrollmentFact; examId: string; grade: Decision }[] = [], ended: EnrollmentFact[] = []
  const changes: { e: EnrollmentFact; old: SubjectGrade; now: SubjectGrade; seen: boolean }[] = []
  // An old enrollment comes before the ones that take its grades
  const depth = (e: EnrollmentFact): number => (e.transferredFrom ? 1 + depth(e.transferredFrom) : 0)
  for (const e of after.toSorted((a, b) => depth(a) - depth(b))) {
    if (e.releasedAt) {
      for (const p of partsOf(e.offering)) {
        if (!p.exam || compare(p.percentage, ZERO) === 0 || e.entered.get(p.key)?.value) continue
        const had = e.used.get(p.key)
        if (had && !refresh.includes(p.key) && !(had.movedFromId && types.has(p.exam.type))) continue
        const live = resultNow(e, p)
        // 3.3: only an own makeup exam hides the result, so the final grade stays as it was
        if (!live && had && p.exam.released && e.results.get(p.key)?.visible === false) continue
        if (live) {
          const grade: Decision = { kind: 'USED', attemptId: live.attemptId, movedFromId: live.movedFromId, points: live.points, total: live.total, number: 0 }
          if (!sameUsed(had, grade)) used.push({ e, examId: p.key, grade })
          e.used.set(p.key, grade)
        } else e.used.delete(p.key)
      }
      if (!subjectGrade(e).complete) { ended.push(e); e.releasedAt = null } // 7.3
    }
    const was = before.get(e.id)!, old = subjectGrade(was), now = subjectGrade(e)
    const a = visiblePart(was, old), b = visiblePart(e, now)
    changes.push({ e, old, now, seen: !options.withoutSeen && a !== null && a !== b })
  }

  const warnings = await effectWarnings(c, changes)
  const all = [...groups, ...warnings]
  const stopped = stopFor(c, all, confirmed)
  if (stopped) return stopped

  await options.log(all, outcome.data)
  await saveUsed(c, used)
  await endReleases(c, ended)
  const shown = (id: string) => plain(all, id)
  await recordChange(c, changes.filter((x) => x.old.final).flatMap(({ e, old, now }): Entry[] => {
    const base = { studentId: e.studentId, enrollmentId: e.id, offeringId: e.offering.id, classId: e.classId, old: staffText(old, before.get(e.id)!.offering.passMark), new: staffText(now, e.offering.passMark), warnings: shown(e.studentId) }
    if (!now.final) return [{ action: 'subject_grade_release_ended', details: base }]
    return recalculated && !(equal(old.value, now.value) && equal(old.total, now.total)) ? [{ action: 'subject_grade_recalculated', details: base }] : []
  }))
  const touched = changes.filter((x) => x.old.final !== x.now.final || x.old.passed !== x.now.passed).map((x) => x.e.studentId)
  if (touched.length > 0) c.afterCommit.push(() => settleStudents([...new Set(touched)], c.clock))
  return outcome
}

/** The names of other students do not belong into the entry of one student, and the count says the same */
export const withoutNames = (w: Warning): Prisma.InputJsonObject => {
  const { students: _, ...params } = w.params as Record<string, unknown>
  return { code: w.code, params: params as Prisma.InputJsonObject }
}

/** For an audit entry: the general warnings and those of one student */
export const plain = (groups: WarningGroup[], studentId?: string) =>
  groups.filter((g) => !g.student || g.student.id === studentId).flatMap((g) => g.warnings).map(withoutNames)

async function effectWarnings(c: Change, changes: { e: EnrollmentFact; old: SubjectGrade; now: SubjectGrade; seen: boolean }[]): Promise<WarningGroup[]> {
  const seen = changes.filter((x) => x.seen)
  const crossing = changes.filter((x) => x.old.final && x.now.final && x.old.passed !== x.now.passed)
  const partial = changes.filter((x) => x.old.final && !x.now.final)
  const finals = changes.filter((x) => x.old.final && (!x.now.final || !equal(x.old.value, x.now.value) || !equal(x.old.total, x.now.total) || x.old.passed !== x.now.passed))
  const students = new Map((await c.tx.user.findMany({ where: { id: { in: [...new Set([...seen, ...finals].map((x) => x.e.studentId))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]))
  const lines = seen.map(({ e, old, now }): GradeChange => ({ name: students.get(e.studentId)!, old: staffText(old, e.offering.passMark), new: staffText(now, e.offering.passMark) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar') || a.old.localeCompare(b.old))
  const results = await c.tx.classMembership.findMany({
    where: { studentId: { in: finals.map((x) => x.e.studentId) }, kind: 'MAIN', mistakeActionId: null, result: { not: null } },
    select: { studentId: true, result: true, openedAt: true, class: { select: { academicYearId: true } } }, orderBy: { openedAt: 'desc' },
  })
  const count = (list: typeof changes) => new Set(list.map((x) => x.e.studentId)).size
  const perStudent = new Map<string, WarningGroup>()
  for (const { e } of finals) {
    const found = results.find((r) => r.studentId === e.studentId && r.class.academicYearId === e.offering.yearId)
    if (!found || perStudent.has(e.studentId)) continue
    perStudent.set(e.studentId, groupWarnings({ id: e.studentId, name: students.get(e.studentId)! }, [{ code: 'W52', params: { label: found.result! } }])[0])
  }
  return [
    ...groupWarnings(null, [
      ...(seen.length > 0 ? [{ code: 'W49', params: { count: count(seen), students: lines } } satisfies Warning] : []),
      ...(crossing.length > 0 ? [{ code: 'W50', params: { count: count(crossing) } } satisfies Warning] : []),
      ...(partial.length > 0 ? [{ code: 'W51', params: { count: count(partial) } } satisfies Warning] : []),
    ]),
    ...[...perStudent.values()].sort((a, b) => a.student!.name.localeCompare(b.student!.name, 'ar') || a.student!.id.localeCompare(b.student!.id)),
  ]
}

/** An exact decimal with 2 places, for a column. The fraction always comes from such a column */
export const toDecimal = (f: Fraction) => { const h = (f.n * 100n) / f.d; return `${h / 100n}.${String(h % 100n).padStart(2, '0')}` }

export async function saveUsed(c: Change, rows: { e: EnrollmentFact; examId: string; grade: Decision }[], kind: 'USED' | 'KEPT' = 'USED') {
  if (rows.length === 0) return
  const last = new Map((await c.tx.$queryRaw<{ key: string; number: number }[]>`
    SELECT enrollment_id || ' ' || exam_id AS key, max(number) AS number FROM exam_result_decisions WHERE enrollment_id = ANY(${rows.map((r) => r.e.id)}::uuid[]) GROUP BY 1`).map((r) => [r.key, r.number]))
  await c.tx.examResultDecision.createMany({ data: rows.map(({ e, examId, grade }) => ({
    id: randomUUID(), enrollmentId: e.id, offeringId: e.offering.id, examId, number: (last.get(`${e.id} ${examId}`) ?? 0) + 1, kind,
    attemptId: grade.attemptId, movedFromId: grade.movedFromId, points: toDecimal(grade.points), total: toDecimal(grade.total), decidedById: c.actorId!, decidedAt: c.now,
  })) })
}
const endReleases = async (c: Change, list: EnrollmentFact[]) => {
  if (list.length > 0) await c.tx.gradeRelease.updateMany({ where: { enrollmentId: { in: list.map((e) => e.id) }, endedAt: null }, data: { endedAt: c.now, endedById: c.actorId! } })
}
