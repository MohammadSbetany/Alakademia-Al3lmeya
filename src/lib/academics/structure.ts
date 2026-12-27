import { randomUUID } from 'node:crypto'
import type { Semester } from '@/generated/prisma/client'
import * as rows from '@/lib/db/queries/academic-changes'
import { loadClasses, loadOffering, loadStudents, loadYear } from '@/lib/db/queries/academic-state'
import type { MessageKey } from '@/lib/i18n'
import { normalizeName } from '@/lib/security'
import { hebronNow, type Day } from './calendar'
import {
  DONE, fail, recordChange, runChange, type Change, type Confirmed, type Op, type RefusedStudent,
} from './change'
import { clashWarnings } from './lecture-clashes'
import { createOfficialExams } from './official-exams'
import {
  changedSemesters, classSubjectWarnings, countedYear, countingOfferings, endsWithItsLast, enrollmentStatus,
  fitsAsNextClass, openMain, semesterEnded, startDayAllowed, subjectWarnings, yearDatesError,
} from './rules'
import type { ClassState, OfferingState, StudentState, StudyYear, YearDates, YearState } from './state'
import { groupWarnings, unconfirmed, warningsFor, type Warning, type WarningGroup } from './warnings'

// Years, subjects, classes, offerings and teachers (Requirements 2 to 6).

/** Also a name with only invisible or other signs: nobody could read or open it on the pages */
const isEmptyName = (name: string) => !/[\p{L}\p{N}]/u.test(name)

/** Only the fields that change, for the audit entry. Null: nothing changes, so nothing is saved */
function changes<T extends object>(before: T, after: T): { old: Partial<T>; new: Partial<T> } | null {
  const fields = (Object.keys(after) as (keyof T)[]).filter((field) => before[field] !== after[field])
  if (fields.length === 0) return null
  const pick = (from: T) => Object.fromEntries(fields.map((field) => [field, from[field]])) as Partial<T>
  return { old: pick(before), new: pick(after) }
}

/**
 * Another admin changed one of these fields since the page was opened, and saving would bring the old value
 * back (20.13). `shown` is what the page showed. The Server Actions always send it.
 */
const isOldPage = <T extends object>(changed: { old: Partial<T> }, shown: T | undefined): boolean =>
  shown !== undefined && (Object.keys(changed.old) as (keyof T)[]).some((f) => changed.old[f] !== shown[f])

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
export const updateAcademicYear: Op<YearDates & { id: string; shown?: YearDates } & Confirmed> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const before = await rows.findYearDates(c.tx, input.id)
    if (!before) return fail('academics.staleData')
    const dates = onlyDates(input)
    const wrong = yearDatesError(dates)
    if (wrong) return fail(wrong.error, wrong.field)
    if (await rows.yearOverlaps(c.tx, dates, input.id)) return fail('academics.yearsOverlap', 'startDate')
    const changed = changes(before, dates)
    if (!changed) return DONE
    if (isOldPage(changed, input.shown)) return fail('academics.staleData')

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
    if (isEmptyName(name)) return fail('academics.subjectNameRequired', 'name')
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
    if (isEmptyName(after.name)) return fail('academics.subjectNameRequired', 'name')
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

/** The one place that inserts offerings, so each one gets its midterm and final (spec 6) */
async function insertOfferings(c: Change, offerings: OfferingState[]): Promise<void> {
  await rows.insertOfferings(c.tx, offerings)
  for (const { id } of offerings) await createOfficialExams(c, id)
}

const sameSubject = (a: OfferingState) => (b: OfferingState) =>
  a.subjectId === b.subjectId && a.semester === b.semester

type NewClass = { name: string; academicYearId: string; studyYear: StudyYear; subjects: NewClassSubject[] }

/** 4.1 to 4.5, 5.1 to 5.10. The class and all its subjects are saved together */
export const createClass: Op<NewClass & Confirmed, { id: string }> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const { academicYearId, studyYear } = input
    const name = normalizeName(input.name)
    if (isEmptyName(name)) return fail('academics.classNameRequired', 'name')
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
    await insertOfferings(c, picked.filter((p) => p.isNew).map((p) => p.offering))
    await rows.insertClassSubjects(c.tx, id, offerings, c.now)
    const subjects = offerings.map((o) => ({ offeringId: o.id, subjectId: o.subjectId, semester: o.semester }))
    const details = { classId: id, new: { ...values, subjects }, warnings: groups.flatMap((g) => g.warnings) }
    await recordChange(c, [{ action: 'class_created', details }])
    return { success: true, data: { id } }
  })

