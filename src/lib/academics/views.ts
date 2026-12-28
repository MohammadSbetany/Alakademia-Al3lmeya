import { z } from 'zod'
import type { RecitationResult, Semester } from '@/generated/prisma/client'
import { compareArabic } from '@/lib/arabic'
import { db } from '@/lib/db'
import { findEmptySubjects, isEmptyClass, isEmptyYear } from '@/lib/db/queries/academic-deletes'
import * as lists from '@/lib/db/queries/academic-lists'
import { findRecitationsInUse, loadMoves, loadStudents } from '@/lib/db/queries/academic-state'
import { subjectsByClass } from './access'
import { fromColumn, hebronDay, type Day } from './calendar'
import { isId } from './input'
import {
  classLabel, earlierEnrollments, enrollmentStatus, leftOutSubjects, MAX_SUBJECTS_PER_SEMESTER, newYearDates,
  shownMembership, yearName, type ClassLabel,
} from './rules'
import type { StudyYear, YearDates } from './state'

// What the pages show. Nothing here changes data. First the admin pages: their caller has checked that the user is
// an admin. The pages of teachers and students are at the end.

export const PAGE_SIZE = 20

export async function pageOf<T>(
  page: number, total: number, find: (skip: number, take: number) => Promise<T[]>, size = PAGE_SIZE
) {
  const pages = Math.max(1, Math.ceil(total / size))
  const shown = Math.min(page, pages)
  return { rows: await find((shown - 1) * size, size), page: shown, pages }
}

// Unknown values count as not given, and a wrong page number as the first page
export const pageNumber = z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).catch(1)

export type YearSummary = YearDates & { id: string; name: string }

const named = (year: YearDates & { id: string }): YearSummary => ({ ...year, name: yearName(year) })

export async function getAcademicYears() {
  const years = (await lists.findYears(db)).map(named)
  return { years, defaults: newYearDates(years, hebronDay(new Date())) }
}

/** Null: no such year */
export async function getAcademicYear(id: string) {
  id = id.toLowerCase() // The spelling of the database
  const year = (await lists.findYears(db)).find((row) => row.id === id)
  if (!year) return null
  const ended = hebronDay(new Date()) > year.endDate
  return {
    year: named(year),
    passMark: await lists.findPassMark(db, id),
    hasFirstYearClass: (await lists.countFirstYearClasses(db, id)) > 0,
    /** 2.14: only after the year has ended */
    withoutResult: ended ? await lists.countOpenMainMemberships(db, id) : 0,
    /** Nothing belongs to it, so it can be deleted (22.3) */
    empty: await isEmptyYear(db, id),
  }
}

export type SubjectRow = { id: string; name: string; stopped: boolean }

export async function getSubjects(): Promise<SubjectRow[]> {
  const rows = await lists.findSubjects(db)
  return rows.map(({ stoppedAt, ...row }) => ({ ...row, stopped: stoppedAt !== null }))
}

/** For the page of the subjects. `empty`: nothing belongs to it, so it can be deleted (22.2) */
export async function getSubjectList(): Promise<(SubjectRow & { empty: boolean })[]> {
  const [subjects, empty] = [await getSubjects(), await findEmptySubjects(db)]
  return subjects.map((subject) => ({ ...subject, empty: empty.has(subject.id) }))
}

/** A class is always shown with its study year and academic year (4.6) */
export type ClassSummary = { id: string; name: string; studyYear: StudyYear; year: { id: string; name: string } }

type ClassRow = NonNullable<Awaited<ReturnType<typeof lists.findClass>>>

const yearOf = ({ academicYear: { startDate, endDate } }: { academicYear: { startDate: Date; endDate: Date } }) =>
  yearName({ startDate: fromColumn(startDate), endDate: fromColumn(endDate) })

export const toClass = (row: ClassRow): ClassSummary => ({
  id: row.id,
  name: row.name,
  studyYear: row.studyYear as StudyYear, // A check constraint allows only 1 to 4
  year: { id: row.academicYear.id, name: yearOf(row) },
})

