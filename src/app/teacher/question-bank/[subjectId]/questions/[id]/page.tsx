import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Navigation } from '@/components/layout/Navigation'
import { QuestionContent } from '@/components/question-bank/QuestionContent'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getQuestionPage } from '@/lib/question-bank'

export const metadata: Metadata = { title: messages.questionBankNew.question }

type Props = { params: Promise<{ subjectId: string; id: string }> }

export default async function TeacherQuestionPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const { subjectId, id } = await params
  const data = await getQuestionPage({ id: user.id, role: 'TEACHER' }, subjectId, id)
  if (!data) redirect('/403')

  return (
    <>
      <Navigation user={user} />
      <QuestionContent area="teacher" data={data} />
    </>
  )
}
