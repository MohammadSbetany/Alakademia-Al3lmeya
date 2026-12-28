import type { ReactNode } from 'react'
import { ReportQuestion } from '@/components/practice/ReportQuestion'
import { QuestionText } from '@/components/question-bank/QuestionText'
import type { StudentResult } from '@/lib/db/queries/exam-results'
import { fillText, messages } from '@/lib/i18n'

const t = messages.examTaking
const LETTERS = Object.values(t.letters)

type ResultProps = StudentResult & {
  examId: string
  /** The IDs of the questions that this student has reported here */
  reported: string[]
}

/** 11.1 to 11.3, with the report of practice-exams 5.8. `points` is null without an attempt, and then nothing can be reported */
export function ResultView({ examId, points, total, questions, reported }: ResultProps) {
  return (
    <section aria-labelledby="result" className="flex flex-col gap-4">
      <h2 id="result" className="text-xl font-bold">{points === null ? t.state.MISSED : fillText(t.points, { points, total })}</h2>
      <ol className="flex flex-col gap-4">
        {questions.map((question, index) => (
          <li key={question.id}>
            <ResultItem question={question} number={index + 1} count={questions.length} taken={points !== null}>
              {points !== null && (
                <ReportQuestion
                  from={{ examId, questionId: question.id }} reported={reported.includes(question.id)}
                  name={fillText(t.question, { number: index + 1, count: questions.length })}
                />
              )}
            </ResultItem>
          </li>
        ))}
      </ol>
    </section>
  )
}

type Item = {
  text: string
  options: { key: number; text: string }[]
  correctKey: number
  /** Null: no answer */
  chosenKey: number | null
  points?: string
}
type Props = {
  question: Item
  number: number
  count: number
  /** False: there was no attempt, so the question was neither answered nor left empty (11.3) */
  taken?: boolean
  /** The words beside the chosen option, when the reader is not the student */
  yours?: string
  /** 2 on a page without a title above the questions */
  level?: 2 | 3
  /** Above the text of the question */
  note?: string
  /** Below it, for example a button */
  children?: ReactNode
}

/** One question of a result, also of a practice exam: without `points` none are shown */
export function ResultItem({ question, number, count, taken = true, yours = t.yours, level = 3, note, children }: Props) {
  const Heading = `h${level}` as const
  const { text, options, correctKey, chosenKey, points } = question
  const texts = [text, ...options.map((option) => option.text)]
  const answer = chosenKey === null ? t.unanswered : chosenKey === correctKey ? t.right : t.wrong

  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <Heading className="flex flex-wrap justify-between gap-x-3">
        <span className="font-bold">{fillText(t.question, { number, count })}</span>
        {points !== undefined && (
          <span className="text-muted">{fillText(messages.examTakingNew.questionPoints, { points: Number(points) })}</span>
        )}
      </Heading>
      {taken && (
        <p className={`font-bold ${chosenKey === null ? '' : chosenKey === correctKey ? 'text-primary-strong' : 'text-danger'}`}>
          {chosenKey !== null && <span aria-hidden="true">{chosenKey === correctKey ? '✓ ' : '✗ '}</span>}
          {answer}
        </p>
      )}
      {note && <p className="rounded-lg border border-line bg-tint p-3">{note}</p>}
      <p className="text-lg"><QuestionText text={text} question={texts} /></p>
      <ol className="flex flex-col gap-2">
        {options.map((option, index) => {
          const [correct, chosen] = [option.key === correctKey, option.key === chosenKey]
          return (
            <li
              key={option.key}
              className={`flex gap-3 rounded-lg border p-3 ${correct ? 'border-primary bg-tint' : chosen ? 'border-danger' : 'border-line'}`}
            >
              <span className="shrink-0 font-bold">{LETTERS[index]})</span>
              <div className="min-w-0 flex-1">
                <QuestionText text={option.text} question={texts} />
                {/* 15.7: with words, not only with a color */}
                {(correct || chosen) && (
                  <span className="flex flex-wrap gap-x-4 text-sm font-bold">
                    {chosen && <span className={correct ? 'text-primary-strong' : 'text-danger'}>{yours}</span>}
                    {correct && (
                      <span className="text-primary-strong"><span aria-hidden="true">✓ </span>{t.correctOne}</span>
                    )}
                  </span>
                )}
              </div>
            </li>
          )
        })}
      </ol>
      {children}
    </article>
  )
}
