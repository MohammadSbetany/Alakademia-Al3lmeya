import { randomUUID } from 'node:crypto'
import type { RecitationResult, Semester } from '@/generated/prisma/enums'
import { fail, recordChange, runChange, type Change, type ChangeContext } from '@/lib/academics/change'
import { fromColumn, toColumn, type Day } from '@/lib/academics/calendar'

type Period = { academicYearId: string; semester: Semester }
export type MainInSemester = { studentId: string; name: string; classId: string; studyYear: number }

/** 11.3: the class of the student in that semester. A later class of the same semester wins, also after a transfer. Never a class marked as a mistake */
export function mainsInSemester(tx: Change['tx'], studentIds: string[], p: Period): Promise<MainInSemester[]> {
  return tx.$queryRaw<MainInSemester[]>`
    SELECT DISTINCT ON (m.student_id) m.student_id AS "studentId", u.full_name AS name, m.class_id AS "classId", c.study_year::int AS "studyYear"
    FROM class_memberships m JOIN classes c ON c.id = m.class_id JOIN academic_years y ON y.id = c.academic_year_id JOIN users u ON u.id = m.student_id
    WHERE m.student_id = ANY(${studentIds}::uuid[]) AND m.kind = 'MAIN' AND m.mistake_action_id IS NULL AND c.academic_year_id = ${p.academicYearId}::uuid
      AND m.started_on <= CASE ${p.semester} WHEN 'FIRST' THEN y.semester1_end ELSE y.semester2_end END
      AND (m.ended_on IS NULL OR m.ended_on >= CASE ${p.semester} WHEN 'FIRST' THEN y.semester1_start ELSE y.semester2_start END)
    ORDER BY m.student_id, m.opened_at DESC`
}

/** 11.6: students that this teacher teaches in this semester */
async function taughtNow(c: Change, studentIds: string[], p: Period): Promise<Set<string>> {
  const rows = await c.tx.enrollment.findMany({
    where: { studentId: { in: studentIds }, endedOn: null, membership: { mistakeActionId: null }, offering: { academicYearId: p.academicYearId, semester: p.semester, assignments: { some: { teacherId: c.actorId!, endedOn: null } } } }, select: { studentId: true },
  })
  return new Set(rows.map((r) => r.studentId))
}

export type RecitationsInput = Period & { recitedOn: Day; results: { studentId: string; result: RecitationResult }[] }
export type RecitationsSaved = { saved: string[]; refused: { id: string; name: string }[] }
/**
 * 11.2 to 11.8. Two teachers at the same time: the unique index decides, and ON CONFLICT DO NOTHING gives each its answer.
 * The students are sorted, so the two never wait for each other in a circle. No lock is needed
 */
export const recordRecitations = (ctx: ChangeContext, input: RecitationsInput) => runChange<RecitationsSaved>(ctx, async (c) => {
  if (c.role !== 'ADMIN' && c.role !== 'TEACHER') return fail('auth.actionForbidden')
  const ids = input.results.map((r) => r.studentId).sort()
  if (c.role === 'TEACHER' && (await taughtNow(c, ids, input)).size !== new Set(ids).size) return fail('auth.actionForbidden')
  const year = await c.tx.academicYear.findUnique({ where: { id: input.academicYearId } })
  if (!year || fromColumn(input.semester === 'FIRST' ? year.semester1Start : year.semester2Start) > c.today) return fail('academics.staleData')
  if (input.recitedOn > c.today) return fail('academics.recitationDateInvalid', 'recitedOn')
  const mains = new Map((await mainsInSemester(c.tx, ids, input)).map((m) => [m.studentId, m]))
  if (ids.some((id) => !mains.has(id))) return fail('academics.staleData')
  const hizb = new Map((await c.tx.requiredHizb.findMany({ where: { semester: input.semester } })).map((h) => [h.studyYear, h.numbers]))
  const saved: string[] = [], refused: RecitationsSaved['refused'] = []
  for (const { studentId, result } of input.results.toSorted((a, b) => a.studentId.localeCompare(b.studentId))) {
    const m = mains.get(studentId)!, numbers = hizb.get(m.studyYear)
    if (!numbers) return fail('semesterRecitation.hizbMissing')
    const id = randomUUID()
    const rows = await c.tx.$queryRaw<unknown[]>`
      INSERT INTO semester_recitations (id, student_id, academic_year_id, semester, class_id, study_year, hizb_numbers, result, recited_on, recorded_by_id, created_at, updated_at)
      VALUES (${id}::uuid, ${studentId}::uuid, ${input.academicYearId}::uuid, ${input.semester}::"Semester", ${m.classId}::uuid, ${m.studyYear}, ${numbers}::smallint[], ${result}::"RecitationResult",
        ${toColumn(input.recitedOn)}, ${c.actorId}::uuid, ${c.now}, ${c.now})
      ON CONFLICT (student_id, academic_year_id, semester) WHERE cancelled_at IS NULL DO NOTHING RETURNING 1`
    if (rows.length === 0) {
      const old = await c.tx.semesterRecitation.findFirst({ where: { studentId, academicYearId: input.academicYearId, semester: input.semester, cancelledAt: null } })
      // The same request again after a lost answer is no second change and no error (LA 7.11)
      if (old && old.recordedById === c.actorId && old.result === result && fromColumn(old.recitedOn) === input.recitedOn) saved.push(studentId)
      else refused.push({ id: studentId, name: m.name })
      continue
    }
    saved.push(studentId)
    await recordChange(c, [{ action: 'semester_recitation_recorded', details: { recitationId: id, studentId, classId: m.classId, academicYearId: input.academicYearId, semester: input.semester, hizb: numbers, result, date: input.recitedOn } }])
  }
  return { success: true, data: { saved, refused } }
}, null)

