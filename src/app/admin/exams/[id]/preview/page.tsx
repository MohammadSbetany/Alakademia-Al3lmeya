import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { examName } from '@/components/exams/ExamCard'
import { ExamPreview } from '@/components/exams/ExamPreview'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { getPreview } from '@/lib/exams'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.exams.action.preview }

type Props = { params: Promise<{ id: string }> }

export default async function AdminPreviewPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const data = await getPreview({ id: user.id, role: 'ADMIN' }, (await params).id)
  if (!data) notFound()
  const { exam, ...shown } = data

  return (
    <>
      <Navigation user={user} />
      <ExamPreview
        back={`/admin/exams/${exam.id}`}
        title={[examName(exam), exam.subject].join(messages.ui.listSeparator)}
        durationMinutes={exam.durationMinutes}
        {...shown}
      />
    </>
  )
}
