import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AddQuestionsContent, readMode } from '@/components/exams/AddQuestionsContent'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { getAddPage } from '@/lib/exams'
import { messages } from '@/lib/i18n'
import { readQuestionSearch } from '@/lib/question-bank'

export const metadata: Metadata = { title: messages.examsNew.addQuestions }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function TeacherAddQuestionsPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const { id } = await params
  const query = await searchParams
  const search = await readQuestionSearch('teacherExam', id)
  const data = await getAddPage({ id: user.id, role: 'TEACHER' }, id, query, search)
  if (!data) redirect('/403')
  // 10.1: the page of the exam says why
  if (data.locked) redirect(`/teacher/exams/${id}`)

  return (
    <>
      <Navigation user={user} />
      <AddQuestionsContent area="teacher" mode={readMode(query.mode)} search={search} data={data} />
    </>
  )
}
