import { useId, type ReactNode } from 'react'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import { unbrokenYears, messages } from '@/lib/i18n'
import type { ExamUse } from '@/lib/question-bank'
import { QuestionText } from './QuestionText'

export const LETTERS = Object.values(messages.examsNew.letter)
const texts = messages.questionBank

export type ShownQuestion = {
  text: string
  options: string[]
  optionKeys: number[]
  correctKey: number
  difficulty?: keyof typeof texts.difficulty
  hidden: boolean
}

type Props = {
  question: ShownQuestion
  /** 2.7: the exams that the viewer may open */
  uses?: ExamUse[]
  usedElsewhere?: boolean
  /** Makes each exam of `uses` a link */
  examHref?: (examId: string) => string
  /** More badges beside the difficulty */
  badges?: ReactNode
  children?: ReactNode
}

/** The type and name of an exam, with its classes and semester (7.4) */
export function examLabel({ type, name, classes, semester, year }: ExamUse): string {
  const exam = name ? `${messages.exams.type[type]}: ${name}` : messages.exams.type[type]
  return [exam, ...classes, `${messages.academics.semester[semester]} ${unbrokenYears(year)}`].join(messages.ui.listSeparator)
}

/** A question with its correct answer, so only for admin and the teachers of the subject */
export function QuestionCard({ question, uses = [], usedElsewhere = false, examHref, badges, children }: Props) {
  const textId = useId()
  const { text, options, optionKeys, correctKey, difficulty, hidden } = question
  const all = [text, ...options]

  return (
    <article aria-labelledby={textId} className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap gap-2">
        {difficulty && <StatusBadge tone="neutral">{texts.difficulty[difficulty]}</StatusBadge>}
        {hidden && <StatusBadge tone="neutral">{texts.hidden}</StatusBadge>}
        {(uses.length > 0 || usedElsewhere) && <StatusBadge tone="neutral">{texts.used}</StatusBadge>}
        {badges}
      </div>
      <p id={textId} className="text-lg font-bold">
        <QuestionText text={text} question={all} />
      </p>
      <ol className="flex flex-col gap-2 sm:grid sm:grid-cols-2">
        {options.map((option, index) => {
          const correct = optionKeys[index] === correctKey
          return (
            <li
              key={optionKeys[index]}
              className={`flex gap-2 rounded-lg border px-3 py-2 ${correct ? 'border-primary bg-tint' : 'border-line'}`}
            >
              <span className="shrink-0 font-bold">{LETTERS[index]})</span>
              <div className="min-w-0 flex-1">
                <QuestionText text={option} question={all} />
                {/* 13.8: with words, not only with a color */}
                {correct && (
                  <span className="block text-sm font-bold text-primary-strong">
                    <span aria-hidden="true">✓ </span>
                    {messages.examsNew.correctAnswer}
                  </span>
                )}
              </div>
            </li>
          )
        })}
      </ol>
      {uses.length > 0 && (
        <ul aria-label={texts.used} className="text-sm text-muted">
          {uses.map((use) => (
            <li key={use.examId} className={examHref && '-mx-3'}>
              {examHref ? <TextLink href={examHref(use.examId)}>{examLabel(use)}</TextLink> : examLabel(use)}
            </li>
          ))}
        </ul>
      )}
      {children}
    </article>
  )
}
