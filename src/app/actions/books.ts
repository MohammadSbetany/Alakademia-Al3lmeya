'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { removeUpload, startUpload } from '@/lib/books'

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
