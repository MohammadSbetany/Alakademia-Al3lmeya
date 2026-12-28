'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { saveIntroAction } from '@/app/actions/exam-intro'
import { introOfAction, introSourcesAction } from '@/app/actions/exams'
import { useChange } from '@/components/academics/use-change'
import { questionFont } from '@/components/question-bank/QuestionText'
import { announce } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { fillText, messages } from '@/lib/i18n'
import type { IntroContent } from '@/lib/exams/intro-rules'

const texts = messages.examIntro
const labels = messages.examIntroNew
const { action, addIntro, addBox, questionText } = messages.examsNew
const MAX_QUESTIONS = 10
const MAX_BOXES = 10
const TYPES = [
  { value: 'OPEN', label: texts.open },
  { value: 'CHECKBOXES', label: texts.checkboxes },
]

/** `key` is only for React: a new question has no ID yet */
type Draft = IntroContent & { id: string | null; key: string }
type Input = { examId: string; seen: string[]; questions: Omit<Draft, 'key'>[] }

export type IntroFormProps = { examId: string; intro: (IntroContent & { id: string })[] }

/** 16.1 to 16.5, for admin: the whole list is one form with one save */
export function IntroForm({ examId, intro }: IntroFormProps) {
  const [questions, setQuestions] = useState<Draft[]>(() => intro.map((q) => ({ ...q, key: q.id })))
  /** The rows that this form started from. The server refuses the save when they are not the ones it has (15.5) */
  const [seen, setSeen] = useState(() => intro.map((q) => q.id))
  const [saved, setSaved] = useState(false)
  const nextKey = useRef(0)
  const formRef = useRef<HTMLFormElement>(null)
  const save = useChange<Input, { ids: string[] }>(
    // This save has no warnings, and its schema takes no other field
    ({ examId, seen, questions }) => saveIntroAction({ examId, seen, questions }),
    ({ ids }) => {
      setSeen(ids)
      setQuestions((now) => now.map((q, i) => ({ ...q, id: ids[i] })))
      setSaved(true)
    }
  )
  const { error } = save

  // The wrong question can be far above the button
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus()
  }, [error])

  function change(next: Draft[]) {
    setSaved(false)
    setQuestions(next)
  }
  const fresh = (content: IntroContent): Draft => ({ ...content, id: null, key: `new-${nextKey.current++}` })
  const set = (index: number, values: Partial<Draft>) =>
    change(questions.map((q, i) => (i === index ? { ...q, ...values } : q)))
  function move(index: number, by: -1 | 1) {
    const next = [...questions]
    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    change(next)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    setSaved(false)
    save.submit({
      examId,
      seen,
      questions: questions.map(({ id, type, text, boxes, required }) => ({ id, type, text, boxes, required })),
    })
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">{texts.title}</h2>
      {questions.length === 0 && <p className="text-muted">{labels.none}</p>}
      <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {questions.map((question, index) => (
          <Question
            key={question.key}
            question={question}
            number={index + 1}
            last={index === questions.length - 1}
            error={error?.field === String(index) ? error.text : undefined}
            onChange={(values) => set(index, values)}
            onMove={(by) => move(index, by)}
            onRemove={() => change(questions.filter((_, i) => i !== index))}
          />
        ))}
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            disabled={questions.length >= MAX_QUESTIONS}
            onClick={() => change([...questions, fresh({ type: 'OPEN', text: '', boxes: [], required: false })])}
          >
            {addIntro}
          </Button>
        </div>
        <CopyFrom examId={examId} onCopy={(copied) => change([...questions, ...copied.map(fresh)])} />
        <ErrorMessage>{error?.field === undefined ? error?.text : undefined}</ErrorMessage>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" pending={save.pending} aria-label={`${messages.ui.save}: ${texts.title}`}>
            {messages.ui.save}
          </Button>
          <p role="status" className="font-bold">
            {saved ? labels.saved : ''}
          </p>
        </div>
      </form>
    </section>
  )
}

type QuestionProps = {
  question: Draft
  number: number
  last: boolean
  error: string | undefined
  onChange: (values: Partial<Draft>) => void
  onMove: (by: -1 | 1) => void
  onRemove: () => void
}

