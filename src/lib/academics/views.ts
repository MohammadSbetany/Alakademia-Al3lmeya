import { z } from 'zod'
import { db } from '@/lib/db'
import * as lists from '@/lib/db/queries/academic-lists'
import { fromColumn, hebronDay } from './calendar'
import { MAX_SUBJECTS_PER_SEMESTER, newYearDates, yearName } from './rules'
import type { StudyYear, YearDates } from './state'

// What the admin pages show. The caller has checked that the user is an admin. Nothing here changes data.

export const PAGE_SIZE = 20

/** A text from the address that is no ID would make the database fail */
export const isId = (id: string) => z.uuid().safeParse(id).success

export async function pageOf<T>(page: number, total: number, find: (skip: number, take: number) => Promise<T[]>) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const shown = Math.min(page, pages)
  return { rows: await find((shown - 1) * PAGE_SIZE, PAGE_SIZE), page: shown, pages }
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
  const year = (await lists.findYears(db)).find((row) => row.id === id)
  if (!year) return null
  const ended = hebronDay(new Date()) > year.endDate
  return {
    year: named(year),
    hasFirstYearClass: (await lists.countFirstYearClasses(db, id)) > 0,
    /** 2.14: only after the year has ended */
    withoutResult: ended ? await lists.countOpenMainMemberships(db, id) : 0,
  }
}

export type SubjectRow = { id: string; name: string; stopped: boolean }

export async function getSubjects(): Promise<SubjectRow[]> {
  const rows = await lists.findSubjects(db)
  return rows.map(({ stoppedAt, ...row }) => ({ ...row, stopped: stoppedAt !== null }))
}

/** A class is always shown with its study year and academic year (4.6) */
export type ClassSummary = { id: string; name: string; studyYear: StudyYear; year: { id: string; name: string } }

type ClassRow = NonNullable<Awaited<ReturnType<typeof lists.findClass>>>

export const toClass = ({ id, name, studyYear, academicYear }: ClassRow): ClassSummary => ({
  id,
  name,
  studyYear: studyYear as StudyYear, // A check constraint allows only 1 to 4
  year: {
    id: academicYear.id,
    name: yearName({ startDate: fromColumn(academicYear.startDate), endDate: fromColumn(academicYear.endDate) }),
  },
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

export async function getClassSummary(id: string): Promise<ClassSummary | null> {
  const row = isId(id) ? await lists.findClass(db, id) : null
  return row && toClass(row)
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

export async function getOfferingPage(id: string, query: Record<string, unknown>, teacherSearch: string) {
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

  const students = await pageOf(
    pageNumber.parse(query.page),
    await lists.countOfferingStudents(db, id),
    (skip, take) => lists.findOfferingStudents(db, id, { skip, take })
  )
  const { academicYear } = row
  return {
    id: row.id,
    subject: row.subject.name,
    semester: row.semester,
    year: yearName({ startDate: fromColumn(academicYear.startDate), endDate: fromColumn(academicYear.endDate) }),
    today: hebronDay(new Date()),
    classes: row.classSubjects.map((link) => toClass(link.class)),
    teachers: open.map((a) => ({ assignmentId: a.id, ...teacherOf(a.teacherId), startedOn: fromColumn(a.startedOn) })),
    ended: row.assignments.flatMap((a) =>
      a.endedOn
        ? [{ assignmentId: a.id, ...teacherOf(a.teacherId), startedOn: fromColumn(a.startedOn), endedOn: fromColumn(a.endedOn) }]
        : []
    ),
    choices: found.map((teacher) => ({ id: teacher.id, ...teacherOf(teacher.id) })),
    students: students.rows.map(({ membership }) => ({
      id: membership.student.id,
      name: membership.student.fullName,
      active: !membership.student.deactivatedAt,
      className: membership.class.name,
    })),
    page: students.page,
    pages: students.pages,
  }
}

export type OfferingPage = NonNullable<Awaited<ReturnType<typeof getOfferingPage>>>
