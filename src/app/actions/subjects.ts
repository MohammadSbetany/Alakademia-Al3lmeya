'use server'

import { z } from 'zod'
import {
  authorizeChange, changeInput, createSubject, deleteSubject, fail, runAction, updateSubject, type Outcome,
} from '@/lib/academics'

const { id, name } = changeInput

const newSubject = z.strictObject({ name })

export async function createSubjectAction(raw: unknown): Promise<Outcome<{ id: string }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newSubject, raw, createSubject)
}

// `shown` is what the page showed (20.13)
const shown = z.strictObject({ name, stopped: z.boolean() })
const changedSubject = z.strictObject({ id, name: name.optional(), stopped: z.boolean().optional(), shown })

/** A new name, `stopped`, or both. A field that is not sent stays as it is */
export async function updateSubjectAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, changedSubject, raw, updateSubject)
}

const emptySubject = z.strictObject({ id, shown })

/** Only a subject that nothing belongs to */
export async function deleteSubjectAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, emptySubject, raw, deleteSubject)
}
