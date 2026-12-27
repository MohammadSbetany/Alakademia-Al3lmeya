import { logUnexpectedError } from '@/lib/security/log-error'
import { z } from 'zod'
import { fail } from '@/lib/academics/change'
import { requireAuth } from '@/lib/auth'
import { hasOwnOrigin } from '@/lib/security/origin'
import { checkUpload, finishUpload } from '@/lib/books/uploads'

export async function POST(request: Request, context: { params: Promise<{ uploadId: string }> }) {
  const { user } = await requireAuth() // authorizeChange(['ADMIN']) in the real code
  if (user.role !== 'ADMIN' || !hasOwnOrigin(request.headers)) return Response.json(fail('auth.actionForbidden'), { status: 403 })
  const id = z.uuid().safeParse((await context.params).uploadId)
  if (!id.success) return Response.json(fail('academics.staleData'), { status: 409 })
  try {
    const joined = await finishUpload(id.data)
    const result = joined.success ? await checkUpload(id.data) : joined
    return Response.json(result, { status: result.success ? 200 : 409 })
  } catch (error) {
    logUnexpectedError(`Book storage, upload ${id.data}`, error)
    return Response.json(fail('books.saveFailed'), { status: 503 })
  }
}
