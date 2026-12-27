import { z } from 'zod'
import { changeInput, fail } from '@/lib/academics'
import { requireAuth } from '@/lib/auth'
import { saveLastPage } from '@/lib/books'
import { answer, answerTo, forbidden, readInput } from '@/lib/http/save-route'
import { hasOwnOrigin } from '@/lib/security'

type Context = { params: Promise<{ editionId: string }> }

const position = z.strictObject({ fileId: changeInput.id, page: z.int().min(1).max(999_999) })

/** The reader sends the page that the user reads now. It ignores the answer (design 8.3) */
export async function PUT(request: Request, { params }: Context) {
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const { user } = await requireAuth()

  const editionId = changeInput.id.safeParse((await params).editionId)
  if (!editionId.success) return forbidden() // Like an unknown ID
  const input = await readInput(request, position)
  if (!input) return answer(fail('academics.staleData'))
  return answerTo('Saving the last page of a book failed:', () => saveLastPage(user, editionId.data, input))
}
