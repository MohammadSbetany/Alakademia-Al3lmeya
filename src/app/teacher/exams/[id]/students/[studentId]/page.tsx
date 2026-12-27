import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AttemptView } from '@/components/exams/AttemptView'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { getStudentExamAttempts } from '@/lib/exams'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.examTakingNew.studentAttempts }

type Props = { params: Promise<{ id: string; studentId: string }> }

export default async function TeacherAttemptPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const { id, studentId } = await params
  const data = await getStudentExamAttempts({ id: user.id, role: 'TEACHER' }, id, studentId)
  // 14.4: the same answer for another teacher's exam, a student without an attempt and a wrong ID
  if (!data) redirect('/403')

  return (
    <>
      <Navigation user={user} />
      <AttemptView area="teacher" examId={id} data={data} />
    </>
  )
}
