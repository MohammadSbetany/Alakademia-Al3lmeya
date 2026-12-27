import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ExamContent } from '@/components/exams/ExamContent'
import { Navigation } from '@/components/layout/Navigation'
import { readAttemptSearch } from '@/lib/accounts/search-cookie'
import { requireAuth, requireRole } from '@/lib/auth'
import { getAttemptList, getExamPage } from '@/lib/exams'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.exams.title }

type Props = {
  params: Promise<{ id: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

export default async function AdminExamPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const viewer = { id: user.id, role: 'ADMIN' as const }
  const exam = await getExamPage(viewer, (await params).id)
  if (!exam) notFound()

  const search = await readAttemptSearch('admin', exam.id)
  const attempts = await getAttemptList(viewer, exam.id, (await searchParams) ?? {}, search)

  return (
    <>
      <Navigation user={user} />
      <ExamContent area="admin" exam={exam} attempts={attempts} />
    </>
  )
}