function Question({ question, number, last, error, onChange, onMove, onRemove }: QuestionProps) {
  const { type, text, boxes, required } = question
  const font = questionFont([text, ...boxes])
  const name = fillText(labels.question, { number })
  // The error is about the text, or about the boxes
  const errorId = useId()
  const boxError = error === texts.boxRequired ? error : undefined

  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <legend className="px-1 font-bold">{name}</legend>
      <Select
        label={labels.type}
        options={TYPES}
        value={type}
        onChange={(event) => {
          const next = event.target.value as IntroContent['type']
          onChange({ type: next, boxes: next === 'OPEN' ? [] : boxes.length > 0 ? boxes : [''] })
        }}
      />
      <Textarea
        label={questionText}
        required
        maxLength={10_000}
        value={text}
        onChange={(event) => onChange({ text: event.target.value })}
        error={boxError ? undefined : error}
        className={font}
      />
      {type === 'CHECKBOXES' && (
        <div className="flex flex-col gap-3">
          {boxes.map((box, index) => (
            <div key={index} className="flex flex-col gap-2">
              <Textarea
                label={fillText(labels.box, { number: index + 1 })}
                required
                maxLength={10_000}
                value={box}
                onChange={(event) => onChange({ boxes: boxes.map((old, i) => (i === index ? event.target.value : old)) })}
                aria-invalid={boxError && !box.trim() ? true : undefined}
                aria-describedby={boxError && !box.trim() ? errorId : undefined}
                className={font}
              />
              {boxes.length > 1 && (
                <div>
                  <Button
                    variant="secondary"
                    aria-label={`${labels.removeBox}: ${name}${messages.ui.listSeparator}${fillText(labels.box, { number: index + 1 })}`}
                    onClick={() => onChange({ boxes: boxes.filter((_, i) => i !== index) })}
                  >
                    {labels.removeBox}
                  </Button>
                </div>
              )}
            </div>
          ))}
          <ErrorMessage id={errorId}>{boxError}</ErrorMessage>
          <div>
            <Button variant="secondary" disabled={boxes.length >= MAX_BOXES} onClick={() => onChange({ boxes: [...boxes, ''] })}>
              {addBox}
            </Button>
          </div>
        </div>
      )}
      <label className="flex min-h-11 items-center gap-2 self-start">
        <input type="checkbox" checked={required} onChange={(event) => onChange({ required: event.target.checked })} className="size-5 accent-primary" />
        {texts.required}
      </label>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={number === 1} aria-label={`${action.up}: ${name}`} onClick={() => onMove(-1)}>
          {action.up}
        </Button>
        <Button variant="secondary" disabled={last} aria-label={`${action.down}: ${name}`} onClick={() => onMove(1)}>
          {action.down}
        </Button>
        <Button variant="secondary" aria-label={`${labels.remove}: ${name}`} onClick={onRemove}>
          {labels.remove}
        </Button>
      </div>
    </fieldset>
  )
}

type Sources = { rows: { id: string; label: string }[]; page: number; pages: number }

/** 16.5: fills the form with the questions of another exam. Nothing is saved before admin saves */
function CopyFrom({ examId, onCopy }: { examId: string; onCopy: (questions: IntroContent[]) => void }) {
  const [found, setFound] = useState<Sources | null>(null)
  const [allSubjects, setAllSubjects] = useState(false)
  const [empty, setEmpty] = useState(false)
  const list = useChange<{ allSubjects: boolean; page: number }, Sources>(
    ({ allSubjects, page }) => introSourcesAction({ examId, allSubjects, page }),
    setFound
  )
  const copy = useChange<{ from: string }, { questions: IntroContent[] }>(
    ({ from }) => introOfAction({ examId: from }),
    ({ questions }) => {
      if (questions.length === 0) return setEmpty(true)
      onCopy(questions)
      setFound(null)
      announce(texts.copied)
    }
  )
  const show = (all: boolean, page: number) => {
    setEmpty(false)
    list.submit({ allSubjects: all, page })
  }

  if (!found) {
    return (
      <div className="flex flex-col items-start gap-2">
        <Button variant="secondary" pending={list.pending} onClick={() => show(allSubjects, 1)}>
          {texts.copy}
        </Button>
        <ErrorMessage>{list.error?.text}</ErrorMessage>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <p className="font-bold">{labels.chooseExam}</p>
      <label className="flex min-h-11 items-center gap-2 self-start">
        <input
          type="checkbox"
          checked={allSubjects}
          onChange={(event) => {
            setAllSubjects(event.target.checked)
            show(event.target.checked, 1)
          }}
          className="size-5 accent-primary"
        />
        {labels.allSubjects}
      </label>
      {found.rows.length === 0 && <p>{labels.noExams}</p>}
      <ul className="flex flex-col gap-2">
        {found.rows.map((row) => (
          <li key={row.id}>
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => {
                setEmpty(false)
                copy.submit({ from: row.id })
              }}
            >
              {row.label}
            </Button>
          </li>
        ))}
      </ul>
      <p role="status">{empty ? labels.none : ''}</p>
      <ErrorMessage>{list.error?.text ?? copy.error?.text}</ErrorMessage>
      <div className="flex flex-wrap gap-2">
        {found.page > 1 && (
          <Button variant="secondary" onClick={() => show(allSubjects, found.page - 1)}>
            {messages.pagination.previous}
          </Button>
        )}
        {found.page < found.pages && (
          <Button variant="secondary" onClick={() => show(allSubjects, found.page + 1)}>
            {messages.pagination.next}
          </Button>
        )}
        <Button variant="secondary" onClick={() => setFound(null)}>
          {messages.ui.cancel}
        </Button>
      </div>
    </div>
  )
}
