import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { ExamContent } from '@/components/exams/ExamContent'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { getExamPage } from '@/lib/exams'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.exams.title }

type Props = { params: Promise<{ id: string }> }

export default async function TeacherExamPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const exam = await getExamPage({ id: user.id, role: 'TEACHER' }, (await params).id)
  // 14.2: the same answer for an exam of another teacher and for one that does not exist
  if (!exam) redirect('/403')

  return (
    <>
      <Navigation user={user} />
      <ExamContent area="teacher" exam={exam} />
    </>
  )
}
