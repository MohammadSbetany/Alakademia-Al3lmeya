import { randomUUID } from 'node:crypto'
import type { Semester } from '@/generated/prisma/client'
import * as rows from '@/lib/db/queries/academic-changes'
import { loadClasses, loadOffering, loadYear } from '@/lib/db/queries/academic-state'
import type { MessageKey } from '@/lib/i18n'
import { normalizeName } from '@/lib/security'
import { fail, recordChange, runChange, type Change, type ChangeContext, type Outcome } from './change'
import { changedSemesters, classSubjectWarnings, fitsAsNextClass, yearDatesError } from './rules'
import type { OfferingState, StudyYear, YearDates, YearState } from './state'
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

// ---- Classes ----

/** Without an `offeringId`, the class gets a new offering */
export type NewClassSubject = { semester: Semester; subjectId: string; offeringId: string | null }
type Picked = { offering: OfferingState; isNew: boolean }

/** 3.5, 5.6, 5.10. A new offering gets its ID here, and is saved later */
async function pickOffering(
  c: Change,
  year: YearState,
  { semester, subjectId, offeringId }: NewClassSubject
): Promise<Picked | { error: MessageKey }> {
  const subject = await rows.findSubject(c.tx, subjectId)
  if (!subject || subject.stoppedAt) return { error: 'academics.staleData' }
  if (offeringId === null) {
    return { isNew: true, offering: { id: randomUUID(), subjectId, subject: subject.name, semester, year } }
  }
  const offering = await loadOffering(c.tx, offeringId)
  if (!offering) return { error: 'academics.staleData' }
  const fits = offering.year.id === year.id && offering.semester === semester && offering.subjectId === subjectId
  return fits ? { isNew: false, offering } : { error: 'academics.offeringDoesNotFit' }
}

const sameSubject = (a: OfferingState) => (b: OfferingState) =>
  a.subjectId === b.subjectId && a.semester === b.semester

type NewClass = { name: string; academicYearId: string; studyYear: StudyYear; subjects: NewClassSubject[] }

/** 4.1 to 4.5, 5.1 to 5.10. The class and all its subjects are saved together */
export const createClass: Op<NewClass & Confirmed, { id: string }> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const { academicYearId, studyYear } = input
    const name = normalizeName(input.name)
    if (!name) return fail('academics.classNameRequired', 'name')
    const year = await loadYear(c.tx, academicYearId)
    if (!year) return fail('academics.staleData')
    const values = { name, academicYearId, studyYear }
    if (await rows.classNameTaken(c.tx, values)) return fail('academics.classNameTaken', 'name')

    const picked: Picked[] = []
    for (const [i, subject] of input.subjects.entries()) {
      const pick = await pickOffering(c, year, subject)
      if ('error' in pick) return fail(pick.error, `subjects.${i}`)
      if (picked.some((p) => sameSubject(p.offering)(pick.offering))) {
        return fail('academics.subjectAlreadyInClass', `subjects.${i}`)
      }
      picked.push(pick)
    }
    const offerings = picked.map((p) => p.offering)
    const groups = groupWarnings(null, classSubjectWarnings([], offerings, c.today))
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    const id = await rows.insertClass(c.tx, values)
    await rows.insertOfferings(c.tx, picked.filter((p) => p.isNew).map((p) => p.offering))
    await rows.insertClassSubjects(c.tx, id, offerings, c.now)
    const subjects = offerings.map((o) => ({ offeringId: o.id, subjectId: o.subjectId, semester: o.semester }))
    const details = { classId: id, new: { ...values, subjects }, warnings: groups.flatMap((g) => g.warnings) }
    await recordChange(c, [{ action: 'class_created', details }])
    return { success: true, data: { id } }
  })

/** 15.3. Null takes the next class away */
export const setNextClass: Op<{ id: string; nextClassId: string | null }> = (ctx, { id, nextClassId }) =>
  runChange(ctx, async (c) => {
    const old = await rows.findNextClassId(c.tx, id)
    if (old === undefined) return fail('academics.staleData')
    if (nextClassId === old) return DONE
    if (nextClassId !== null) {
      const classes = await loadClasses(c.tx, [id, nextClassId])
      const next = classes.get(nextClassId)
      // The page offers only classes that fit, so something has changed since then
      if (!next || !fitsAsNextClass(classes.get(id)!, next)) return fail('academics.staleData')
    }
    await rows.saveNextClass(c.tx, id, nextClassId)
    const details = { classId: id, old: { nextClassId: old }, new: { nextClassId } }
    await recordChange(c, [{ action: 'class_updated', details }])
    return DONE
  })
