import { Button } from '@/components/ui/Button'
import { Link } from '@/components/ui/Link'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { TextLink } from '@/components/ui/TextLink'
import type { getIntroAnswerPage } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'
import { IntroAnswer } from './IntroAnswer'

type Props = { examId: string; data: NonNullable<Awaited<ReturnType<typeof getIntroAnswerPage>>> }

const labels = messages.examTakingNew
const filters = messages.lectures.new

/** 18.8: for each question, who answered what. Only for admin */
export function IntroAnswers({ examId, data: { questions, question, classId, answers, classes } }: Props) {
  const page = `/admin/exams/${examId}/intro-answers`

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
      <div>
        <div className="-ms-3">
          <TextLink href={`/admin/exams/${examId}`}>{labels.toExam}</TextLink>
        </div>
        <h1 className="text-2xl font-bold">{labels.introAnswers}</h1>
      </div>
      {!question && <p className="rounded-xl border border-line bg-surface p-4">{labels.noIntroQuestions}</p>}
      {question && answers && (
        <>
          <form
            key={`${question.id} ${classId}`}
            className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-2"
          >
            <Select
              label={labels.questionChoice}
              name="question"
              options={questions.map(({ id, text, retiredAt }) => ({
                value: id,
                label: retiredAt ? fillText(labels.removedQuestion, { text }) : text,
              }))}
              defaultValue={question.id}
            />
            <Select
              label={filters.classLabel}
              name="class"
              options={[{ value: '', label: filters.allClasses }, ...classes.map(({ id, name }) => ({ value: id, label: name }))]}
              defaultValue={classId ?? ''}
            />
            <div className="sm:col-span-2">
              <Button type="submit">{filters.filter}</Button>
            </div>
          </form>
          {/* The whole text: a phone cuts it in the list */}
          <h2 className="text-lg font-bold whitespace-pre-wrap wrap-anywhere">{question.text}</h2>
          {answers.items.length === 0 && <p className="rounded-xl border border-line bg-surface p-4">{labels.noIntroAnswers}</p>}
          <ul className="flex flex-col gap-3">
            {answers.items.map((row) => (
              <li key={row.attemptId} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-4">
                <h3 className="font-bold wrap-anywhere">
                  <Link href={`/admin/exams/${examId}/students/${row.studentId}`} className="inline-flex min-h-11 items-center text-primary underline">
                    {row.fullName}
                  </Link>
                  <span className="block font-normal text-muted">
                    {[row.className, row.makeup && messages.examTaking.makeup].filter(Boolean).join(messages.ui.listSeparator)}
                  </span>
                </h3>
                <IntroAnswer text={row.text} boxes={row.boxes} choices={question.boxes} />
              </li>
            ))}
          </ul>
          <Pagination
            page={answers.page}
            pages={answers.pages}
            href={(number) => {
              const query = new URLSearchParams({ question: question.id })
              if (classId) query.set('class', classId)
              if (number > 1) query.set('page', String(number))
              return `${page}?${query}`
            }}
          />
        </>
      )}
    </main>
  )
}
