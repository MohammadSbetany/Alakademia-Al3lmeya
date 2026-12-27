'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { Button } from '@/components/ui/Button'
import { messages } from '@/lib/i18n'
import { fillText } from '@/lib/i18n/warnings'
import { Dialog } from './Dialog'

// One question at a time (4.2, 4.4, 4.5). Also for practice exams, so it knows nothing about saving, time or attempts

const t = messages.examTaking, n = messages.examTakingNew
const LETTERS = Object.values(t.letters)

/** `id`: any text that stays the same for this question. Without `points` none are shown */
export type ShownQuestion = { id: string; text: string; options: { key: number; text: string }[]; points?: string }
export type Pager<Q extends ShownQuestion = ShownQuestion> = {
  questions: Q[]; answers: ReadonlyMap<string, number>; index: number; missing: Q[]
  /** Opens a question and moves the focus to it (15.5) */
  go: (id: string) => void
  heading: RefObject<HTMLHeadingElement | null>
}

/** Begins at the first question without an answer (6.5) */
export function usePager<Q extends ShownQuestion>(questions: Q[], answers: ReadonlyMap<string, number>): Pager<Q> {
  const [current, setCurrent] = useState<string>()
  const [lastIndex, setLastIndex] = useState(0)
  // By ID, so a removed or added question does not change what the student reads (15.5)
  const found = questions.findIndex((q) => q.id === current)
  const index = found >= 0 ? found : current === undefined ? Math.max(0, questions.findIndex((q) => !answers.has(q.id))) : Math.min(lastIndex, questions.length - 1)
  const id = questions[index]?.id
  useEffect(() => { if (id !== undefined) setCurrent(id); setLastIndex(index) }, [id, index])
  const heading = useRef<HTMLHeadingElement>(null)
  const go = useCallback((next: string) => { flushSync(() => setCurrent(next)); heading.current?.focus() }, [])
  return { questions, answers, index, missing: questions.filter((q) => !answers.has(q.id)), go, heading }
}

/** `note`: something above the text of a question */
export function QuestionPager<Q extends ShownQuestion>({ pager, onChoose, note }: { pager: Pager<Q>; onChoose: (questionId: string, optionKey: number) => void; note?: (question: Q) => ReactNode }) {
  const [all, setAll] = useState(false)
  const { questions, answers, index, go, heading } = pager
  const question = questions[index]
  if (!question) return null
  return (
    <>
      <QuestionView key={question.id} question={question} number={index + 1} count={questions.length} chosen={answers.get(question.id)} heading={heading}
        note={note?.(question)} onChoose={(key) => onChoose(question.id, key)} />
      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" disabled={index === 0} onClick={() => go(questions[index - 1].id)}>{t.previous}</Button>
        <Button variant="secondary" disabled={index === questions.length - 1} onClick={() => go(questions[index + 1].id)}>{t.next}</Button>
        <Button variant="secondary" className="col-span-2" onClick={() => setAll(true)}>{t.all}</Button>
      </div>
      <Dialog open={all} label={t.all} onClose={() => setAll(false)}>
        <ol className="grid grid-cols-2 gap-2">
          {questions.map((q, i) => <li key={q.id}><button type="button" aria-current={i === index || undefined} onClick={() => { flushSync(() => setAll(false)); go(q.id) }}
            className="min-h-11 w-full rounded-lg border border-field-border px-2 py-1 aria-[current]:border-2 aria-[current]:font-bold">{i + 1} {answers.has(q.id) ? `✓ ${t.answered}` : t.unanswered}</button></li>)}
        </ol>
        <Button variant="secondary" onClick={() => setAll(false)}>{t.back}</Button>
      </Dialog>
    </>
  )
}

/** Radio buttons: one tap, arrow keys and the words of the screen reader come from the browser */
function QuestionView({ question, number, count, chosen, heading, note, onChoose }: {
  question: ShownQuestion; number: number; count: number; chosen: number | undefined; heading: Ref<HTMLHeadingElement>; note?: ReactNode; onChoose: (key: number) => void
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 ref={heading} tabIndex={-1} className="font-bold">{fillText(t.question, { number, count })}{question.points !== undefined && <span className="font-normal text-muted"> {fillText(n.questionPoints, { points: Number(question.points) })}</span>}</h2>
      {note}
      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-3 whitespace-pre-wrap text-lg" dir="auto">{question.text}</legend>
        {question.options.map((o, i) => (
          <label key={o.key} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-field-border bg-surface p-3 has-[:checked]:border-2 has-[:checked]:border-primary has-[:checked]:bg-tint has-[:checked]:font-bold has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-focus">
            <input type="radio" name={question.id} checked={chosen === o.key} onChange={() => onChoose(o.key)} className="mt-1.5 size-5 shrink-0 accent-primary" />
            <span>{LETTERS[i]})</span><span className="min-w-0 whitespace-pre-wrap" dir="auto">{o.text}</span>
          </label>
        ))}
      </fieldset>
    </section>
  )
}
