'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import {
  authorizeChange, changeInput, createAcademicYear, fail, runAction, updateAcademicYear, type Outcome,
} from '@/lib/academics'

const { id, day, confirmed } = changeInput

const dates = z.strictObject({
  startDate: day,
  endDate: day,
  semester1Start: day,
  semester1End: day,
  semester2Start: day,
  semester2End: day,
})

/** Goes to the page of the new year */
export async function createAcademicYearAction(raw: unknown): Promise<Outcome<{ id: string }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, dates, raw, createAcademicYear, (year) => redirect(`/admin/academic-years/${year.id}`))
}

// `shown` is what the page showed when it was opened
const changedDates = dates.extend({ id, shown: dates, confirmed })

export async function updateAcademicYearAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, changedDates, raw, updateAcademicYear)
}
