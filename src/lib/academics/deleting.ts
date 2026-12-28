import { findSubject, findYearDates } from '@/lib/db/queries/academic-changes'
import * as rows from '@/lib/db/queries/academic-deletes'
import { findClass } from '@/lib/db/queries/academic-lists'
import { fromColumn } from './calendar'
import { changes, DONE, fail, recordChange, runChange, type Op } from './change'
import { yearName } from './rules'
import type { StudyYear, YearDates } from './state'

// Requirement 22: a class, subject or academic year that was created by mistake, only while nothing belongs to it (§7.10).
// `shown` is what the page showed. Any other value now, or something in it, means that the page is old

/** 22.3 */
export const deleteAcademicYear: Op<{ id: string; shown: YearDates }> = (ctx, { id, shown }) =>
  runChange(ctx, async (c) => {
    await rows.lockYearToDelete(c.tx, id)
    const old = await findYearDates(c.tx, id)
    if (!old || changes(old, shown) || !(await rows.isEmptyYear(c.tx, id))) return fail('academics.staleData')
    await rows.deleteYear(c.tx, id)
    await recordChange(c, [{ action: 'academic_year_deleted', details: { academicYearId: id, old } }])
    return DONE
  })

/** 22.2 */
export const deleteSubject: Op<{ id: string; shown: { name: string; stopped: boolean } }> = (ctx, { id, shown }) =>
  runChange(ctx, async (c) => {
    await rows.lockSubjectToDelete(c.tx, id)
    const subject = await findSubject(c.tx, id)
    if (!subject) return fail('academics.staleData')
    const old = { name: subject.name, stopped: subject.stoppedAt !== null }
    if (changes(old, shown) || !(await rows.isEmptySubject(c.tx, id))) return fail('academics.staleData')
    await rows.deleteSubject(c.tx, id)
    await recordChange(c, [{ action: 'subject_deleted', details: { subjectId: id, old } }])
    return DONE
  })

/** 22.1 */
export const deleteClass: Op<{ id: string; shown: { name: string; academicYearId: string; studyYear: StudyYear } }> = (
  ctx,
  { id, shown }
) =>
  runChange(ctx, async (c) => {
    await rows.lockClassToDelete(c.tx, id)
    const found = await findClass(c.tx, id)
    if (!found) return fail('academics.staleData')
    const { academicYear } = found
    const old = { name: found.name, academicYearId: academicYear.id, studyYear: found.studyYear }
    if (changes(old, shown) || !(await rows.isEmptyClass(c.tx, id))) return fail('academics.staleData')
    await rows.deleteClass(c.tx, id)
    // Its year can be deleted later too, so the entry has the name of the year and not only the ID
    const year = yearName({ startDate: fromColumn(academicYear.startDate), endDate: fromColumn(academicYear.endDate) })
    await recordChange(c, [{ action: 'class_deleted', details: { classId: id, old, academicYear: year } }])
    return DONE
  })