const classQuery = z.object({
  year: z.uuid().optional().catch(undefined),
  studyYear: z.enum(['1', '2', '3', '4']).transform((value) => Number(value) as StudyYear).optional().catch(undefined),
  page: pageNumber,
})

/** 18.2: the year that contains today, else the next one, else the latest. `years` has the latest first */
export function defaultYear<T extends { startDate: string; endDate: string }>(years: T[], today: string): T | undefined {
  return (
    years.find((year) => year.startDate <= today && today <= year.endDate) ??
    years.findLast((year) => year.startDate > today) ??
    years[0]
  )
}

export async function getClassList(query: Record<string, unknown>) {
  const { year, studyYear, page } = classQuery.parse(query)
  const years = (await lists.findYears(db)).map(named)
  const shown = years.find((row) => row.id === year) ?? defaultYear(years, hebronDay(new Date()))
  if (!shown) return { years, academicYearId: undefined, studyYear, classes: [], page: 1, pages: 1 }
  const filter = { academicYearId: shown.id, studyYear }
  const found = await pageOf(page, await lists.countClasses(db, filter), (skip, take) =>
    lists.findClasses(db, filter, { skip, take })
  )
  return { years, academicYearId: shown.id, studyYear, classes: found.rows.map(toClass), page: found.page, pages: found.pages }
}

/** `empty`: nothing belongs to it, so it can be deleted (22.1) */
export async function getClassSummary(id: string): Promise<(ClassSummary & { empty: boolean }) | null> {
  const row = isId(id) ? await lists.findClass(db, id) : null
  return row && { ...toClass(row), empty: await isEmptyClass(db, row.id) }
}

export type OfferingChoiceData = {
  id: string
  subjectId: string
  academicYearId: string
  semester: 'FIRST' | 'SECOND'
  classes: ClassSummary[]
  teachers: { name: string; active: boolean }[]
}

const toTeacherName = ({ teacher }: { teacher: { fullName: string; deactivatedAt: Date | null } }) => ({
  name: teacher.fullName,
  active: !teacher.deactivatedAt,
})

/** The offerings of one year, to choose from */
export async function getOfferingChoices(academicYearId: string): Promise<OfferingChoiceData[]> {
  return (await lists.findOfferingChoices(db, academicYearId)).map(
    ({ classSubjects, assignments, ...offering }) => ({
      ...offering,
      classes: classSubjects.map((link) => toClass(link.class)),
      teachers: assignments.map(toTeacherName),
    })
  )
}

/** What the forms for classes and their subjects choose from, with the offerings of the year shown first */
export async function getClassFormData() {
  const today = hebronDay(new Date())
  const years = (await lists.findYears(db)).map(named)
  const defaultYearId = defaultYear(years, today)?.id
  const offerings = defaultYearId ? await getOfferingChoices(defaultYearId) : []
  return {
    years: years.map(({ id, name }) => ({ id, name })),
    defaultYearId,
    // A stopped subject is not picked for a class (3.5)
    subjects: (await getSubjects()).filter((subject) => !subject.stopped),
    offerings,
  }
}

export type ClassSubjectRow = {
  id: string
  semester: 'FIRST' | 'SECOND'
  subjectId: string
  subject: string
  offeringId: string
  teachers: { name: string; active: boolean }[]
}

export async function getClassPage(id: string) {
  const row = isId(id) ? await lists.findClass(db, id) : null
  if (!row) return null
  const subjects: ClassSubjectRow[] = (await lists.findClassSubjects(db, id)).map(
    ({ offering, ...link }) => ({
      ...link,
      subject: offering.subject.name,
      teachers: offering.assignments.map(toTeacherName),
    })
  )
  // Nobody continues after the fourth year
  const later =
    row.studyYear < 4 ? await lists.findLaterClasses(db, row.studyYear + 1, row.academicYear.startDate) : []
  const nextClasses = later.map(toClass)
  // A next class that does not fit any more counts as not set
  const nextClassId = nextClasses.find((next) => next.id === row.nextClassId)?.id ?? null
  return { class: toClass(row), subjects, nextClasses, nextClassId }
}

