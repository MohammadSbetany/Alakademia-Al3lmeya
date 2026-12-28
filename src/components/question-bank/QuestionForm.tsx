'use client'

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Select } from '@/components/ui/Select'
import { TextLink } from '@/components/ui/TextLink'
import { Textarea } from '@/components/ui/Textarea'
import { useFocusMistake } from '@/components/ui/use-focus-mistake'
import { fillText, messages } from '@/lib/i18n'
import type { ContentInput, Difficulty, SaveOutcome } from '@/lib/question-bank'
import { LETTERS, QuestionCard } from './QuestionCard'
import { questionFont } from './QuestionText'

const texts = messages.questionBank
const labels = messages.examsNew
const DIFFICULTIES = Object.entries(texts.difficulty).map(([value, label]) => ({ value, label }))
const EMPTY: ContentInput = { text: '', options: ['', '', '', ''], correct: null, difficulty: 'MEDIUM' }
/** The server gives the message for a text that is too long, so the fields do not stop one that is a little longer */
const MAX_TYPED = 10_000

export type QuestionInput = { content: ContentInput; addAnyway: boolean }

type Props<T> = {
  /** For the bank, a new question of an exam, or a correction */
  send: (input: QuestionInput & { confirmed: string[] }) => Promise<SaveOutcome<T>>
  /** Without it the form is empty */
  initial?: ContentInput
  onSaved: (data: T) => void
  onCancel: () => void
  /** The page of the question that stops the save */
  questionHref: (id: string) => string
  /** Above the buttons */
  extra?: ReactNode
  /** In the dialog of the warnings: what would change */
  compare?: (content: ContentInput) => ReactNode
}

export function QuestionForm<T>({ send, initial = EMPTY, onSaved, onCancel, questionHref, extra, compare }: Props<T>) {
  const [content, setContent] = useState(initial)
  /** What was sent last: "add anyway" is only for exactly these values */
  const [sent, setSent] = useState<ContentInput | null>(null)
  const change = useChange<QuestionInput, T>(send, onSaved)
  const twinRef = useRef<HTMLDivElement>(null)
  const { twin, error } = change
  const formRef = useFocusMistake(error)

  // The answer is above the values, and the button that was pressed is below them
  useEffect(() => {
    twinRef.current?.focus()
  }, [twin])

  const { text, options, correct, difficulty } = content
  const font = questionFont([text, ...options])
  const set = (values: Partial<ContentInput>) => setContent({ ...content, ...values })

  function submit(addAnyway: boolean) {
    setSent(content)
    change.submit({ content, addAnyway })
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    submit(false)
  }

  const textError = error?.text === texts.textRequired ? error.text : undefined
  const optionsError =
    error && ([texts.optionsRequired, texts.equalOptions, texts.correctRequired] as string[]).includes(error.text) ? error.text : undefined
  const errorId = useId()
  /** The options that the error is about, as they are typed now */
  const isWrong = (index: number) => {
    const typed = options.map((option) => option.trim())
    if (optionsError === texts.optionsRequired) return !typed[index]
    return optionsError === texts.equalOptions && typed.indexOf(typed[index]) !== typed.lastIndexOf(typed[index])
  }
  const noCorrect = optionsError === texts.correctRequired && correct === null
  const twinText = {
    duplicate: texts.duplicate, similar: texts.similar, changed: messages.academics.staleData,
    changedInBank: messages.exams.changedInBank,
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
      {twin && (
        <div ref={twinRef} tabIndex={-1} className="flex flex-col gap-3 rounded-xl border-2 border-danger p-3">
          <p role="alert" className="font-bold text-danger">
            {twinText[twin.reason]}
          </p>
          <QuestionCard question={twin.question} />
          {/* A saved version is the question that is open already */}
          {twin.reason !== 'changed' && (
            <div>
              <TextLink href={questionHref(twin.question.id)}>{messages.questionBankNew.open}</TextLink>
            </div>
          )}
          {twin.reason === 'similar' && sent === content && (
            <Button pending={change.pending} onClick={() => submit(true)}>
              {texts.action.addAnyway}
            </Button>
          )}
        </div>
      )}
      <Textarea
        label={labels.questionText}
        required
        rows={3}
        maxLength={MAX_TYPED}
        value={text}
        onChange={(event) => set({ text: event.target.value })}
        error={textError}
        className={font}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {options.map((option, index) => (
          <div key={index} className="flex flex-col gap-1">
            <Textarea
              label={fillText(labels.option, { letter: LETTERS[index] })}
              required
              maxLength={MAX_TYPED}
              value={option}
              onChange={(event) => set({ options: options.map((old, i) => (i === index ? event.target.value : old)) })}
              aria-invalid={isWrong(index) || undefined}
              aria-describedby={isWrong(index) ? errorId : undefined}
              className={font}
            />
            <label className="flex min-h-11 items-center gap-2 self-start">
              <input
                type="radio"
                name="correct"
                checked={correct === index}
                onChange={() => set({ correct: index })}
                aria-label={`${labels.correctAnswer}: ${LETTERS[index]}`}
                aria-invalid={noCorrect || undefined}
                aria-describedby={noCorrect ? errorId : undefined}
                className="size-5 accent-primary"
              />
              {labels.correctAnswer}
            </label>
          </div>
        ))}
      </div>
      <ErrorMessage id={errorId}>{optionsError}</ErrorMessage>
      <Select
        label={labels.difficulty}
        options={DIFFICULTIES}
        value={difficulty}
        onChange={(event) => set({ difficulty: event.target.value as Difficulty })}
      />
      {extra}
      <ErrorMessage>{textError || optionsError ? undefined : error?.text}</ErrorMessage>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" pending={change.pending}>
          {messages.ui.save}
        </Button>
        <Button variant="secondary" disabled={change.pending} onClick={onCancel}>
          {messages.ui.cancel}
        </Button>
      </div>
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        adminOnly={change.adminOnly}
        details={change.groups.length > 0 ? compare?.(content) : undefined}
        onConfirm={change.confirm}
        onBack={change.back}
      />
    </form>
  )
}
