import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { EndedHere } from '@/components/exam-taking/EndedHere'
import { StartExam } from '@/components/exam-taking/StartExam'
import { MakeupRequest } from '@/components/exams/MakeupRequest'
import { Navigation } from '@/components/layout/Navigation'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { currentLogin, examPath, readExamId, requireAuth } from '@/lib/auth'
import { db } from '@/lib/db'
import { introForStudent } from '@/lib/db/queries/exam-intro'
import { ownRequest } from '@/lib/db/queries/makeups'
import { examSize, ownExam } from '@/lib/db/queries/own-exams'
import { requestDeadline } from '@/lib/exams/rules' // Not the index: it reaches the correct answers
import { fillText, formatDateTime, messages } from '@/lib/i18n'

// The same for every ID, also in the preview of WhatsApp (17.9)
export const metadata: Metadata = { title: messages.examTakingNew.pageTitle }

const t = messages.examTaking
const n = messages.examTakingNew

type Props = { params: Promise<{ id: string }> }

/** The one address of an exam (17.1). It never changes data, and never reads a question of the exam */
export default async function ExamPage({ params }: Props) {
  const examId = readExamId((await params).id)
  const { user } = await requireAuth(examId)
  if (!examId) redirect('/403')
  if (user.role !== 'STUDENT') redirect(`/${user.role === 'ADMIN' ? 'admin' : 'teacher'}/exams/${examId}`)

  const now = new Date()
  const exam = await ownExam(db, user.id, examId, now)
  // 14.3: the same answer for an exam of others, a draft and an ID that does not exist
  if (!exam) redirect('/403')

  const [size, request, intro, login] = await Promise.all([
    examSize(db, examId),
    ownRequest(db, user.id, examId),
    exam.canStart ? introForStudent(db, examId) : [],
    currentLogin(),
  ])
  const type = messages.exams.type[exam.type]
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
          <h1 className="text-2xl font-bold wrap-anywhere">{exam.name ?? type} - {exam.subject}</h1>
          {exam.name && <p>{type}</p>}
          <p className="flex flex-wrap gap-2">
            <StatusBadge tone={exam.state === 'RUNNING' || exam.state === 'OPEN' ? 'positive' : 'neutral'}>
              {t.state[exam.state]}
            </StatusBadge>
            {exam.makeupId && <StatusBadge tone="neutral">{t.makeup}</StatusBadge>}
            {exam.type === 'DEMO' && <StatusBadge tone="neutral">{t.demo}</StatusBadge>}
          </p>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-xl border border-line bg-surface p-4">
          {facts.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-muted">{name}</dt>
              <dd className="font-bold">{value}</dd>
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
        <MakeupRequest
          examId={examId}
          request={request}
          open={exam.enrolled && now < requestDeadline({ type: exam.type, endsAt: exam.examEndsAt })}
        />
      </main>
    </>
  )
}
