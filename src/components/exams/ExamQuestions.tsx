'use client'

import { useState, type FormEvent } from 'react'
import {
  moveQuestionAction, refreshQuestionAction, removeQuestionAction, setPointsAction,
} from '@/app/actions/exam-questions'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { QuestionCard } from '@/components/question-bank/QuestionCard'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { useFocusBack } from '@/components/ui/use-focus-back'
import type { ExamPageQuestion } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'
import { CorrectQuestion } from './CorrectQuestion'

const texts = messages.exams
const labels = messages.examsNew

type Step =
  | { kind: 'move'; examQuestionId: string; neighbourId: string; up: boolean }
  | { kind: 'remove'; examQuestionId: string; take: boolean }
  | { kind: 'refresh'; examQuestionId: string; seenVersion: number }
  | { kind: 'points'; seen: Record<string, string>; points: string }

type Props = {
  area: 'admin' | 'teacher'
  examId: string
  subjectId: string
  /** A student has started: a change is a correction now (10.4) */
  started: boolean
  /** The questions whose bank has another version */
  otherInBank: string[]
  /** In the order of the exam. Removed ones are only here for admin */
  questions: ExamPageQuestion[]
  totalPoints: string
  /** False for a cancelled exam, and for a teacher after the first start */
  canEdit: boolean
}