export type StudentChoice = {
  id: string
  name: string
  active: boolean
  /** Only when another student of the list has the same name */
  idLast4?: string
  /** The semesters in which the student has fewer subjects than usual: there they are chosen at first */
  room: ('FIRST' | 'SECOND')[]
}

export async function getAddSubjectData(classId: string) {
  const found = await getClassPage(classId)
  if (!found) return null
  const { year } = found.class
  const students = await lists.findClassStudents(db, classId)
  const counting = await lists.findCountingEnrollments(db, students.map((s) => s.id), year.id)
  const subjects = (await getSubjects()).filter((subject) => !subject.stopped)
  const offerings = await getOfferingChoices(year.id)

  const choices: StudentChoice[] = students.map((student) => ({
    id: student.id,
    name: student.fullName,
    active: !student.deactivatedAt,
    idLast4: students.some((other) => other.id !== student.id && other.fullName === student.fullName)
      ? student.idNumberLast4
      : undefined,
    room: (['FIRST', 'SECOND'] as const).filter(
      (semester) =>
        counting.filter((e) => e.studentId === student.id && e.offering.semester === semester).length <
        MAX_SUBJECTS_PER_SEMESTER
    ),
  }))
  return {
    class: found.class,
    taken: found.subjects.map(({ semester, subjectId }) => ({ semester, subjectId })),
    subjects,
    offerings,
    students: choices,
  }
}

type Teacher = {
  name: string
  active: boolean
  /** Only when another teacher on the page has the same name */
  idLast4?: string
}

/** Without the students: adminGrades() has them, with their grades */
export async function getOfferingPage(id: string, teacherSearch: string) {
  const row = isId(id) ? await lists.findOffering(db, id) : null
  if (!row) return null

  const open = row.assignments.filter((a) => !a.endedOn)
  const found = await lists.findTeacherChoices(db, teacherSearch, open.map((a) => a.teacherId))
  const people = new Map([
    ...row.assignments.map((a) => [a.teacherId, a.teacher] as const),
    ...found.map((teacher) => [teacher.id, teacher] as const),
  ])
  const teacherOf = (teacherId: string): Teacher => {
    const { fullName, idNumberLast4, deactivatedAt } = people.get(teacherId)!
    const shared = [...people].some(([other, person]) => other !== teacherId && person.fullName === fullName)
    return { name: fullName, active: !deactivatedAt, idLast4: shared ? idNumberLast4 : undefined }
  }

  return {
    id: row.id,
    subject: row.subject.name,
    semester: row.semester,
    yearId: row.academicYear.id,
    year: yearOf(row),
    today: hebronDay(new Date()),
    classes: row.classSubjects.map((link) => toClass(link.class)),
    teachers: open.map((a) => ({ assignmentId: a.id, ...teacherOf(a.teacherId), startedOn: fromColumn(a.startedOn) })),
    ended: row.assignments.flatMap((a) =>
      a.endedOn
        ? [{ assignmentId: a.id, ...teacherOf(a.teacherId), startedOn: fromColumn(a.startedOn), endedOn: fromColumn(a.endedOn) }]
        : []
    ),
    choices: found.map((teacher) => ({ id: teacher.id, ...teacherOf(teacher.id) })),
  }
}

export type OfferingPage = NonNullable<Awaited<ReturnType<typeof getOfferingPage>>>

// ---- Teachers and students (Requirement 19) ----
// `teacherId` and `studentId` of the person come from the session (20.8). The objects have only the fields of
// design §11, so nothing else can reach the browser. Null is the same for a wrong ID and a forbidden one.

const taughtRow = (row: NonNullable<Awaited<ReturnType<typeof lists.findTaughtOffering>>>) => ({
  id: row.id,
  subject: row.subject.name,
  semester: row.semester,
  year: yearOf(row),
})