/** 11.9. `result` null: cancelled */
export const changeRecitation = (ctx: ChangeContext, input: { id: string; seen: { result: RecitationResult; recitedOn: Day }; result: RecitationResult | null; recitedOn: Day }) =>
  runChange<null>(ctx, async (c) => {
    if (c.role !== 'ADMIN') return fail('auth.actionForbidden')
    await c.tx.$queryRaw`SELECT 1 FROM semester_recitations WHERE id = ${input.id}::uuid FOR UPDATE`
    const old = await c.tx.semesterRecitation.findUnique({ where: { id: input.id } })
    if (!old) return fail('academics.staleData')
    if (old.cancelledAt) return input.result === null ? { success: true, data: null } : fail('academics.staleData')
    const same = (x: { result: RecitationResult | null; recitedOn: Day }) => x.result === old.result && x.recitedOn === fromColumn(old.recitedOn)
    if (same(input)) return { success: true, data: null }
    if (!same(input.seen)) return fail('academics.staleData')
    if (input.recitedOn > c.today) return fail('academics.recitationDateInvalid', 'recitedOn')
    await c.tx.semesterRecitationChange.create({ data: { recitationId: old.id, oldResult: old.result, oldRecitedOn: old.recitedOn, cancelled: input.result === null, changedById: c.actorId!, createdAt: c.now } })
    await c.tx.semesterRecitation.update({ where: { id: old.id }, data: input.result ? { result: input.result, recitedOn: toColumn(input.recitedOn) } : { cancelledAt: c.now } })
    await recordChange(c, [{ action: input.result ? 'semester_recitation_changed' : 'semester_recitation_cancelled', details: {
      recitationId: old.id, studentId: old.studentId, classId: old.classId, old: { result: old.result, date: fromColumn(old.recitedOn) }, new: input.result && { result: input.result, date: input.recitedOn },
    } }])
    return { success: true, data: null }
  }, null)

/** 11.1. Null: not valid */
export function readHizb(numbers: number[]): number[] | null {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b)
  return sorted.length > 0 && sorted.every((n) => Number.isInteger(n) && n >= 1 && n <= 60) ? sorted : null
}
export const setRequiredHizb = (ctx: ChangeContext, input: { studyYear: 1 | 2 | 3 | 4; semester: Semester; seen: number[]; numbers: number[] }) => runChange<null>(ctx, async (c) => {
  if (c.role !== 'ADMIN') return fail('auth.actionForbidden')
  const numbers = readHizb(input.numbers)
  if (!numbers) return fail('semesterRecitation.hizbInvalid', 'numbers')
  const where = { studyYear_semester: { studyYear: input.studyYear, semester: input.semester } }
  const old = await c.tx.requiredHizb.findUnique({ where })
  if (old && old.numbers.join() === numbers.join()) return { success: true, data: null }
  if ((old?.numbers ?? []).join() !== input.seen.join()) return fail('academics.staleData')
  const data = { numbers, updatedById: c.actorId!, updatedAt: c.now }
  await c.tx.requiredHizb.upsert({ where, create: { studyYear: input.studyYear, semester: input.semester, ...data }, update: data })
  await recordChange(c, [{ action: 'recitation_hizb_changed', details: { studyYear: input.studyYear, semester: input.semester, old: old?.numbers ?? [], new: numbers } }])
  return { success: true, data: null }
}, null)
