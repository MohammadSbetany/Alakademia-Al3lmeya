import { ResultItem } from '@/components/exam-taking/ResultView'
import { TextLink } from '@/components/ui/TextLink'
import type { StaffQuestion } from '@/lib/db/queries/exam-results'
import type { getStudentExamAttempts } from '@/lib/exams'
import { fillText, formatDateTime, messages } from '@/lib/i18n'
import { AttemptData, Badges } from './AttemptData'
import { examName } from './ExamCard'
import { IntroAnswer } from './IntroAnswer'

type Found = NonNullable<Awaited<ReturnType<typeof getStudentExamAttempts>>>
type Props = { area: 'admin' | 'teacher'; examId: string; data: Found }

const labels = messages.examTakingNew

/** 12.3 to 12.5. Nothing on this page changes anything (12.8) */
export function AttemptView({ area, examId, data: { student, attempts } }: Props) {
  const exam = attempts[0]

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
      <div>
        <div className="-ms-3">
          <TextLink href={`/${area}/exams/${examId}#attempts`}>{labels.toExam}</TextLink>
        </div>
        <h1 className="text-2xl font-bold wrap-anywhere">{student.fullName}</h1>
        <p className="wrap-anywhere text-muted">
          {[examName({ type: exam.examType, name: exam.examName }), exam.subject, student.className].join(messages.ui.listSeparator)}
        </p>
      </div>
      {attempts.map((attempt) => (
        <Attempt key={attempt.id} attempt={attempt} isAdmin={area === 'admin'} />
      ))}
    </main>
  )
}

function Attempt({ attempt, isAdmin }: { attempt: Found['attempts'][number]; isAdmin: boolean }) {
  const { id, result, intro, makeup, counts, withdrawn, released, startedAt } = attempt
  const kept = result?.questions.filter((question) => !question.removed) ?? []
  const removed = result?.questions.filter((question) => question.removed) ?? []

  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t border-line pt-4">
      <h2 id={id} className="text-xl font-bold">
        {fillText(labels.attemptAt, { date: formatDateTime(startedAt) })}
      </h2>
      <Badges>
        {[
          messages.examAttempts.state[attempt.state],
          isAdmin && counts && messages.examAttempts.counts,
          makeup && messages.examTaking.makeup,
          withdrawn ? labels.withdrawnExam : !counts && labels.replaced,
        ]}
      </Badges>
      <AttemptData {...attempt} />
      {intro.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
          <h3 className="font-bold">{labels.introAnswers}</h3>
          <dl className="flex flex-col gap-2">
            {intro.map((answer) => (
              <div key={answer.questionId}>
                <dt className="whitespace-pre-wrap text-muted wrap-anywhere">{answer.question}</dt>
                <dd>
                  <IntroAnswer {...answer} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {result && (
        <>
          {!released && <p className="rounded-xl border border-line bg-tint p-4 font-bold">{messages.examAttempts.notVisible}</p>}
          <p className="text-lg font-bold">{fillText(labels.studentPoints, { points: result.points, total: result.total })}</p>
          <Questions questions={kept} />
          {removed.length > 0 && (
            <>
              <h3 className="font-bold">{labels.removedQuestions}</h3>
              <Questions questions={removed} />
            </>
          )}
        </>
      )}
    </section>
  )
}

function Questions({ questions }: { questions: StaffQuestion[] }) {
  return (
    <ol className="flex flex-col gap-4">
      {questions.map((question, index) => (
        <li key={question.id}>
          <ResultItem
            question={question.removed ? { ...question, points: undefined } : question}
            number={index + 1}
            count={questions.length}
            yours={labels.studentAnswer}
          />
        </li>
      ))}
    </ol>
  )
}
