import { normalizeName } from '@/lib/security'
import * as rows from '@/lib/db/queries/academic-changes'
import { fail, recordChange, runChange, type ChangeContext, type Outcome } from './change'
import { changedSemesters, yearDatesError } from './rules'
import type { YearDates } from './state'
import { groupWarnings, unconfirmed } from './warnings'

// Years, subjects, classes, offerings and teachers (Requirements 2 to 6).

type Op<I, T = null> = (ctx: ChangeContext, input: I) => Promise<Outcome<T>>
/** The fingerprints of the warnings that admin saw. Empty on the first try */
type Confirmed = { confirmed: string[] }

const DONE = { success: true as const, data: null }

/** Only the fields that change, for the audit entry. Null: nothing changes, so nothing is saved */
function changes<T extends object>(before: T, after: T): { old: Partial<T>; new: Partial<T> } | null {
  const fields = (Object.keys(after) as (keyof T)[]).filter((field) => before[field] !== after[field])
  if (fields.length === 0) return null
  const pick = (from: T) => Object.fromEntries(fields.map((field) => [field, from[field]])) as Partial<T>
  return { old: pick(before), new: pick(after) }
}

// ---- Academic years ----

const FIELDS = [
  'startDate', 'endDate', 'semester1Start', 'semester1End', 'semester2Start', 'semester2End',
] as const satisfies (keyof YearDates)[]
const onlyDates = (input: YearDates) =>
  Object.fromEntries(FIELDS.map((field) => [field, input[field]])) as YearDates

/** 2.2 to 2.9 */
export const createAcademicYear: Op<YearDates, { id: string }> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const dates = onlyDates(input)
    const wrong = yearDatesError(dates)
    if (wrong) return fail(wrong.error, wrong.field)
    if (await rows.yearOverlaps(c.tx, dates)) return fail('academics.yearsOverlap', 'startDate')
    const id = await rows.insertYear(c.tx, dates)
    await recordChange(c, [{ action: 'academic_year_created', details: { academicYearId: id, new: dates } }])
    return { success: true, data: { id } }
  })

/** 2.10. Changes only the dates: no membership, enrollment or assignment (2.11) */
export const updateAcademicYear: Op<YearDates & { id: string } & Confirmed> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const before = await rows.findYearDates(c.tx, input.id)
    if (!before) return fail('academics.staleData')
    const dates = onlyDates(input)
    const wrong = yearDatesError(dates)
    if (wrong) return fail(wrong.error, wrong.field)
    if (await rows.yearOverlaps(c.tx, dates, input.id)) return fail('academics.yearsOverlap', 'startDate')
    const changed = changes(before, dates)
    if (!changed) return DONE

    const count = await rows.countStudentsInSemesters(c.tx, input.id, changedSemesters(before, dates))
    const groups = groupWarnings(null, count > 0 ? [{ code: 'W7', params: { count } }] : [])
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    await rows.saveYearDates(c.tx, input.id, dates)
    const details = { academicYearId: input.id, ...changed, warnings: groups.flatMap((g) => g.warnings) }
    await recordChange(c, [{ action: 'academic_year_updated', details }])
    return DONE
  })

// ---- Subjects ----

/** 3.1 to 3.3 */
export const createSubject: Op<{ name: string }, { id: string }> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const name = normalizeName(input.name)
    if (!name) return fail('academics.subjectNameRequired', 'name')
    if (await rows.subjectNameTaken(c.tx, name)) return fail('academics.subjectNameTaken', 'name')
    const id = await rows.insertSubject(c.tx, name)
    await recordChange(c, [{ action: 'subject_created', details: { subjectId: id, new: { name } } }])
    return { success: true, data: { id } }
  })

/** 3.4 to 3.6. A stopped subject is only hidden from the list for picking */
export const updateSubject: Op<{ id: string; name?: string; stopped?: boolean }> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const subject = await rows.findSubject(c.tx, input.id)
    if (!subject) return fail('academics.staleData')
    const before = { name: subject.name, stopped: subject.stoppedAt !== null }
    const after = {
      name: input.name === undefined ? before.name : normalizeName(input.name),
      stopped: input.stopped ?? before.stopped,
    }
    if (!after.name) return fail('academics.subjectNameRequired', 'name')
    if (await rows.subjectNameTaken(c.tx, after.name, input.id)) return fail('academics.subjectNameTaken', 'name')
    const changed = changes(before, after)
    if (!changed) return DONE

    await rows.saveSubject(c.tx, input.id, {
      name: after.name,
      stoppedAt: after.stopped ? (subject.stoppedAt ?? c.now) : null,
    })
    await recordChange(c, [{ action: 'subject_updated', details: { subjectId: input.id, ...changed } }])
    return DONE
  })