export function ExamQuestions(props: Props) {
  const { area, examId, subjectId, started, otherInBank, questions, totalPoints, canEdit } = props
  /** The question whose form is open */
  const [editing, setEditing] = useState<string | null>(null)
  /** The last one, so the keyboard goes back to its button */
  const [edited, setEdited] = useState<string | null>(null)
  const { ref, back } = useFocusBack(editing !== null)
  const close = () => {
    back()
    setEditing(null)
  }
  const [saved, setSaved] = useState(false)
  /** The button that was pressed: it shows the progress, and the error is below it. "all" or a question */
  const [active, setActive] = useState<{ place: string; button: string } | null>(null)
  /** Points that are typed and not saved, by question. "all": the field for all of them */
  const [typed, setTyped] = useState<Record<string, string>>({})
  const change = useChange<Step, null>(
    (input) => {
      const { confirmed } = input
      if (input.kind === 'move') {
        const { examQuestionId, neighbourId, up } = input
        return moveQuestionAction({ examId, examQuestionId, neighbourId, up, confirmed })
      }
      if (input.kind === 'remove') {
        return removeQuestionAction({ examId, examQuestionId: input.examQuestionId, take: input.take, confirmed })
      }
      if (input.kind === 'refresh') {
        const { examQuestionId, seenVersion } = input
        return refreshQuestionAction({ examId, examQuestionId, seenVersion, confirmed })
      }
      return setPointsAction({ examId, seen: input.seen, points: input.points, confirmed })
    },
    () => {
      // The saved points are shown now
      if (active) setTyped((old) => Object.fromEntries(Object.entries(old).filter(([key]) => key !== active.place)))
      announceSaved()
    }
  )

  const counted = questions.filter((question) => !question.removed)

  function send(place: string, button: string, step: Step) {
    if (change.pending) return
    setActive({ place, button })
    change.submit(step)
  }

  const busy = (place: string, button: string) => change.pending && active?.place === place && active.button === button
  const errorAt = (place: string) => (active?.place === place ? change.error?.text : undefined)

  function setPoints(event: FormEvent, place: string, wanted: ExamPageQuestion[]) {
    event.preventDefault()
    const seen = Object.fromEntries(wanted.map((question) => [question.id, question.points]))
    send(place, 'points', { kind: 'points', seen, points: typed[place] ?? wanted[0].points })
  }

  const pointsField = (place: string, label: string, value: string, name?: string) => (
    <Input
      label={label}
      aria-label={name}
      inputMode="decimal"
      dir="ltr"
      maxLength={20}
      value={typed[place] ?? value}
      onChange={(event) => setTyped({ ...typed, [place]: event.target.value })}
      className="max-w-32 text-end"
    />
  )

  return (
    <section aria-labelledby="questions" className="flex flex-col gap-3">
      <h2 id="questions" className="text-xl font-bold">
        {labels.missing.questions}
      </h2>
      <p className="font-bold">
        <span className="block">{fillText(messages.questionBankNew.count, { count: counted.length })}</span>
        <span className="block">{fillText(labels.totalPoints, { points: totalPoints })}</span>
      </p>
      <p role="status" className="font-bold">
        {saved ? messages.questionBankNew.saved : ''}
      </p>
      {questions.length === 0 && <p className="rounded-xl border border-line bg-surface p-5">{labels.noExamQuestions}</p>}
      {canEdit && counted.length > 1 && (
        <form
          onSubmit={(event) => setPoints(event, 'all', counted)}
          noValidate
          className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4"
        >
          <div className="flex flex-wrap items-end gap-3">
            {pointsField('all', labels.allPoints, '')}
            <Button type="submit" variant="secondary" pending={busy('all', 'points')}>
              {labels.setAll}
            </Button>
          </div>
          <ErrorMessage>{errorAt('all')}</ErrorMessage>
        </form>
      )}
      <ol className="flex flex-col gap-4">
        {questions.map((question) => {
          const { id, removed, newerVersion } = question
          const place = counted.indexOf(question)
          const number = removed ? '' : fillText(labels.questionNumber, { number: place + 1 })
          const named = (action: string) => (number ? `${action}: ${number}` : `${action}: ${question.text.slice(0, 80)}`)
          const arrow = (up: boolean) => {
            const neighbour = counted[place + (up ? -1 : 1)]
            const label = up ? labels.action.up : labels.action.down
            const key = up ? 'up' : 'down'
            return (
              <Button
                variant="secondary"
                aria-label={named(label)}
                disabled={!neighbour}
                pending={busy(id, key)}
                onClick={() => send(id, key, { kind: 'move', examQuestionId: id, neighbourId: neighbour.id, up })}
              >
                <span aria-hidden="true">{up ? '↑' : '↓'}</span>
                {label}
              </Button>
            )
          }
          return (
            <li key={id} className="flex flex-col gap-2">
              {number && <h3 className="font-bold">{number}</h3>}
              {editing === id ? (
                <CorrectQuestion
                  examId={examId}
                  question={question}
                  started={started}
                  sameInBank={!otherInBank.includes(id)}
                  bankPath={`/${area}/question-bank/${subjectId}`}
                  onSaved={() => {
                    close()
                    setSaved(true)
                  }}
                  onCancel={close}
                />
              ) : (
                <QuestionCard
                  question={{ ...question, hidden: false }}
                  uses={question.uses}
                  usedElsewhere={question.usedElsewhere}
                  examHref={(other) => `/${area}/exams/${other}`}
                  badges={
                    <>
                      {question.hidden && <StatusBadge tone="neutral">{messages.questionBank.hiddenInBank}</StatusBadge>}
                      {removed && <StatusBadge tone="neutral">{labels.removed}</StatusBadge>}
                    </>
                  }
                >
                  {newerVersion !== null && !removed && (
                    <div className="flex flex-col items-start gap-2 rounded-lg border border-field-border p-3">
                      <p className="font-bold">{texts.changedInBank}</p>
                      {canEdit && (
                        <Button
                          variant="secondary"
                          aria-label={named(texts.action.refreshQuestion)}
                          pending={busy(id, 'refresh')}
                          onClick={() => send(id, 'refresh', { kind: 'refresh', examQuestionId: id, seenVersion: question.version })}
                        >
                          {texts.action.refreshQuestion}
                        </Button>
                      )}
                    </div>
                  )}
                  {!removed &&
                    (canEdit ? (
                      <form onSubmit={(event) => setPoints(event, id, [question])} noValidate className="flex flex-wrap items-end gap-3">
                        {pointsField(id, labels.points, question.points, named(labels.points))}
                        <Button
                          type="submit"
                          variant="secondary"
                          aria-label={named(labels.savePoints)}
                          pending={busy(id, 'points')}
                        >
                          {labels.savePoints}
                        </Button>
                      </form>
                    ) : (
                      <p className="font-bold">
                        {labels.points}: <bdi>{question.points}</bdi>
                      </p>
                    ))}
                  {canEdit && (
                    <div className="flex flex-wrap gap-2">
                      {!removed && (
                        <Button
                          ref={edited === id ? ref : undefined}
                          variant="secondary"
                          aria-label={named(started ? texts.action.correct : messages.ui.edit)}
                          onClick={() => {
                            setSaved(false)
                            setEditing(id)
                            setEdited(id)
                          }}
                        >
                          {started ? texts.action.correct : messages.ui.edit}
                        </Button>
                      )}
                      {removed ? (
                        <Button
                          variant="secondary"
                          aria-label={named(texts.action.undo)}
                          pending={busy(id, 'remove')}
                          onClick={() => send(id, 'remove', { kind: 'remove', examQuestionId: id, take: false })}
                        >
                          {texts.action.undo}
                        </Button>
                      ) : (
                        <>
                          {arrow(true)}
                          {arrow(false)}
                          <Button
                            variant="secondary"
                            aria-label={named(labels.action.remove)}
                            pending={busy(id, 'remove')}
                            onClick={() => send(id, 'remove', { kind: 'remove', examQuestionId: id, take: true })}
                          >
                            {labels.action.remove}
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                  <ErrorMessage>{errorAt(id)}</ErrorMessage>
                </QuestionCard>
              )}
            </li>
          )
        })}
      </ol>
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        adminOnly={change.adminOnly}
        onConfirm={change.confirm}
        onBack={change.back}
      />
    </section>
  )
}
