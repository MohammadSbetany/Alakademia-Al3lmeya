import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { examName } from '@/components/exams/ExamCard'
import { ExamPreview } from '@/components/exams/ExamPreview'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { getPreview } from '@/lib/exams'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.exams.action.preview }

type Props = { params: Promise<{ id: string }> }

export default async function TeacherPreviewPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const data = await getPreview({ id: user.id, role: 'TEACHER' }, (await params).id)
  if (!data) redirect('/403')
  const { exam, ...shown } = data

  return (
    <>
      <Navigation user={user} />
      <ExamPreview
        back={`/teacher/exams/${exam.id}`}
        title={[examName(exam), exam.subject].join(messages.ui.listSeparator)}
        durationMinutes={exam.durationMinutes}
        {...shown}
      />
    </>
  )
}
