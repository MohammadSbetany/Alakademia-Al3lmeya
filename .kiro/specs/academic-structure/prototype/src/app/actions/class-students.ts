'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'
import { fail, type Outcome } from '@/lib/academics/change'
import { addStudents, type AddResult } from '@/lib/academics/main-membership'
import { authorizeChange } from '@/lib/academics/server-context'

const input = z.strictObject({
  classId: z.uuid(),
  studentIds: z.array(z.uuid()).min(1).max(100),
  offeringIds: z.array(z.uuid()).max(20),
  startedOn: z.iso.date(),
  confirmed: z.array(z.string().length(64)).max(101),
})

export async function addStudentsAction(raw: unknown): Promise<Outcome<AddResult>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  const parsed = input.safeParse(raw)
  if (!parsed.success) return fail('academics.staleData')
  const outcome = await addStudents(ctx, parsed.data)
  if (outcome.success) refresh()
  return outcome
}
