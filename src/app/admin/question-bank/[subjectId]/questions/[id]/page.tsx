import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Navigation } from '@/components/layout/Navigation'
import { QuestionContent } from '@/components/question-bank/QuestionContent'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getQuestionPage } from '@/lib/question-bank'

export const metadata: Metadata = { title: messages.questionBankNew.question }

type Props = { params: Promise<{ subjectId: string; id: string }> }

export default async function QuestionPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { subjectId, id } = await params
  const data = await getQuestionPage({ id: user.id, role: 'ADMIN' }, subjectId, id)
  if (!data) notFound()

  return (
    <>
      <Navigation user={user} />
      <QuestionContent area="admin" data={data} />
    </>
  )
}
