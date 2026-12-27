'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import {
  closeLectures, createLectures, lectureInput, MAX_LECTURES, restoreLecture, timeInput, updateLectures,
} from '@/lib/lectures'

const { id, confirmed } = changeInput
const { day, time } = lectureInput

const newLectures = z.strictObject({
  offeringId: id,
  lectures: z.array(z.strictObject({ day, start: time, end: time })).max(MAX_LECTURES),
  confirmed,
})

/** One lecture, or the ticked ones of the weekly preview */
export async function createLecturesAction(raw: unknown): Promise<Outcome<{ ids: string[] }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newLectures, raw, createLectures)
}

// As the page showed it, so a lecture that was changed in the meantime is not overwritten
const shown = z.strictObject({
  id,
  day: changeInput.day,
  start: timeInput,
  end: timeInput,
  status: z.enum(['SCHEDULED', 'CANCELLED', 'MISTAKE']),
})
const selected = z.array(shown).min(1).max(MAX_LECTURES)

const newTimes = z.strictObject({ lectures: selected, day: day.optional(), start: time, end: time, confirmed })

/** A new day and times for one lecture, or new times for several */
export async function updateLecturesAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newTimes, raw, updateLectures)
}

const closed = z.strictObject({ lectures: selected, status: z.enum(['CANCELLED', 'MISTAKE']), confirmed })

export async function closeLecturesAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, closed, raw, closeLectures)
}

const restored = z.strictObject({ lecture: shown, confirmed })

export async function restoreLectureAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, restored, raw, restoreLecture)
}
