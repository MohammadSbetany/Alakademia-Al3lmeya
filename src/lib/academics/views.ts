import { z } from 'zod'
import { db } from '@/lib/db'
import * as lists from '@/lib/db/queries/academic-lists'
import { fromColumn, hebronDay } from './calendar'
import { newYearDates, yearName } from './rules'
import type { StudyYear, YearDates } from './state'

// What the admin pages show. The caller has checked that the user is an admin. Nothing here changes data.

const PAGE_SIZE = 20

/** A text from the address that is no ID would make the database fail */
const isId = (id: string) => z.uuid().safeParse(id).success

async function pageOf<T>(page: number, total: number, find: (skip: number, take: number) => Promise<T[]>) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const shown = Math.min(page, pages)
  return { rows: await find((shown - 1) * PAGE_SIZE, PAGE_SIZE), page: shown, pages }
}

// Unknown values count as not given, and a wrong page number as the first page
const pageNumber = z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).catch(1)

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

const toClass = ({ id, name, studyYear, academicYear }: ClassRow): ClassSummary => ({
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

/** What the forms for classes and their subjects choose from */
export async function getClassFormData() {
  const today = hebronDay(new Date())
  const years = (await lists.findYears(db)).map(named)
  const offerings: OfferingChoiceData[] = (await lists.findOfferingChoices(db)).map(
    ({ classSubjects, assignments, ...offering }) => ({
      ...offering,
      classes: classSubjects.map((link) => toClass(link.class)),
      teachers: assignments.map(({ teacher }) => ({ name: teacher.fullName, active: !teacher.deactivatedAt })),
    })
  )
  return {
    years: years.map(({ id, name }) => ({ id, name })),
    defaultYearId: defaultYear(years, today)?.id,
    // A stopped subject is not picked for a class (3.5)
    subjects: (await getSubjects()).filter((subject) => !subject.stopped),
    offerings,
  }
}