/** 5.3 to 5.13. Enrolls the selected students, who have an open main membership in the class */
export const addClassSubject: Op<
  { classId: string; studentIds: string[] } & NewClassSubject & Confirmed,
  { refused: RefusedStudent[] }
> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const { classId } = input
    const target = (await loadClasses(c.tx, [classId])).get(classId)
    if (!target) return fail('academics.staleData')
    const pick = await pickOffering(c, target.year, input)
    if ('error' in pick) return fail(pick.error)
    const { offering } = pick
    const existing = target.links.filter((link) => !link.removedAt).map((link) => link.offering)
    if (existing.some(sameSubject(offering))) return fail('academics.subjectAlreadyInClass', 'subjectId')

    const groups = groupWarnings(null, classSubjectWarnings(existing, [offering], c.today))
    const students = await loadStudents(c.tx, input.studentIds)
    const refused: RefusedStudent[] = []
    const enrollments: rows.NewEnrollment[] = []
    const found: { student: StudentState; counting: OfferingState[]; warnings: Warning[] }[] = []
    for (const studentId of new Set(input.studentIds)) {
      const student = students.get(studentId)
      const membership = student && openMain(student)
      if (!student || membership?.class.id !== classId) return fail('academics.staleData')
      const counting = countingOfferings(student)
      if (counting.some((o) => o.id === offering.id)) {
        refused.push({ studentId, name: student.name, error: 'academics.alreadyInOffering' })
        continue
      }
      // Never null for a main membership
      const counted = countedYear(student, offering, { classId, studyYear: target.studyYear, kind: 'MAIN' }, c.today)!
      enrollments.push({
        id: randomUUID(), studentId, membershipId: membership.id, offeringId: offering.id,
        countedStudyYear: counted.year, countedYearSource: counted.source,
        startedOn: c.today, startActionId: randomUUID(),
      })
      const warnings = subjectWarnings(counting, [...counting, offering], [offering])
      if (!student.active) warnings.push({ code: 'W9', params: {} })
      found.push({ student, counting, warnings })
    }
    const people = found.map(({ counting }) => ({ touched: [offering.id], others: counting.map((o) => o.id) }))
    const clashes = await clashWarnings(c.tx, people, hebronNow(c.now))
    for (const [i, { student, warnings }] of found.entries()) {
      groups.push(...groupWarnings({ id: student.id, name: student.name }, [...warnings, ...clashes[i]]))
    }
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    if (pick.isNew) await insertOfferings(c, [offering])
    await rows.insertClassSubjects(c.tx, classId, [offering], c.now)
    await rows.insertActions(c.tx, enrollments.map((e) => ({ id: e.startActionId, studentId: e.studentId })), c)
    await rows.insertEnrollments(c.tx, enrollments)
    const { id: offeringId, subjectId, semester } = offering
    await recordChange(c, [
      {
        action: 'class_subject_added',
        details: { classId, offeringId, subjectId, semester, warnings: warningsFor(groups) },
      },
      ...enrollments.map((e) => ({
        action: 'enrollment_created' as const,
        details: {
          actionId: e.startActionId, studentId: e.studentId, classId, offeringId, enrollmentId: e.id,
          countedStudyYear: e.countedStudyYear, date: c.today, warnings: warningsFor(groups, e.studentId),
        },
      })),
    ])
    return { success: true, data: { refused } }
  })

