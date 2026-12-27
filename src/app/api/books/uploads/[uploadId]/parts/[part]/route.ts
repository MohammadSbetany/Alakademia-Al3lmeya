import { z } from 'zod'
import { authorizeChange, changeInput, fail } from '@/lib/academics'
import { savePart } from '@/lib/books'
import { answer, forbidden } from '@/lib/http/save-route'
import { hasOwnOrigin, logUnexpectedError } from '@/lib/security'
import { PART_BYTES } from '@/lib/storage'

type Context = { params: Promise<{ uploadId: string; part: string }> }

const address = z.object({ uploadId: changeInput.id, part: z.string().regex(/^[1-9]\d{0,2}$/).transform(Number) })

/** One part of a book. The body is the bytes. A part can be sent again */
export async function PUT(request: Request, { params }: Context) {
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return forbidden()

  const input = address.safeParse(await params)
  // Before the body is read. A body without a length could be endless
  const length = Number(request.headers.get('content-length'))
  if (!input.success || !(length > 0 && length <= PART_BYTES)) return answer(fail('academics.staleData'))

  const { uploadId, part } = input.data
  try {
    return answer(await savePart(uploadId, part, new Uint8Array(await request.arrayBuffer())))
  } catch (error) {
    logUnexpectedError(`Book storage, upload ${uploadId}, part ${part}`, error)
    return Response.json(fail('books.saveFailed'), { status: 503 })
  }
}
