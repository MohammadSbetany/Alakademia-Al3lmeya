'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { questionFont, QuestionText } from '@/components/question-bank/QuestionText'
import { Button } from '@/components/ui/Button'
import { fillText, messages } from '@/lib/i18n'

// One question at a time (4.2, 4.4, 4.5). Also for practice exams, so it knows nothing about saving, time or attempts

const t = messages.examTaking
const LETTERS = Object.values(t.letters)

/** `id`: any text that stays the same for this question. Without `points` none are shown */
export type ShownQuestion = { id: string; text: string; options: { key: number; text: string }[]; points?: string }
export type Pager<Q extends ShownQuestion = ShownQuestion> = {
  questions: Q[]
  answers: ReadonlyMap<string, number>
  index: number
  /** Without an answer, in the order of the exam */
  missing: Q[]
  /** Opens a question and moves the focus to it (15.5) */
  go: (id: string) => void
  heading: RefObject<HTMLHeadingElement | null>
}

/** 4.8: a browser loads a font only when it draws with it, and then there may be no connection */
function useQuranFont(questions: ShownQuestion[]) {
  const needed = questions.some((q) => questionFont([q.text, ...q.options.map((option) => option.text)]) !== '')
  useEffect(() => {
    if (needed) document.fonts?.load("1em 'Scheherazade New'").catch(() => {}) // Then the normal font shows the text
  }, [needed])
}

/** Begins at the first question without an answer (6.5). The questions may come later, and may change */
export function usePager<Q extends ShownQuestion>(questions: Q[], answers: ReadonlyMap<string, number>): Pager<Q> {
  const [current, setCurrent] = useState<{ id: string; index: number }>()
  const heading = useRef<HTMLHeadingElement>(null)
  useQuranFont(questions)

  // By ID, so a removed or added question does not change what the student reads (15.5)
  const found = questions.findIndex((q) => q.id === current?.id)
  const index = found >= 0 ? found
    : current ? Math.max(0, Math.min(current.index, questions.length - 1)) // It was removed: the one in its place
    : Math.max(0, questions.findIndex((q) => !answers.has(q.id)))
  const id = questions[index]?.id
  if (id !== undefined && (current?.id !== id || current.index !== index)) setCurrent({ id, index })

  // The focus was in the removed question, so it is nowhere now
  const last = useRef(id)
  useEffect(() => {
    const removed = last.current !== undefined && !questions.some((q) => q.id === last.current)
    if (removed && document.activeElement === document.body) heading.current?.focus()
    last.current = id
  }, [id, questions])

  const go = useCallback((next: string) => {
    flushSync(() => setCurrent({ id: next, index: 0 }))
    heading.current?.focus()
  }, [])
  return { questions, answers, index, missing: questions.filter((q) => !answers.has(q.id)), go, heading }
}

type Props<Q extends ShownQuestion> = {
  pager: Pager<Q>
  onChoose: (questionId: string, optionKey: number) => void
  /** Something above the text of a question */
  note?: (question: Q) => ReactNode
}

export function QuestionPager<Q extends ShownQuestion>({ pager, onChoose, note }: Props<Q>) {
  const [all, setAll] = useState(false)
  const { questions, answers, index, go, heading } = pager
  const question = questions[index]
  if (!question) return null

  return (
    <>
      <section key={question.id} className="flex flex-col gap-3">
        <h2 ref={heading} tabIndex={-1} className="font-bold">
          {fillText(t.question, { number: index + 1, count: questions.length })}
          {question.points !== undefined && (
            <span className="ms-3 font-normal text-muted">
              {fillText(messages.examTakingNew.questionPoints, { points: Number(question.points) })}
            </span>
          )}
        </h2>
        {note?.(question)}
        <Options question={question} chosen={answers.get(question.id)} onChoose={(key) => onChoose(question.id, key)} />
      </section>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" className="flex-1" disabled={index === 0} onClick={() => go(questions[index - 1].id)}>
          {t.previous}
        </Button>
        <Button
          variant="secondary" className="flex-1" disabled={index === questions.length - 1}
          onClick={() => go(questions[index + 1].id)}
        >
          {t.next}
        </Button>
        <Button variant="secondary" className="w-full" onClick={() => setAll(true)}>{t.all}</Button>
      </div>
      {all && (
        <AllQuestions
          pager={pager}
          onClose={() => setAll(false)}
          onPick={(id) => {
            flushSync(() => setAll(false))
            go(id)
          }}
        />
      )}
    </>
  )
}

/** Radio buttons: one tap, arrow keys and the words of the screen reader come from the browser */
function Options({ question, chosen, onChoose }: {
  question: ShownQuestion; chosen: number | undefined; onChoose: (key: number) => void
}) {
  const texts = [question.text, ...question.options.map((option) => option.text)]
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-3 text-lg"><QuestionText text={question.text} question={texts} /></legend>
      {question.options.map((option, i) => (
        <label
          key={option.key}
          // The width of the border stays, so the text does not move after a tap
          className="flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border border-field-border bg-surface p-3 has-checked:border-primary has-checked:bg-tint has-checked:ring-1 has-checked:ring-primary"
        >
          <input
            type="radio" name={question.id} checked={chosen === option.key} onChange={() => onChoose(option.key)}
            className="mt-1 size-5 shrink-0 accent-primary"
          />
          <span>{LETTERS[i]})</span>
          <span className="min-w-0 flex-1"><QuestionText text={option.text} question={texts} /></span>
        </label>
      ))}
    </fieldset>
  )
}

function AllQuestions({ pager: { questions, answers, index }, onPick, onClose }: {
  pager: Pager; onPick: (id: string) => void; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Closed before the focus moves to the chosen question
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    dialog?.querySelector<HTMLElement>('[aria-current]')?.focus()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref} aria-label={t.all}
      // The event can come late, when it is open again
      onClose={() => { if (!ref.current?.open) onClose() }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-surface p-5 text-ink backdrop:bg-ink/60"
    >
      <div className="flex max-h-[calc(100dvh-5rem)] flex-col gap-4">
        <h2 className="text-xl font-bold">{t.all}</h2>
        {/* The padding is for the outline of the focus */}
        <ol className="-m-1 grid min-h-0 grid-cols-[repeat(auto-fill,minmax(min(8rem,100%),1fr))] gap-2 overflow-y-auto p-1">
          {questions.map((q, i) => (
            <li key={q.id}>
              <button
                type="button" aria-current={i === index || undefined} onClick={() => onPick(q.id)}
                className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border border-field-border px-3 py-1 hover:bg-tint aria-[current]:border-primary aria-[current]:ring-1 aria-[current]:ring-primary"
              >
                <span className="font-bold">{i + 1}</span>
                <span className={answers.has(q.id) ? '' : 'text-muted'}>
                  {answers.has(q.id) ? <><span aria-hidden="true">✓ </span>{t.answered}</> : t.unanswered}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <Button variant="secondary" onClick={onClose}>{t.back}</Button>
      </div>
    </dialog>
  )
}