/** 19.1 */
export async function getTeacherOfferings(teacherId: string, query: Record<string, unknown>) {
  const total = await lists.countTaughtOfferings(db, teacherId)
  const found = await pageOf(pageNumber.parse(query.page), total, (skip, take) =>
    lists.findTaughtOfferings(db, teacherId, { skip, take })
  )
  const offerings = found.rows.map((row) => ({
    ...taughtRow(row),
    classes: row.classSubjects.map((link) => ({ name: link.class.name, studyYear: link.class.studyYear as StudyYear })),
    students: row._count.enrollments,
  }))
  return { offerings, page: found.page, pages: found.pages }
}

const studentQuery = z.object({
  class: z.string().optional().catch(undefined),
  page: pageNumber,
})

/** 19.3. The search is only by name, because a teacher may not know a phone number. It comes from its cookie */
export async function getTeacherOffering(teacherId: string, offeringId: string, query: Record<string, unknown>, search = '') {
  if (!isId(offeringId)) return null
  const taught = { teacherId, offeringId }
  const row = await lists.findTaughtOffering(db, taught)
  if (!row) return null
  const input = studentQuery.parse(query)
  const classes = await lists.findTaughtClasses(db, taught)
  const classId = classes.find((c) => c.id === input.class)?.id
  const filter = { ...taught, search, classId }
  const found = await pageOf(input.page, await lists.countTaughtStudents(db, filter), (skip, take) =>
    lists.findTaughtStudents(db, filter, { skip, take })
  )
  return {
    ...taughtRow(row),
    subjectId: row.subjectId,
    search,
    classId,
    classes,
    students: found.rows.map(({ membership: { student, class: c } }) => ({
      id: student.id,
      name: student.fullName,
      className: c.name,
    })),
    page: found.page,
    pages: found.pages,
  }
}

export type RecitationInUse = { result: RecitationResult; recitedOn: Day }

/** Without the person who entered it, and without older entries (19.4, 19.5, 19.11) */
async function recitationInUse(studentId: string): Promise<RecitationInUse | null> {
  const [entry] = await findRecitationsInUse(db, [studentId])
  return entry ? { result: entry.result, recitedOn: entry.recitedOn } : null
}

/** 19.4, for a student who takes this offering */
export async function getTeacherRecitation(
  teacherId: string,
  offeringId: string,
  studentId: string
): Promise<{ name: string; recitation: RecitationInUse | null } | null> {
  if (!isId(offeringId) || !isId(studentId)) return null
  const student = await lists.findTaughtStudent(db, { teacherId, offeringId }, studentId)
  return student && { name: student.fullName, recitation: await recitationInUse(studentId) }
}

/** Only for this section: the history has much that a student may not see */
async function loadOwn(studentId: string) {
  const s = (await loadStudents(db, [studentId])).get(studentId)
  if (!s) return null
  const years = new Map((await lists.findYears(db)).map((year) => [year.id, year]))
  return { s, years }
}
type Own = NonNullable<Awaited<ReturnType<typeof loadOwn>>>

export type StudentClass = {
  id: string
  name: string
  studyYear: StudyYear
  year: string
  label: ClassLabel
  /** The subjects that the student took or takes there. In the list of classes only for single subjects (17.4) */
  subjects: string[]
}

/** Every class once, the latest year first. No class that was a mistake (12.10, 17.2, 19.6) */
async function classesOf({ s, years }: Own) {
  const taken = subjectsByClass(s, await loadMoves(db, [s.id])).filter((x) => x.enrolled)
  const names = new Map(s.enrollments.map((e) => [e.offering.subjectId, e.offering.subject]))
  const shown = [...new Set(s.memberships.map((m) => m.class.id))].flatMap((id) => shownMembership(s, id) ?? [])
  return shown
    .sort(
      (a, b) =>
        b.class.year.startDate.localeCompare(a.class.year.startDate) || b.openedAt.getTime() - a.openedAt.getTime()
    )
    .map(({ kind, class: { id, name, studyYear, year } }) => {
      const subjects = taken.filter((x) => x.classId === id).map((x) => names.get(x.subjectId)!)
      const row: StudentClass = {
        id, name, studyYear, year: yearName(years.get(year.id)!), label: classLabel(s, id)!,
        subjects: subjects.sort(compareArabic),
      }
      return { kind, row }
    })
}

