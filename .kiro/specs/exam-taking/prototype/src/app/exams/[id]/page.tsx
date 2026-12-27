import { redirect } from 'next/navigation'
import { Navigation } from '@/components/layout/Navigation'
import { EndedHere } from '@/components/exam-taking/EndedHere'
import { ResultView } from '@/components/exam-taking/ResultView'
import { StartExam } from '@/components/exam-taking/StartExam'
import { currentLogin, examPath, readExamId, requireAuth } from '@/lib/auth'
import { db } from '@/lib/db'
import { studentResult } from '@/lib/db/queries/exam-results'
import { examSize, ownExam } from '@/lib/db/queries/own-exams'
import { formatDateTime, formatTime, messages } from '@/lib/i18n'
import { fillText } from '@/lib/i18n/warnings'

const t = messages.examTaking, n = messages.examTakingNew
type Props = { params: Promise<{ id: string }> }

/** The one address of an exam (17.1). It never changes data */
export default async function ExamPage({ params }: Props) {
  const examId = readExamId((await params).id)
  const { user } = await requireAuth(examId) // Before anything about the exam is read (17.9)
  if (!examId) redirect('/403')
  if (user.role !== 'STUDENT') redirect(`/${user.role === 'ADMIN' ? 'admin' : 'teacher'}/exams/${examId}`) // Checks the rights there (17.8)
  const now = new Date()
  const exam = await ownExam(db, user.id, examId, now)
  if (!exam) redirect('/403')

  const waits = exam.startsAt > now && !exam.hereId
  const size = await examSize(db, examId)
  const result = exam.state === 'VISIBLE' ? await studentResult(db, examId, user.id, now) : null
  const intro = exam.canStart ? await db.examIntroQuestion.findMany({
    where: { examId, retiredAt: null }, orderBy: { position: 'asc' }, select: { id: true, type: true, text: true, boxes: true, required: true },
  }) : []
  const notes: string[] = [t.rules]
  if (exam.canStart) {
    const minutes = Math.floor((exam.endsAt.getTime() - now.getTime()) / 60_000)
    if (minutes < exam.durationMinutes) notes.push(fillText(t.lessTime, { time: formatTime(exam.endsAt), minutes }))
    const end = Math.min(exam.endsAt.getTime(), now.getTime() + exam.durationMinutes * 60_000)
    if ((await currentLogin())!.endsAt.getTime() < end) notes.push(t.sessionTooShort)
  }
  const facts = [
    [n.startsAt, formatDateTime(exam.startsAt)], [n.endsAt, formatDateTime(exam.endsAt)], [n.duration, fillText(n.minutes, { count: exam.durationMinutes })],
    [n.questionCount, size.questions], [n.totalPoints, size.points],
  ]
  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
        <h1 className="text-2xl font-bold">{exam.name ?? messages.exams.type[exam.type]} - {exam.subject}</h1>
        <p>{messages.exams.type[exam.type]}{exam.makeupId && ` · ${t.makeup}`}{exam.type === 'DEMO' && ` · ${t.demo}`} · <strong>{t.state[exam.state]}</strong></p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 rounded-xl border border-line bg-surface p-4">
          {facts.map(([name, value]) => <div key={name} className="contents"><dt className="text-muted">{name}</dt><dd>{value}</dd></div>)}
        </dl>
        {exam.runningId && <a href={`${examPath(examId)}/attempt`} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 font-bold text-on-primary">{t.resume}</a>}
        {(exam.canStart || waits) && <StartExam key={exam.makeupId} examId={examId} opensIn={waits ? exam.startsAt.getTime() - now.getTime() : 0} intro={intro} replaces={exam.lastId !== null} notes={notes} />}
        {exam.state === 'ENDED' && <EndedHere attemptId={exam.lastId!} by={exam.lastEndKind ?? 'TIME'} at={exam.lastEndsAt!.toISOString()} />}
        {result && <ResultView {...result} />}
      </main>
    </>
  )
}
