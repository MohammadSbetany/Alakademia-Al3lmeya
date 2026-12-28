import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { ExamScreen } from '@/components/exam-taking/ExamScreen'
import { examTitle } from '@/components/exam-taking/OwnExam'
import { examPath, readExamId, requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { ownExam } from '@/lib/db/queries/own-exams'
import { resultsFrom } from '@/lib/exams/rules' // Not the index: it reaches the correct answers
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.examTakingNew.pageTitle }

type Props = { params: Promise<{ id: string }> }

/** Without questions in it, so no cache, no preloading and no back button can show one */
export default async function AttemptPage({ params }: Props) {
  const examId = readExamId((await params).id)
  const { user } = await requireAuth(examId)
  requireRole(user, ['STUDENT'])
  const exam = examId ? await ownExam(db, user.id, examId, new Date()) : null
  if (!exam) redirect('/403')
  if (!exam.runningId) redirect(examPath(exam.id))

  return (
    <ExamScreen
      key={exam.runningId} attemptId={exam.runningId} examId={exam.id}
      title={examTitle(exam)} resultFrom={resultsFrom(exam).toISOString()}
    />
  )
}
