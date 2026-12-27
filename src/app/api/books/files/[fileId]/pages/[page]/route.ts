import { z } from 'zod'
import { changeInput } from '@/lib/academics'
import { requireAuth } from '@/lib/auth'
import { fileAccess, pageKey, PRIVATE_HEADERS, problem, type Reader } from '@/lib/books'
import { logUnexpectedError } from '@/lib/security'
import { bookStorage } from '@/lib/storage'

type Context = { params: Promise<{ fileId: string; page: string }> }

const address = z.object({ fileId: changeInput.id, page: z.string().regex(/^[1-9]\d{0,5}$/).transform(Number) })
const headers = { ...PRIVATE_HEADERS, 'Content-Type': 'application/pdf' }

/** The page, or the answer for a user who may not see it. A page that does not exist looks like a forbidden one */
async function findPage(user: Reader, { params }: Context): Promise<{ fileId: string; page: number } | Response> {
  const input = address.safeParse(await params)
  if (!input.success) return problem('forbidden')
  const access = await fileAccess(user, input.data.fileId)
  if (!access.ok) return problem(access.reason)
  return input.data.page <= access.file.pageCount ? input.data : problem('forbidden')
}

/** One page of a book, as a PDF of its own */
export async function GET(request: Request, context: Context) {
  const { user } = await requireAuth()
  const found = await findPage(user, context)
  if (found instanceof Response) return found
  const { fileId, page } = found
  try {
    const { body, size } = await bookStorage().open(pageKey(fileId, page))
    // Next.js never reads the body of a request that was left before its answer, so the file would stay open
    if (request.signal.aborted) {
      await body.cancel()
      return new Response(null, { headers })
    }
    return new Response(body, { headers: { ...headers, 'Content-Length': String(size) } })
  } catch (error) {
    logUnexpectedError(`Book storage, file ${fileId}, page ${page}`, error)
    return problem('storage')
  }
}

/** The reader asks whether the user may still see the page (10.9). Without this function, Next.js would run GET */
export async function HEAD(_request: Request, context: Context) {
  const { user } = await requireAuth()
  const found = await findPage(user, context)
  return found instanceof Response ? found : new Response(null, { headers })
}
