import { logUnexpectedError } from '@/lib/security/log-error'
import { z } from 'zod'
import { fileAccess } from '@/lib/books/access'
import { pageKey } from '@/lib/books/keys'
import { requireAuth } from '@/lib/auth'
import { PRIVATE, problem } from '@/lib/books/responses'
import { bookStorage } from '@/lib/storage'

const params = z.object({ fileId: z.uuid(), page: z.coerce.number().int().min(1) })

export async function GET(_request: Request, context: { params: Promise<{ fileId: string; page: string }> }) {
  const { user } = await requireAuth()
  const input = params.safeParse(await context.params)
  if (!input.success) return problem('forbidden')
  const { fileId, page } = input.data
  const access = await fileAccess(user, fileId)
  if (!access.ok) return problem(access.reason)
  if (page > access.file.pageCount) return problem('forbidden')
  try {
    const { body, size } = await bookStorage().open(pageKey(fileId, page))
    return new Response(body, { headers: { ...PRIVATE, 'content-type': 'application/pdf', 'content-length': String(size) } })
  } catch (error) {
    logUnexpectedError(`Book storage, file ${fileId}, page ${page}`, error)
    return problem('storage')
  }
}
