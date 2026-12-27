import { db } from '@/lib/db'
import * as lists from '@/lib/db/queries/academic-lists'
import { hebronDay } from './calendar'
import { newYearDates, yearName } from './rules'
import type { YearDates } from './state'

// What the admin pages show. The caller has checked that the user is an admin. Nothing here changes data.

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
