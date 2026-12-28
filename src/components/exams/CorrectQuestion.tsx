'use client'

import { useState } from 'react'
import { correctQuestionAction } from '@/app/actions/exam-questions'
import { QuestionForm } from '@/components/question-bank/QuestionForm'
import { QuestionText } from '@/components/question-bank/QuestionText'
import type { ExamPageQuestion } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'
import type { ContentInput } from '@/lib/question-bank'

const texts = messages.exams
const labels = messages.examsNew
const LETTERS = Object.values(labels.letter)

type Props = {
  examId: string
  question: ExamPageQuestion
  started: boolean
  /** The bank still has the version of this exam */
  sameInBank: boolean
  bankPath: string
  onSaved: () => void
  onCancel: () => void
}

/** 8.10 before the first start: also into the bank. 10.4 afterwards: in this exam, and in the bank when chosen */
export function CorrectQuestion({ examId, question, started, sameInBank, bankPath, onSaved, onCancel }: Props) {
  // What the form started from, also when the page shows something newer meanwhile
  const [seen] = useState(question)
  const [alsoInBank, setAlsoInBank] = useState(sameInBank)
  /** The version of the bank that the user has seen (design §5) */
  const [bankVersion, setBankVersion] = useState(question.version)
  const old: ContentInput = {
    text: seen.text,
    options: seen.options,
    correct: seen.optionKeys.indexOf(seen.correctKey) as ContentInput['correct'],
    difficulty: seen.difficulty,
  }

  return (
    <QuestionForm
      initial={old}
      send={async ({ content, addAnyway, confirmed }) => {
        const outcome = await correctQuestionAction({
          examId, examQuestionId: seen.id, seenVersion: seen.version,
          bankVersion: !started || alsoInBank ? bankVersion : null,
          content, addAnyway, confirmed,
        })
        // It is shown above the form, so another save is meant for this version
        if (outcome && 'reason' in outcome && outcome.reason === 'changedInBank') setBankVersion(outcome.question.version)
        return outcome
      }}
      onSaved={onSaved}
      onCancel={onCancel}
      questionHref={(id) => `${bankPath}/questions/${id}`}
      extra={
        started && (
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={alsoInBank}
              onChange={(event) => setAlsoInBank(event.target.checked)}
              className="size-5 accent-primary"
            />
            {texts.alsoInBank}
          </label>
        )
      }
      compare={(content) => <Comparison old={old} next={content} />}
    />
  )
}

/** The old and the new text side by side, with the correct answer as words */
function Comparison({ old, next }: { old: ContentInput; next: ContentInput }) {
  const all = [old.text, ...old.options, next.text, ...next.options]
  const cell = (content: ContentInput, index: number) => (
    <td className="border border-line p-2 align-top">
      <QuestionText text={content.options[index]} question={all} />
      {content.correct === index && <span className="block text-sm font-bold text-primary-strong">✓ {labels.correctAnswer}</span>}
    </td>
  )

  return (
    <div className="flex flex-col gap-2">
      <p>{labels.confirm.correct}</p>
      {old.text !== next.text && (
        <p>
          <QuestionText text={next.text} question={all} />
        </p>
      )}
      <table aria-label={`${labels.oldOption}${messages.ui.listSeparator}${labels.newOption}`} className="w-full table-fixed border-collapse text-start">
        <thead>
          <tr>
            <td className="w-10 border border-line" />
            <th scope="col" className="border border-line p-2 text-start">{labels.oldOption}</th>
            <th scope="col" className="border border-line p-2 text-start">{labels.newOption}</th>
          </tr>
        </thead>
        <tbody>
          {old.options.map((_, index) => (
            <tr key={index} aria-label={fillText(labels.option, { letter: LETTERS[index] })}>
              <th scope="row" className="border border-line p-2 align-top">{LETTERS[index]}</th>
              {cell(old, index)}
              {cell(next, index)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
