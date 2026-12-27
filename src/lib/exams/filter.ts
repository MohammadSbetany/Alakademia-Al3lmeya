import { z } from 'zod'
import type { ExamType, Semester } from '@/generated/prisma/enums'
import type { Day } from '@/lib/academics/calendar'
import type { YearDates } from '@/lib/academics/state'
import type { ExamState } from './rules'

const TYPES = ['MIDTERM', 'FINAL', 'ADDITIONAL', 'DEMO'] as const satisfies ExamType[]
const STATES = ['DRAFT', 'PUBLISHED', 'RUNNING', 'ENDED', 'RELEASED', 'CANCELLED'] as const satisfies ExamState[]

/** What the lists of 13.1 and 13.3 can be filtered by. Teachers get the fields of 13.3 */
export type ExamFilter = {
  offeringId?: string
  year?: string
  semester?: Semester
  class?: string
  subject?: string
  type?: ExamType
  state?: ExamState
  /** 13.2 */
  followUp?: boolean
}

const id = z.uuid().optional().catch(undefined)

// Unknown values count as "all", and a wrong page number as the first page
const teacherView = z.object({
  subject: id,
  type: z.enum(TYPES).optional().catch(undefined),
  state: z.enum(STATES).optional().catch(undefined),
  page: z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).catch(1),
})
const adminView = teacherView.extend({
  year: id,
  semester: z.enum(['FIRST', 'SECOND']).optional().catch(undefined),
  class: id,
  followUp: z.literal('yes').transform(() => true).optional().catch(undefined),
})

/** The part of the address that says what a list shows */
export type ExamsView = z.infer<typeof adminView>

export const readExamsView = (area: 'admin' | 'teacher', query: Record<string, unknown>): ExamsView =>
  area === 'admin' ? adminView.parse(query) : teacherView.parse(query)

export function examsPath(area: 'admin' | 'teacher', view: Partial<ExamsView> = {}): string {
  const query = new URLSearchParams()
  for (const name of ['year', 'semester', 'class', 'subject', 'type', 'state'] as const) {
    if (view[name]) query.set(name, view[name])
  }
  if (view.followUp) query.set('followUp', 'yes')
  if (view.page && view.page > 1) query.set('page', String(view.page))
  return `/${area}/exams${query.size > 0 ? `?${query}` : ''}`
}

/** 13.1: the semester that contains today, else the next one, else the last one */
export function currentSemester(years: (YearDates & { id: string })[], today: Day): { year: string; semester: Semester } | undefined {
  const semesters = years
    .flatMap((y) => [
      { year: y.id, semester: 'FIRST' as const, end: y.semester1End },
      { year: y.id, semester: 'SECOND' as const, end: y.semester2End },
    ])
    .sort((a, b) => a.end.localeCompare(b.end))
  // Semesters never overlap, so the first one that has not ended is this one or the next one
  const found = semesters.find(({ end }) => end >= today) ?? semesters.at(-1)
  return found && { year: found.year, semester: found.semester }
}
