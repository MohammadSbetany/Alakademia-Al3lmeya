import { z } from 'zod'
import { authorizeChange, fail } from '@/lib/academics'
import { checkUpload, finishUpload } from '@/lib/books'
import { hasOwnOrigin, logUnexpectedError } from '@/lib/security'

type Context = { params: Promise<{ uploadId: string }> }

/** One step of the check. The browser repeats it until pagesReady is pageCount */
export async function POST(request: Request, { params }: Context) {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx || !hasOwnOrigin(request.headers)) {
    return Response.json(fail('auth.actionForbidden'), { status: 403 })
  }
  const id = z.uuid().safeParse((await params).uploadId)
  if (!id.success) return Response.json(fail('academics.staleData'), { status: 409 })
  try {
    const joined = await finishUpload(id.data)
    const result = joined.success ? await checkUpload(id.data) : joined
    return Response.json(result, { status: result.success ? 200 : 409 })
  } catch (error) {
    logUnexpectedError(`Book storage, check of upload ${id.data}`, error)
    return Response.json(fail('books.saveFailed'), { status: 503 })
  }
}
