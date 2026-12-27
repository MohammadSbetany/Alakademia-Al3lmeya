import { z } from 'zod'
import { authorizeChange, fail } from '@/lib/academics'
import { savePart } from '@/lib/books'
import { hasOwnOrigin, logUnexpectedError } from '@/lib/security'
import { PART_BYTES } from '@/lib/storage'

type Context = { params: Promise<{ uploadId: string; part: string }> }

const address = z.object({ uploadId: z.uuid(), part: z.string().regex(/^[1-9]\d{0,2}$/).transform(Number) })
const stale = () => Response.json(fail('academics.staleData'), { status: 409 })

/** One part of a book. The body is the bytes. A part can be sent again */
export async function PUT(request: Request, { params }: Context) {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx || !hasOwnOrigin(request.headers)) {
    return Response.json(fail('auth.actionForbidden'), { status: 403 })
  }
  const input = address.safeParse(await params)
  // Before the body is read. A body without a length could be endless
  const length = Number(request.headers.get('content-length'))
  if (!input.success || !(length > 0 && length <= PART_BYTES)) return stale()

  const { uploadId, part } = input.data
  try {
    const result = await savePart(uploadId, part, new Uint8Array(await request.arrayBuffer()))
    return Response.json(result, { status: result.success ? 200 : 409 })
  } catch (error) {
    logUnexpectedError(`Book storage, upload ${uploadId}, part ${part}`, error)
    return Response.json(fail('books.saveFailed'), { status: 503 })
  }
}
