import { changeInput } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { attachment, PRIVATE_HEADERS } from '@/lib/books'
import { fillText, messages } from '@/lib/i18n'
import { answersFileName, answersPdf, AnswersTooLong, getAnswers } from '@/lib/ready-results'
import { logUnexpectedError } from '@/lib/security'

type Context = { params: Promise<{ examId: string }> }
const texts = messages.readyResults

/** One Arabic sentence, also for a browser that opens the address directly */
const refuse = (text: string, status: number) =>
  new Response(text, { status, headers: { ...PRIVATE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' } })

async function answersFile(examId: string, signal: AbortSignal): Promise<Response> {
  try {
    const answers = await getAnswers(examId)
    if (answers === 'NOT_FOUND') return refuse(messages.ui.notFound, 404)
    if (answers === 'NOT_READY') return refuse(texts.notReady, 409)
    const file = await answersPdf(answers.data, signal)
    if (file === 'BUSY') return refuse(texts.answersFailed, 503)
    if ('unknownSignIn' in file) return refuse(fillText(texts.unknownSign, { number: file.unknownSignIn }), 422)
    return new Response(file.bytes, {
      headers: {
        ...PRIVATE_HEADERS, 'Content-Type': 'application/pdf',
        'Content-Disposition': attachment(answersFileName(answers), 'answers.pdf'),
      },
    })
  } catch (error) {
    logUnexpectedError(`The answers PDF of exam ${examId} failed:`, error)
    return error instanceof AnswersTooLong ? refuse(texts.answersTooLong, 422) : refuse(texts.answersFailed, 500)
  }
}

/** The answers PDF of one released exam (Requirement 4). It is made for each request and never stored */
export async function GET(request: Request, { params }: Context): Promise<Response> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const id = changeInput.id.safeParse((await params).examId)
  if (!id.success) return refuse(messages.ui.notFound, 404)
  const response = await answersFile(id.data, request.signal)
  // Other files come first, so this can have taken minutes. Nobody gets it who was logged out or deactivated meanwhile
  requireRole((await requireAuth()).user, ['ADMIN'])
  return response
}
