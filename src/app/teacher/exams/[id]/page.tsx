import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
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

export default async function TeacherExamPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const viewer = { id: user.id, role: 'TEACHER' as const }
  const exam = await getExamPage(viewer, (await params).id)
  // 14.2: the same answer for an exam of another teacher and for one that does not exist
  if (!exam) redirect('/403')

  const search = await readAttemptSearch('teacher', exam.id)
  const attempts = await getAttemptList(viewer, exam.id, (await searchParams) ?? {}, search)

  return (
    <>
      <Navigation user={user} />
      <ExamContent area="teacher" exam={exam} attempts={attempts} />
    </>
  )
}
