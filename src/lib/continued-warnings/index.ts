import { z } from 'zod'
import type { AuditAction } from '@/lib/audit'
import type { Warning, WarningCode } from '@/lib/academics'
import { db } from '@/lib/db'
import { continuedPage, type ContinuedRow } from '@/lib/db/queries/continued-warnings'
import { messages } from '@/lib/i18n'
import { readWarning, WARNING_CODES, warningCode } from './stored-warnings'

// The times that admin went on after a warning (academic-structure 1.13 to 1.17). Only for the page of admin

const t = messages.continuedWarnings

/** These never save a warning. Every other action needs a name, so a new one does not compile without a decision */
type WithoutWarnings =
  | `account_${string}` | 'admin_created' | `login_${string}` | 'system_initialized' | 'database_restored' | 'all_sessions_ended'
  | 'academic_year_created' | `subject_${'created' | 'updated'}` | 'teacher_unassigned' | `year3_recitation_${string}` | `book_${string}`
  | `question_${string}` | `questions_${string}` | 'exam_published' | 'exam_intro_changed' | 'makeup_requested' | 'makeup_rejected'
  | `exam_attempt_${string}` | `activities_grade_${string}` | 'exam_result_declined' | 'recitation_hizb_changed' | `semester_recitation_${string}`
const ACTIONS: Record<Exclude<AuditAction, WithoutWarnings>, string> = t.action
const CODES: Record<WarningCode, string> = t.code

// Unknown values in the address count as not given
const day = z.iso.date().refine((value) => value >= '1900' && value < '3000').catch('')
const query = z.object({
  from: day, to: day, code: warningCode.or(z.literal('')).catch(''),
  page: z.coerce.number().int().min(1).max(1_000_000).catch(1),
})

export type ContinuedTime = {
  at: Date
  name: string
  action: string
  warnings: Warning[]
  /** Some of its warnings cannot be shown any more */
  unreadable: boolean
  students: number
  link: { href: string; text: string } | null
}

/** Newest first, 25 a page. The page has checked that the user is an admin */
export async function getContinuedWarnings(address: Record<string, unknown>) {
  const { page, ...filter } = query.parse(address)
  const found = await continuedPage(db, { from: filter.from || null, to: filter.to || null, code: filter.code || null }, page)
  return { filter, items: found.items.map(toTime), page: found.page, pages: found.pages }
}

/** For the filter, in the order of the codes */
export const warningChoices = () => WARNING_CODES.map((code) => ({ value: code, label: CODES[code] }))

function toTime(row: ContinuedRow): ContinuedTime {
  const all = (row.warnings as unknown[][]).flat().map(readWarning)
  const read = all.filter((warning) => warning !== null)
  return {
    at: row.at, name: row.name, students: row.students,
    action: Object.hasOwn(ACTIONS, row.action) ? ACTIONS[row.action as keyof typeof ACTIONS] : t.otherAction,
    // Many students of one action often have the same warning
    warnings: [...new Map(read.map((warning) => [JSON.stringify(warning), warning])).values()],
    unreadable: read.length < all.length,
    link: linkOf(row),
  }
}

/** The page of what the action changed: the exam or lecture before the student, and the student before the class */
function linkOf(row: ContinuedRow): ContinuedTime['link'] {
  const places = [
    [row.examId, 'exams', t.open.exam],
    [row.lectureId, 'lectures', t.open.lecture],
    [row.studentId, 'students', t.open.student],
    [row.offeringId, 'offerings', t.open.offering],
    [row.classId, 'classes', t.open.class],
    [row.academicYearId, 'academic-years', t.open.year],
  ] as const
  const place = places.find(([id]) => z.uuid().safeParse(id).success)
  return place ? { href: `/admin/${place[1]}/${place[0]}`, text: place[2] } : null
}
