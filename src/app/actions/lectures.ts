'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { createLectures, lectureInput, MAX_LECTURES } from '@/lib/lectures'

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