/** 5.12 to 5.16. Ends the active enrollments through this class. The offering, its teachers and other classes stay */
export const removeClassSubject: Op<{ classSubjectId: string } & Confirmed> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const link = await rows.findOpenClassSubject(c.tx, input.classSubjectId)
    if (!link) return fail('academics.staleData')
    const { classId, offeringId } = link
    const offering = (await loadOffering(c.tx, offeringId))!
    const students = await loadStudents(c.tx, await rows.findStudentsThrough(c.tx, classId, offeringId))
    const ending = [...students.values()].flatMap((student) =>
      student.enrollments
        .filter((e) => e.offering.id === offeringId && enrollmentStatus(student, e, c.today) === 'ACTIVE')
        .map((enrollment) => {
          const membership = student.memberships.find((m) => m.id === enrollment.membershipId)!
          return { student, enrollment, membership, actionId: randomUUID(), endedOn: c.today }
        })
    )
    const warnings: Warning[] = []
    if (students.size > 0 && semesterEnded(offering, c.today)) {
      warnings.push({ code: 'W4', params: { subject: offering.subject } })
    }
    if (ending.length > 0) warnings.push({ code: 'W5', params: { count: ending.length } })
    const groups = groupWarnings(null, warnings)
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    const emptied = ending.filter((e) => endsWithItsLast(e.student, e.membership, [e.enrollment]))
    await rows.markClassSubjectRemoved(c.tx, input.classSubjectId, c.now)
    await rows.insertActions(c.tx, ending.map((e) => ({ id: e.actionId, studentId: e.student.id })), c)
    await rows.endEnrollments(c.tx, 'SUBJECT_REMOVED', ending.map((e) => ({ ...e, id: e.enrollment.id })))
    await rows.endMemberships(c.tx, 'SUBJECT_REMOVED', emptied.map((e) => ({ ...e, id: e.membership.id })))
    const { subjectId, semester } = offering
    await recordChange(c, [
      { action: 'class_subject_removed', details: { classId, offeringId, subjectId, semester, warnings } },
      ...ending.map((e) => ({
        action: 'enrollment_ended' as const,
        details: {
          actionId: e.actionId, studentId: e.student.id, classId, offeringId, enrollmentId: e.enrollment.id,
          kind: 'SUBJECT_REMOVED', date: c.today, membershipEnded: emptied.includes(e),
        },
      })),
    ])
    return DONE
  })

type ClassValues = { name: string; academicYearId: string; studyYear: StudyYear }

