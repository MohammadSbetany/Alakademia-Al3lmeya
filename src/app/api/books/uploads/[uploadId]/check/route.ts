import { z } from 'zod'
import { authorizeChange, fail } from '@/lib/academics'
import { checkUpload, finishUpload } from '@/lib/books'
import { answer, forbidden } from '@/lib/http/save-route'
import { hasOwnOrigin, logUnexpectedError } from '@/lib/security'

type Context = { params: Promise<{ uploadId: string }> }

/** One step of the check. The browser repeats it until pagesReady is pageCount */
export async function POST(request: Request, { params }: Context) {
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return forbidden()

  const id = z.uuid().safeParse((await params).uploadId)
  if (!id.success) return answer(fail('academics.staleData'))
  try {
    const joined = await finishUpload(id.data)
    return answer(joined.success ? await checkUpload(id.data) : joined)
  } catch (error) {
    logUnexpectedError(`Book storage, check of upload ${id.data}`, error)
    return Response.json(fail('books.saveFailed'), { status: 503 })
  }
}