/** 19.6 */
export async function getStudentClasses(studentId: string): Promise<StudentClass[]> {
  const own = await loadOwn(studentId)
  if (!own) return []
  return (await classesOf(own)).map(({ kind, row }) => (kind === 'MAIN' ? { ...row, subjects: [] } : row))
}

/** 19.7. Null: never in this class, or only by mistake, or no such class */
export async function getStudentClass(studentId: string, classId: string): Promise<StudentClass | null> {
  const own = await loadOwn(studentId)
  const id = classId.toLowerCase() // The spelling of the database
  return (own && (await classesOf(own)).find(({ row }) => row.id === id)?.row) ?? null
}

export type StudentClassOffering = { offeringId: string; subject: string; semester: Semester }

/**
 * 10.5 of the lectures spec: the offerings behind the subjects of getStudentClass(), to link each to its attendance.
 * Also an enrollment that moved to another class since.
 */
export async function getStudentClassOfferings(studentId: string, classId: string): Promise<StudentClassOffering[]> {
  const own = await loadOwn(studentId)
  if (!own) return []
  const { s } = own
  const here = new Set(s.memberships.filter((m) => m.class.id === classId && !m.mistakeActionId).map((m) => m.id))
  const moves = await loadMoves(db, [s.id])
  const moved = new Set(moves.filter((x) => here.has(x.fromMembershipId)).map((x) => x.enrollmentId))
  const found = new Map(
    s.enrollments
      .filter((e) => here.has(e.membershipId) || moved.has(e.id))
      .map(({ offering: { id, subject, semester } }) => [id, { offeringId: id, subject, semester }])
  )
  return [...found.values()].sort((a, b) => compareArabic(a.subject, b.subject) || a.semester.localeCompare(b.semester))
}

export type StudentSemester = {
  year: string
  semester: Semester
  startsOn: Day
  endsOn: Day
  /** `repeatOf`: the study year that a repeat counts for (19.9). Null: no repeat */
  subjects: { subject: string; className: string; repeatOf: StudyYear | null }[]
}

/** 19.8 to 19.11 */
export async function getStudentSubjects(studentId: string) {
  const own = await loadOwn(studentId)
  if (!own) return null
  const { s, years } = own
  const today = hebronDay(new Date())
  const classNames = new Map(s.memberships.map((m) => [m.id, m.class.name]))
  const semesters = new Map<string, StudentSemester>()
  for (const e of s.enrollments) {
    if (enrollmentStatus(s, e, today) !== 'ACTIVE') continue
    const { subject, semester } = e.offering
    const year = years.get(e.offering.year.id)!
    const [startsOn, endsOn] =
      semester === 'FIRST' ? [year.semester1Start, year.semester1End] : [year.semester2Start, year.semester2End]
    const group = semesters.get(startsOn) ?? { year: yearName(year), semester, startsOn, endsOn, subjects: [] }
    semesters.set(startsOn, group)
    const isRepeat = earlierEnrollments(s, e.offering, today).length > 0
    const className = classNames.get(e.membershipId)!
    group.subjects.push({ subject, className, repeatOf: isRepeat ? e.countedStudyYear : null })
  }
  for (const { subjects } of semesters.values()) subjects.sort((a, b) => compareArabic(a.subject, b.subject))
  return {
    semesters: [...semesters.values()].sort((a, b) => a.startsOn.localeCompare(b.startsOn)),
    leftOut: leftOutSubjects(s).map(({ subject, studyYear }) => ({ subject, studyYear })),
    recitation: await recitationInUse(studentId),
  }
}
