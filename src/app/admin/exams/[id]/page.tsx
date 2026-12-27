import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ExamContent } from '@/components/exams/ExamContent'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { getExamPage } from '@/lib/exams'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.exams.title }

type Props = { params: Promise<{ id: string }> }

export default async function AdminExamPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const exam = await getExamPage({ id: user.id, role: 'ADMIN' }, (await params).id)
  if (!exam) notFound()

  return (
    <>
      <Navigation user={user} />
      <ExamContent area="admin" exam={exam} />
    </>
  )
}
