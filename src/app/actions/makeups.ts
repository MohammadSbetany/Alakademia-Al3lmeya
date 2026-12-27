'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome, type RefusedStudent } from '@/lib/academics'
import { changeMakeup, examInput, giveMakeups, missingMoment, toPeriod, withdrawMakeup } from '@/lib/exams'

// Only admin gives, changes and withdraws makeup exams (14.1)

const { id, confirmed } = changeInput
const { period } = examInput
const MAX_STUDENTS = 100

const newMakeups = z.strictObject({ examId: id, studentIds: z.array(id).min(1).max(MAX_STUDENTS), period, confirmed })

type Given = { given: string[]; refused: RefusedStudent[] }
/** Also accepts the request of a student (11.10) */
export async function giveMakeupsAction(raw: unknown): Promise<Outcome<Given>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newMakeups, raw, async (ctx, { period, ...rest }): Promise<Outcome<Given>> => {
    const dates = toPeriod(period)
    return dates ? giveMakeups(ctx, { ...rest, ...dates }) : missingMoment(period)
  })
}

const changedMakeup = z.strictObject({ makeupId: id, seen: period, period, confirmed })

export async function changeMakeupAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, changedMakeup, raw, async (ctx, { period, seen, ...rest }): Promise<Outcome<null>> => {
    const [dates, before] = [toPeriod(period), toPeriod(seen)]
    if (!before) return fail('academics.staleData')
    return dates ? changeMakeup(ctx, { ...rest, seen: before, ...dates }) : missingMoment(period)
  })
}

const withdrawnMakeup = z.strictObject({ makeupId: id, confirmed })

export async function withdrawMakeupAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, withdrawnMakeup, raw, withdrawMakeup)
}
