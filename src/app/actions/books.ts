'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import {
  changedClasses, publishUpload, removeUpload, restoreFile, setEditionHidden, startUpload, updateEdition,
  type ChangedClass,
} from '@/lib/books'
import { MAX_TITLE_LENGTH } from '@/lib/books/form-rules'

const { id } = changeInput

// Too large files get their own message from the operation
const newUpload = z.strictObject({ subjectId: id, fileName: z.string().max(1000), sizeBytes: z.int().min(0) })

/** The browser then sends the parts to /api/books/uploads/[uploadId]/parts/[part] */
export async function startBookUpload(raw: unknown): Promise<Outcome<{ uploadId: string; partBytes: number }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newUpload, raw, ({ actor }, input) => startUpload(actor.id, input), () => {}) // The page stays as it is while the file is uploaded
}

const oneUpload = z.strictObject({ uploadId: id })

export async function cancelBookUpload(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, oneUpload, raw, async (_ctx, { uploadId }) =>
    (await removeUpload(uploadId)) ? { success: true, data: null } : fail('academics.staleData')
  )
}

const plannedChange = z.strictObject({
  subjectId: id,
  change: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('replace'), editionId: id }),
    z.strictObject({ kind: z.literal('edition'), startYearId: id }),
    z.strictObject({ kind: z.literal('move'), editionId: id, startYearId: id }),
  ]),
})

/** The classes for the confirmation dialog. Changes nothing */
export async function previewBookChange(raw: unknown): Promise<Outcome<ChangedClass[]>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, plannedChange, raw, (_ctx, { subjectId, change }) => changedClasses(subjectId, change), () => {})
}

// The four changes below are sent only from a confirmation dialog, with the version that the page showed (13.4)
const base = { subjectId: id, version: z.string().regex(/^[0-9a-f]{64}$/) }
/** An empty title is the standard title. Without control characters and half characters: PostgreSQL refuses some of them */
const title = z.string().trim().max(MAX_TITLE_LENGTH).transform((text) => text.replace(/[\p{Cc}\p{Cs}]/gu, '').trim() || null)

const newBook = z.strictObject({
  ...base,
  uploadId: id,
  target: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('first'), title }),
    z.strictObject({ kind: z.literal('replace'), editionId: id }),
    z.strictObject({ kind: z.literal('edition'), startYearId: id, title }),
  ]),
})

export async function publishBook(raw: unknown): Promise<Outcome<{ fileId: string }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newBook, raw, publishUpload)
}

const olderFile = z.strictObject({ ...base, fileId: id })

export async function restoreBookFile(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, olderFile, raw, restoreFile)
}

const changedEdition = z.strictObject({ ...base, editionId: id, title, startYearId: id.nullable() })

export async function updateBookEdition(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, changedEdition, raw, updateEdition)
}

const visibility = z.strictObject({ ...base, editionId: id, hidden: z.boolean() })

export async function setBookEditionHidden(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, visibility, raw, setEditionHidden)
}
