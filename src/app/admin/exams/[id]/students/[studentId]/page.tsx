import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AttemptView } from '@/components/exams/AttemptView'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { getStudentExamAttempts } from '@/lib/exams'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.examTakingNew.studentAttempts }

type Props = { params: Promise<{ id: string; studentId: string }> }

export default async function AdminAttemptPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { id, studentId } = await params
  const data = await getStudentExamAttempts({ id: user.id, role: 'ADMIN' }, id, studentId)
  if (!data) notFound()

  return (
    <>
      <Navigation user={user} />
      <AttemptView area="admin" examId={id} data={data} />
    </>
  )
}
