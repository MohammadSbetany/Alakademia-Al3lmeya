import { requireAuth, requireRole } from '@/lib/auth'
import { attachment } from '@/lib/books/delivery'
import { fillText, messages } from '@/lib/i18n'
import { answersFileName, answersPdf, getAnswers } from '@/lib/ready-results'
import { logUnexpectedError } from '@/lib/security/log-error'

const NOT_STORED = { 'Cache-Control': 'private, no-store' }
/** A refusal is one Arabic sentence, also for a browser that opens the address directly */
const refuse = (text: string, status: number) => new Response(text, { status, headers: { ...NOT_STORED, 'Content-Type': 'text/plain; charset=utf-8' } })
const texts = messages.readyResults

export async function GET(_request: Request, { params }: { params: Promise<{ examId: string }> }): Promise<Response> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { examId } = await params
  try {
    const answers = await getAnswers(examId)
    if (answers === 'NOT_FOUND') return refuse(messages.ui.notFound, 404)
    if (answers === 'NOT_READY') return refuse(texts.notReady, 409)
    const file = await answersPdf(answers.data)
    if ('unknownSignIn' in file) return refuse(fillText(texts.unknownSign, { number: file.unknownSignIn }), 422)
    return new Response(file.bytes, { headers: { ...NOT_STORED, 'Content-Type': 'application/pdf', 'Content-Disposition': attachment(answersFileName(answers), 'answers.pdf') } })
  } catch (error) {
    logUnexpectedError(`The answers PDF of exam ${/^[0-9a-f-]{36}$/i.test(examId) ? examId : '?'} failed`, error)
    return refuse(texts.answersFailed, 500)
  }
}