/** 4.7 to 4.11. The class keeps its subjects and students. In another academic year, its offerings go with it */
export const updateClass: Op<{ id: string; shown?: ClassValues } & ClassValues & Confirmed> = (
  ctx,
  { id, confirmed, shown, ...input }
) =>
  runChange(ctx, async (c) => {
    const state = (await loadClasses(c.tx, [id])).get(id)
    const year = await loadYear(c.tx, input.academicYearId)
    if (!state || !year) return fail('academics.staleData')
    const before: ClassValues = { name: state.name, academicYearId: state.year.id, studyYear: state.studyYear }
    const after: ClassValues = {
      name: normalizeName(input.name), academicYearId: year.id, studyYear: input.studyYear,
    }
    if (isEmptyName(after.name)) return fail('academics.classNameRequired', 'name')
    const changed = changes(before, after)
    if (!changed) return DONE
    if (isOldPage(changed, shown)) return fail('academics.staleData')
    if (await rows.classNameTaken(c.tx, after, id)) return fail('academics.classNameTaken', 'name')

    const newStudyYear = after.studyYear !== before.studyYear
    const moves = after.academicYearId !== before.academicYearId ? await planMove(c, state, year) : null
    if (moves && 'error' in moves) return fail(moves.error, 'academicYearId')

    const inUse = state.links.length > 0 || (await rows.everHadStudents(c.tx, id))
    const groups = groupWarnings(null, (newStudyYear || moves) && inUse ? [{ code: 'W6', params: {} }] : [])
    groups.push(...(moves?.groups ?? []))
    const stop = unconfirmed(groups, confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    await rows.saveClass(c.tx, id, after)
    if (moves) await rows.moveOfferings(c.tx, moves.offeringIds, year.id)
    const recounted = newStudyYear ? await rows.changeYearsFromClass(c.tx, id, after.studyYear) : []
    const students = groups.flatMap(({ student, warnings }) => (student ? [{ studentId: student.id, warnings }] : []))
    await recordChange(c, [
      {
        action: 'class_updated',
        details: {
          classId: id, ...changed, warnings: warningsFor(groups),
          ...(moves && { offeringIds: moves.offeringIds, students }),
        },
      },
      ...[...new Set(recounted.map((e) => e.studentId))].map((studentId) => ({
        action: 'enrollment_study_year_changed' as const,
        details: {
          studentId, classId: id,
          enrollmentIds: recounted.filter((e) => e.studentId === studentId).map((e) => e.id),
          old: { countedStudyYear: before.studyYear }, new: { countedStudyYear: after.studyYear },
        },
      })),
    ])
    return DONE
  })

/** The offerings that go with the class to another academic year, and W1 and W8 of their students (4.10, 4.11) */
async function planMove(
  c: Change,
  { id, links }: ClassState,
  year: YearState
): Promise<{ offeringIds: string[]; groups: WarningGroup[] } | { error: MessageKey }> {
  const open = new Set(links.filter((link) => !link.removedAt).map((link) => link.offering.id))
  const all = [...new Set(links.map((link) => link.offering.id))]
  const shared = await rows.offeringsOfOtherClasses(c.tx, id, all)
  if ([...open].some((offeringId) => shared.has(offeringId))) return { error: 'academics.sharedOfferings' }
  // One that was removed from the class earlier stays when another class uses it
  const offeringIds = all.filter((offeringId) => !shared.has(offeringId))

  const moved = (o: OfferingState): OfferingState => (offeringIds.includes(o.id) ? { ...o, year } : o)
  const ids = await rows.findStudentsIn(c.tx, offeringIds)
  const students = await loadStudents(c.tx, ids)
  const groups = ids.flatMap((studentId) => {
    const student = students.get(studentId)!
    const before = countingOfferings(student)
    const after = before.map(moved)
    const warnings = subjectWarnings(before, after, after.filter((o) => offeringIds.includes(o.id)))
    return groupWarnings({ id: studentId, name: student.name }, warnings)
  })
  return { offeringIds, groups }
}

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

// ---- Teachers ----

/** 6.1 to 6.6, 6.9, 6.13. A teacher who comes back gets a new assignment, and the old one stays */
export const assignTeacher: Op<{ offeringId: string; teacherId: string; startedOn: Day } & Confirmed, { id: string }> = (
  ctx,
  { offeringId, teacherId, startedOn, confirmed }
) =>
  runChange(ctx, async (c) => {
    if (c.actorId === null) return fail('auth.actionForbidden') // Never an automatic change
    const offering = await loadOffering(c.tx, offeringId)
    const teacher = await rows.findPerson(c.tx, teacherId)
    if (!offering || !teacher) return fail('academics.staleData')
    if (teacher.role !== 'TEACHER') return fail('academics.notTeacher', 'teacherId')
    if (await rows.hasOpenAssignment(c.tx, offeringId, teacherId)) {
      return fail('academics.teacherAlreadyAssigned', 'teacherId')
    }
    if (!startDayAllowed(startedOn, offering.year.startDate, c.today)) {
      return fail('academics.startDateInvalid', 'startedOn')
    }
    const others = await rows.findTaughtOfferings(c.tx, teacherId)
    const [warnings] = await clashWarnings(c.tx, [{ touched: [offeringId], others }], hebronNow(c.now))
    if (!teacher.active) warnings.unshift({ code: 'W9', params: {} })
    const groups = groupWarnings(null, warnings)
    const stop = unconfirmed(groups, confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    const id = await rows.insertAssignment(c.tx, { offeringId, teacherId, startedOn, startedById: c.actorId })
    const details = { assignmentId: id, teacherId, offeringId, date: startedOn, warnings }
    await recordChange(c, [{ action: 'teacher_assigned', details }])
    return { success: true, data: { id } }
  })

/** 6.7. The teacher loses the access with the next request (6.8) */
export const endAssignment: Op<{ assignmentId: string }> = (ctx, { assignmentId }) =>
  runChange(ctx, async (c) => {
    if (c.actorId === null) return fail('auth.actionForbidden')
    const assignment = await rows.findOpenAssignment(c.tx, assignmentId)
    if (!assignment) return fail('academics.staleData')
    await rows.saveAssignmentEnd(c.tx, assignmentId, c.today, c.actorId)
    await recordChange(c, [
      { action: 'teacher_unassigned', details: { assignmentId, ...assignment, date: c.today } },
    ])
    return DONE
  })
