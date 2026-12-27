import { QuestionText } from '@/components/question-bank/QuestionText'
import { TextLink } from '@/components/ui/TextLink'
import type { StudentQuestion } from '@/lib/db/queries/exam-view'
import type { IntroContent } from '@/lib/exams/intro-rules'
import { fillText, messages } from '@/lib/i18n'

// What a student sees of an exam. This file takes only StudentQuestion, so it cannot show an answer

const labels = messages.examsNew
const LETTERS = Object.values(labels.letter)
const CHOICE = 'flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-field-border px-3 py-2 has-checked:border-primary has-checked:bg-tint'

type Props = {
  /** The page of the exam */
  back: string
  title: string
  durationMinutes: number | null
  shuffleQuestions: boolean
  shuffleOptions: boolean
  intro: (IntroContent & { id: string })[]
  questions: StudentQuestion[]
}

/** 9.10 and 16.8 */
export function ExamPreview({ back, title, durationMinutes, shuffleQuestions, shuffleOptions, intro, questions }: Props) {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
      <div>
        <div className="-ms-3">
          <TextLink href={back}>{labels.toExam}</TextLink>
        </div>
        <h1 className="text-2xl font-bold">{messages.exams.action.preview}</h1>
        <p className="wrap-anywhere text-muted">{title}</p>
        <p>{`${labels.duration}: ${durationMinutes ?? '—'}`}</p>
        <p>{fillText(messages.questionBankNew.count, { count: questions.length })}</p>
      </div>
      <div className="rounded-xl border border-field-border bg-tint p-4">
        <p className="font-bold">{labels.previewNote}</p>
        {shuffleQuestions && <p>{labels.shuffledQuestions}</p>}
        {shuffleOptions && <p>{labels.shuffledOptions}</p>}
      </div>

      {intro.length > 0 && (
        <section aria-labelledby="intro" className="flex flex-col gap-3">
          <h2 id="intro" className="text-xl font-bold">
            {messages.examIntro.title}
          </h2>
          {intro.map((question) => (
            <fieldset key={question.id} className="min-w-0 rounded-xl border border-line bg-surface p-4">
              <legend className="sr-only">{question.text}</legend>
              <p aria-hidden="true" className="mb-2 font-bold">
                <QuestionText text={question.text} question={[question.text]} />
                {question.required && <span className="text-sm font-normal text-muted">({messages.examIntro.required})</span>}
              </p>
              {question.type === 'OPEN' ? (
                <textarea
                  aria-label={labels.openAnswer}
                  rows={3}
                  className="w-full rounded-lg border border-field-border bg-surface px-3 py-2"
                />
              ) : (
                <div className="flex flex-col gap-2">
                  {question.boxes.map((box, place) => (
                    <label key={place} className={CHOICE}>
                      <input type="checkbox" className="mt-1 size-5 shrink-0 accent-primary" />
                      <span className="min-w-0 wrap-anywhere">{box}</span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
          ))}
        </section>
      )}

      {questions.length === 0 && <p className="rounded-xl border border-line bg-surface p-5">{labels.noExamQuestions}</p>}
      <ol className="flex flex-col gap-4">
        {questions.map((question, index) => {
          const all = [question.text, ...question.options.map((option) => option.text)]
          return (
            <li key={question.id}>
              <fieldset className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-4">
                <legend className="sr-only">{fillText(labels.questionNumber, { number: index + 1 })}</legend>
                <p className="flex flex-wrap justify-between gap-2 text-muted">
                  <span>{fillText(labels.questionNumber, { number: index + 1 })}</span>
                  <span>
                    {labels.points}: <bdi>{question.points}</bdi>
                  </span>
                </p>
                <p className="text-lg font-bold">
                  <QuestionText text={question.text} question={all} />
                </p>
                {question.options.map((option, place) => (
                  <label key={option.key} className={CHOICE}>
                    <input type="radio" name={question.id} className="mt-1 size-5 shrink-0 accent-primary" />
                    <span className="shrink-0 font-bold">{LETTERS[place]})</span>
                    <span className="min-w-0 flex-1">
                      <QuestionText text={option.text} question={all} />
                    </span>
                  </label>
                ))}
              </fieldset>
            </li>
          )
        })}
      </ol>
    </main>
  )
}
