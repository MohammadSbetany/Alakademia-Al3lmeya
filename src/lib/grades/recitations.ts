import { randomUUID } from 'node:crypto'
import type { RecitationResult, Semester } from '@/generated/prisma/enums'
import type { Day } from '@/lib/academics/calendar'
import { DONE, fail, readClock, recordChange, runChange, type Op } from '@/lib/academics/change'
import type { StudyYear } from '@/lib/academics/state'
import * as rows from '@/lib/db/queries/semester-recitations'

// The semester recitation (Requirement 11). No lock of the grades or the academic structure is needed:
// nothing else depends on these results

const same = (a: readonly number[], b: readonly number[]) => a.join() === b.join()

/** 11.1. Null: not valid */
function readHizb(numbers: number[]): number[] | null {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b)
  return sorted.length > 0 && sorted.every((n) => Number.isInteger(n) && n >= 1 && n <= 60) ? sorted : null
}

export const setRequiredHizb: Op<{ studyYear: StudyYear; semester: Semester; seen: number[]; numbers: number[] }> = (ctx, input) =>
  runChange(ctx, async (c) => {
    if (c.role !== 'ADMIN' || c.actorId === null) return fail('auth.actionForbidden')
    const numbers = readHizb(input.numbers)
    if (!numbers) return fail('semesterRecitation.hizbInvalid', 'numbers')
    const { studyYear, semester } = input
    const old = await rows.findRequiredHizb(c.tx, studyYear, semester, { lock: true })
    readClock(c)
    if (old && same(old, numbers)) return DONE
    if (!same(old ?? [], input.seen)) return fail('academics.staleData')
    await rows.saveRequiredHizb(c.tx, { studyYear, semester }, numbers, c.actorId, old === null, c.now)
    await recordChange(c, [{ action: 'recitation_hizb_changed', details: { studyYear, semester, old: old ?? [], new: numbers } }])
    return DONE
  }, null)

export type RecitationsInput = {
  classId: string; semester: Semester; recitedOn: Day
  /** The required hizb that the page showed. The students recited these numbers */
  hizb: number[]
  results: { studentId: string; result: RecitationResult }[]
}
export type RecitationsSaved = { saved: string[]; refused: { id: string; name: string }[] }

/** 11.2 to 11.8: several students of one main class. Those who have a result already are refused, and the others are saved */
export const recordRecitations: Op<RecitationsInput, RecitationsSaved> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const { actorId, role } = c
    if (actorId === null || (role !== 'ADMIN' && role !== 'TEACHER')) return fail('auth.actionForbidden')
    const { classId, semester, recitedOn, results } = input
    const ids = [...new Set(results.map((r) => r.studentId))]
    const place = await rows.findClassSemester(c.tx, classId, semester)
    // First, so a teacher learns nothing about others, not even which IDs exist (14.2). One other student refuses all
    const isAllowed = async () => role === 'ADMIN'
      || (place !== null && ids.length > 0 && (await rows.taughtInSemester(c.tx, actorId, ids, { ...place, semester })).size === ids.length)
    if (!(await isAllowed())) return fail('auth.actionForbidden')
    if (!place || ids.length !== results.length || place.startsOn > c.today) return fail('academics.staleData')
    if (recitedOn > c.today) return fail('academics.recitationDateInvalid', 'recitedOn')
    const period = { academicYearId: place.academicYearId, semester }
    const mains = new Map((await rows.mainClassesIn(c.tx, ids, period)).map((m) => [m.studentId, m]))
    // Without a main class no recitation is needed (11.3), and a transferred student has another page now
    if (ids.some((id) => mains.get(id)?.classId !== classId)) return fail('academics.staleData')
    const numbers = await rows.findRequiredHizb(c.tx, place.studyYear, semester)
    if (!numbers) return fail('semesterRecitation.hizbMissing')
    if (!same(numbers, input.hizb)) return fail('academics.staleData')

    const all = results.map((r) => ({ ...r, id: randomUUID() }))
    const added = await rows.insertRecitations(
      c.tx, { ...period, classId, studyYear: place.studyYear, hizbNumbers: numbers, recitedOn, recordedById: actorId, rows: all }, c.now
    )
    // It waits for another request with the same student. The assignment can end during the wait, and then nothing is saved
    if (!(await isAllowed())) return fail('auth.actionForbidden')
    await recordChange(c, all.filter((r) => added.has(r.id)).map(({ id, studentId, result }) => ({
      action: 'semester_recitation_recorded',
      details: { recitationId: id, studentId, classId, ...period, hizb: numbers, date: recitedOn, result },
    })))

    const others = all.filter((r) => !added.has(r.id))
    const known = new Map((await rows.findSemesterRecitations(c.tx, others.map((r) => r.studentId), period)).map((k) => [k.studentId, k]))
    // The same request again after a lost answer is no second change and no error (LA 7.11)
    const repeated = ({ studentId, result }: (typeof all)[number]) => {
      const k = known.get(studentId)
      return k?.recordedById === actorId && k.result === result && k.recitedOn === recitedOn
    }
    const refused = others.filter((r) => !repeated(r)).map((r) => ({ id: r.studentId, name: mains.get(r.studentId)!.name }))
    const isRefused = new Set(refused.map((r) => r.id))
    return { success: true, data: { saved: ids.filter((id) => !isRefused.has(id)), refused } }
  }, null)

/** 11.9. `result` null: cancelled. Then a new result can be recorded */
export const changeSemesterRecitation: Op<{
  id: string; seen: rows.SemesterRecitationValues; result: RecitationResult | null; recitedOn: Day
}> = (ctx, { id, seen, result, recitedOn }) =>
  runChange(ctx, async (c) => {
    if (c.role !== 'ADMIN' || c.actorId === null) return fail('auth.actionForbidden')
    const entry = await rows.lockRecitation(c.tx, id)
    readClock(c) // The history of the entry is sorted by this time
    if (!entry) return fail('academics.staleData')
    if (entry.cancelled) return result === null ? DONE : fail('academics.staleData')
    const old = { result: entry.result, recitedOn: entry.recitedOn }
    const isNow = (x: { result: RecitationResult | null; recitedOn: Day }) => x.result === old.result && x.recitedOn === old.recitedOn
    if (isNow({ result, recitedOn })) return DONE
    if (!isNow(seen)) return fail('academics.staleData')
    if (result !== null && recitedOn > c.today) return fail('academics.recitationDateInvalid', 'recitedOn')

    const values = result && { result, recitedOn }
    await rows.saveRecitationChange(c.tx, id, old, values, c.actorId, c.now)
    const details = { recitationId: id, studentId: entry.studentId, classId: entry.classId, old }
    await recordChange(c, [
      values
        ? { action: 'semester_recitation_changed', details: { ...details, new: values } }
        : { action: 'semester_recitation_cancelled', details },
    ])
    return DONE
  }, null)
