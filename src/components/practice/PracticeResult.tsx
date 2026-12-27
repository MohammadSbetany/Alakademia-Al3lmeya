import type { ReactNode } from 'react'
import { QuestionText } from '@/components/question-bank/QuestionText'
import { ReportQuestion } from './ReportQuestion'
import type { ResultQuestion } from '@/lib/db/queries/practice-results'
import { fillText, messages } from '@/lib/i18n'

const t = messages.examTaking
const LETTERS = Object.values(t.letters)

/** 4.1, 4.2: every question with all options. Right, wrong and chosen are words, not only colors */
export function PracticeResult({ practiceExamId, questions }: { practiceExamId: string; questions: ResultQuestion[] }) {
  return (
    <ol className="flex flex-col gap-3">
      {questions.map((question) => (
        <li key={question.place}>
          <Question question={question} count={questions.length}>
            <ReportQuestion
              practiceExamId={practiceExamId} place={question.place} reported={question.reported}
              name={fillText(t.question, { number: question.place, count: questions.length })}
            />
          </Question>
        </li>
      ))}
    </ol>
  )
}

function Question({ question, count, children }: { question: ResultQuestion; count: number; children: ReactNode }) {
  const { place, text, options, chosen, correct, edited } = question
  const all = [text, ...options.map((option) => option.text)]
  const verdict = chosen === null ? t.unanswered : chosen === correct ? t.right : t.wrong

  return (
    <article className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">{fillText(t.question, { number: place, count })}</h2>
        <p className={`rounded-full border px-3 text-sm font-bold ${chosen === correct ? 'border-primary bg-tint text-primary-strong' : 'border-danger text-danger'}`}>
          <span aria-hidden="true">{chosen === correct ? '✓ ' : '✗ '}</span>
          {verdict}
        </p>
      </div>
      {edited && <p className="rounded-lg border border-line bg-tint p-3">{messages.practice.edited}</p>}
      <p className="text-lg"><QuestionText text={text} question={all} /></p>
      <ul className="flex flex-col gap-2">
        {options.map((option, i) => {
          const isCorrect = option.key === correct
          const isChosen = option.key === chosen
          const border = isCorrect ? 'border-primary bg-tint' : isChosen ? 'border-danger' : 'border-line'
          return (
            <li key={option.key} className={`flex gap-2 rounded-lg border px-3 py-2 ${border}`}>
              <span className="shrink-0 font-bold">{LETTERS[i]})</span>
              <div className="min-w-0 flex-1">
                <QuestionText text={option.text} question={all} />
                {isChosen && <span className="block text-sm font-bold">{t.yours}</span>}
                {isCorrect && <span className="block text-sm font-bold text-primary-strong">{t.correctOne}</span>}
              </div>
            </li>
          )
        })}
      </ul>
      {children}
    </article>
  )
}
