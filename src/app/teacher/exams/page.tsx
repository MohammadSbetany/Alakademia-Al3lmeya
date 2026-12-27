import type { Metadata } from 'next'
import { ExamList } from '@/components/exams/ExamList'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { getExamList } from '@/lib/exams'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.exams.title }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function TeacherExamsPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const data = await getExamList({ id: user.id, role: 'TEACHER' }, await searchParams)

  return (
    <>
      <Navigation user={user} />
      <ExamList area="teacher" data={data} />
    </>
  )
}
