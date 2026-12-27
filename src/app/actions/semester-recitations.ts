'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { changeSemesterRecitation, setRequiredHizb } from '@/lib/grades/recitations'

const { id, day, semester, studyYear } = changeInput

const result = z.enum(['PASSED', 'NOT_PASSED'])
/** `seen` is what the page showed. Without a result, the entry is cancelled */
const change = z.strictObject({ id, seen: z.strictObject({ result, recitedOn: day }), result: result.nullable(), recitedOn: day })

export async function changeSemesterRecitationAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, change, raw, changeSemesterRecitation)
}

// Any number: the operation has the message for one that is no hizb
const numbers = z.array(z.number()).max(60)
const hizb = z.strictObject({ studyYear, semester, seen: numbers, numbers })

export async function setRequiredHizbAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, hizb, raw, setRequiredHizb)
}
