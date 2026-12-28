import { z } from 'zod'
import type { Day, Now, Time } from '@/lib/academics/calendar'
import { compareArabic } from '@/lib/arabic'
import { oneState } from '@/lib/db/one-state'
import {
  findSheetOffering, sheetAttendance, sheetLectures, sheetMonths, sheetStudents, type SheetOffering, type SheetStudent,
} from '@/lib/db/queries/offering-sheet'
import { clock, isId } from './views'

/** More columns than this are too narrow on paper (A4) */
const MAX_COLUMNS = 12

export type SheetColumn = {
  day: Day
  /** Only when the offering has two lectures on this day */
  start: Time | null
}
export type Sheet = {
  className: string
  /** Empty for signatures */
  columns: SheetColumn[]
  /** `listed`: for each column, whether the student is on the list of this lecture */
  students: { name: string; listed: boolean[] }[]
}
export type OfferingSheets = SheetOffering & {
  kind: 'attendance' | 'signatures'
  /** YYYY-MM. Null: no lecture that takes place, or signatures */
  month: string | null
  months: string[]
  sheets: Sheet[]
}

const sheetQuery = z.object({
  kind: z.enum(['attendance', 'signatures']).catch('attendance'),
  month: z.string().catch(''),
})

/** The month from the address when it has a lecture, or the present one, the next one, the last one */
const chosenMonth = (months: string[], asked: string, now: Now): string | null =>
  (months.includes(asked) ? asked : months.find((month) => month >= now.day.slice(0, 7)) ?? months.at(-1)) ?? null

/** Parts of nearly the same size, so that no sheet has a single column */
function inParts<T>(items: T[]): T[][] {
  const size = Math.ceil(items.length / Math.ceil(items.length / MAX_COLUMNS))
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size))
}

/** By class and name. Two students with the same name keep their order */
function byClass(students: SheetStudent[]): [string, SheetStudent[]][] {
  const classes = Map.groupBy(students, (student) => student.classId)
  return [...classes.values()]
    .map((rows): [string, SheetStudent[]] => [
      rows[0].className,
      rows.sort((a, b) => compareArabic(a.name, b.name) || (a.studentId < b.studentId ? -1 : 1)),
    ])
    .sort(([a], [b]) => compareArabic(a, b))
}

/**
 * 8.10, 9.9: names and class only, without any ID. The caller has checked the role. `teacherId` comes from the session and is null for admin.
 * Null: no offering with this ID, or no open assignment of this teacher.
 */
export async function getOfferingSheets(
  teacherId: string | null, offeringId: string, query: Record<string, unknown>, now: Now = clock()
): Promise<OfferingSheets | null> {
  if (!isId(offeringId)) return null
  const { kind, month: asked } = sheetQuery.parse(query)
  const of = { offeringId, teacherId }
  return oneState(async (tx) => {
    const offering = await findSheetOffering(tx, of)
    if (!offering) return null
    if (kind === 'signatures') {
      const sheets = byClass(await sheetStudents(tx, of)).map(([className, rows]): Sheet =>
        ({ className, columns: [], students: rows.map(({ name }) => ({ name, listed: [] })) }))
      return { ...offering, kind, month: null, months: [], sheets }
    }
    const months = await sheetMonths(tx, of)
    const month = chosenMonth(months, asked, now)
    if (month === null) return { ...offering, kind, month, months, sheets: [] }
    const lectures = await sheetLectures(tx, of, month)
    const twice = (day: Day) => lectures.filter((lecture) => lecture.day === day).length > 1
    const sheets = byClass(await sheetAttendance(tx, of, month)).flatMap(([className, rows]) =>
      inParts(lectures).map((part): Sheet => ({
        className,
        columns: part.map(({ day, start }) => ({ day, start: twice(day) ? start : null })),
        students: rows.map(({ name, lectures: own }) => ({ name, listed: part.map(({ id }) => own.includes(id)) })),
      })))
    return { ...offering, kind, month, months, sheets }
  })
}
