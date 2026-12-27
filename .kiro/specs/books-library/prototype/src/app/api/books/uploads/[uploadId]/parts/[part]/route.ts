import { logUnexpectedError } from '@/lib/security/log-error'
import { z } from 'zod'
import { fail } from '@/lib/academics/change'
import { requireAuth } from '@/lib/auth'
import { hasOwnOrigin } from '@/lib/security/origin'
import { savePart } from '@/lib/books/uploads'
import { PART_BYTES } from '@/lib/storage'

const params = z.object({ uploadId: z.uuid(), part: z.coerce.number().int().min(1).max(100) })

export async function PUT(request: Request, context: { params: Promise<{ uploadId: string; part: string }> }) {
  const { user } = await requireAuth() // authorizeChange(['ADMIN']) in the real code
  if (user.role !== 'ADMIN' || !hasOwnOrigin(request.headers)) return Response.json(fail('auth.actionForbidden'), { status: 403 })
  const input = params.safeParse(await context.params)
  const length = Number(request.headers.get('content-length'))
  if (!input.success || !(length > 0 && length <= PART_BYTES)) return Response.json(fail('academics.staleData'), { status: 409 })
  try {
    const bytes = new Uint8Array(await request.arrayBuffer())
    const result = await savePart(input.data.uploadId, input.data.part, bytes)
    return Response.json(result, { status: result.success ? 200 : 409 })
  } catch (error) {
    logUnexpectedError(`Book storage, upload ${input.data.uploadId}`, error)
    return Response.json(fail('books.saveFailed'), { status: 503 })
  }
}
