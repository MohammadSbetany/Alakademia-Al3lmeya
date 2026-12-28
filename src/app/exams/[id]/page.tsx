import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { EndedHere } from '@/components/exam-taking/EndedHere'
import { ExamBadges, examTitle } from '@/components/exam-taking/OwnExam'
import { ResultView } from '@/components/exam-taking/ResultView'
import { StartExam } from '@/components/exam-taking/StartExam'
import { MakeupRequest } from '@/components/exams/MakeupRequest'
import { Navigation } from '@/components/layout/Navigation'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { TextLink } from '@/components/ui/TextLink'
import { currentLogin, examPath, readExamId, requireAuth } from '@/lib/auth'
import { db } from '@/lib/db'
import { introForStudent } from '@/lib/db/queries/exam-intro'
import { studentResult } from '@/lib/db/queries/exam-results'
import { ownRequest } from '@/lib/db/queries/makeups'
import { examSize, ownExam } from '@/lib/db/queries/own-exams'
import { reportedInExam } from '@/lib/db/queries/report-question'
import { requestDeadline, resultsFrom } from '@/lib/exams/rules' // Not the index: it reaches the correct answers
import { fillText, formatDateTime, messages } from '@/lib/i18n'

// The same for every ID, also in the preview of WhatsApp (17.9)
export const metadata: Metadata = { title: messages.examTakingNew.pageTitle }

const t = messages.examTaking
const n = messages.examTakingNew

type Props = { params: Promise<{ id: string }> }

/** The one address of an exam (17.1). It never changes data, and reads the questions of the exam only for visible results */
export default async function ExamPage({ params }: Props) {
  const examId = readExamId((await params).id)
  const { user } = await requireAuth(examId)
  if (!examId) redirect('/403')
  if (user.role !== 'STUDENT') redirect(`/${user.role === 'ADMIN' ? 'admin' : 'teacher'}/exams/${examId}`)

  const now = new Date()
  const exam = await ownExam(db, user.id, examId, now)
  // 14.3: the same answer for an exam of others, a draft and an ID that does not exist
  if (!exam) redirect('/403')

  const [size, request, intro, login, result] = await Promise.all([
    examSize(db, examId),
    ownRequest(db, user.id, examId),
    exam.canStart ? introForStudent(db, examId) : [],
    currentLogin(),
    // It checks again that the results are visible to this student (11.1, 11.4)
    exam.state === 'VISIBLE' ? studentResult(db, examId, user.id, now) : null,
  ])
  const reported = result ? await reportedInExam(db, examId, user.id) : []
  /** 11.6 of question-bank-exams. The server checks it again */
  const mayRequest = exam.enrolled && now < requestDeadline({ type: exam.type, endsAt: exam.examEndsAt })
  const resultFrom = resultsFrom(exam)
  const facts = [
    [n.startsAt, formatDateTime(exam.startsAt)],
    [n.endsAt, formatDateTime(exam.endsAt)],
    [n.duration, fillText(n.minutes, { count: exam.durationMinutes })],
    [n.questionCount, size.questions],
    [n.totalPoints, size.points],
  ]

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
        <div className="flex flex-col gap-2">
          <div className="-ms-3 -mb-2">
            <TextLink href="/student/exams">{t.listTitle}</TextLink>
          </div>
          <h1 className="text-2xl font-bold wrap-anywhere">{examTitle(exam)}</h1>
          {exam.name && <p>{messages.exams.type[exam.type]}</p>}
          <ExamBadges exam={exam} />
        </div>
        <dl className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-4">
          {facts.map(([name, value]) => (
            <div key={name} className="flex flex-wrap gap-x-2">
              <dt className="text-muted">{name}:</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {exam.runningId ? (
          <ButtonLink href={`${examPath(examId)}/attempt`}>{t.resume}</ButtonLink>
        ) : (
          exam.lastId && (
            <EndedHere
              key={exam.lastId}
              attemptId={exam.lastId}
              by={exam.lastEndKind ?? 'TIME'}
              at={exam.lastEndsAt!.toISOString()}
              resultFrom={resultFrom > now ? resultFrom.toISOString() : null}
              onlyLost={exam.state !== 'ENDED'}
            />
          )
        )}
        <StartExam
          key={exam.makeupId}
          examId={examId}
          now={now.toISOString()}
          startsAt={exam.startsAt.toISOString()}
          endsAt={exam.endsAt.toISOString()}
          minutes={exam.durationMinutes}
          sessionEndsAt={(login?.endsAt ?? now).toISOString()}
          canStart={exam.canStart}
          waits={exam.startsAt > now && !exam.hereId}
          intro={intro}
          replaces={exam.lastId !== null}
        />
        {(request || mayRequest) && <MakeupRequest examId={examId} request={request} />}
        {result && <ResultView examId={examId} reported={reported} {...result} />}
      </main>
    </>
  )
}
