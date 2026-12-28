'use client'

import { useState, type FormEvent } from 'react'
import { randomQuestionsAction } from '@/app/actions/exam-picks'
import { addQuestionsAction } from '@/app/actions/exam-questions'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { QuestionCard } from '@/components/question-bank/QuestionCard'
import { announce } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { fillText, messages } from '@/lib/i18n'
import type { BankRow } from '@/lib/question-bank'

const labels = messages.examsNew
const difficulty = messages.questionBank.difficulty
const LEVELS = [['easy', difficulty.EASY], ['medium', difficulty.MEDIUM], ['hard', difficulty.HARD]] as const

type Wanted = { easy: string; medium: string; hard: string; includeUsed: boolean }

/** 8.2 to 8.4: the questions are shown before they are added */
export function RandomPicker({ examId }: { examId: string }) {
  const [wanted, setWanted] = useState<Wanted>({ easy: '', medium: '', hard: '', includeUsed: false })
  const [rows, setRows] = useState<BankRow[] | null>(null)
  const [added, setAdded] = useState<number | null>(null)
  const pick = useChange<Wanted, { rows: BankRow[] }>(
    ({ easy, medium, hard, includeUsed }) => randomQuestionsAction({ examId, easy, medium, hard, includeUsed }),
    (data) => {
      setRows(data.rows)
      announce(fillText(messages.pagination.found, { count: data.rows.length }))
    }
  )
  const add = useChange<{ questionIds: string[] }, { added: number }>(
    ({ questionIds, confirmed }) => addQuestionsAction({ examId, questionIds, confirmed }),
    (data) => {
      setRows(null)
      setAdded(data.added)
    }
  )

  function set(changed: Partial<Wanted>) {
    setWanted({ ...wanted, ...changed })
    // Picked for other numbers
    setRows(null)
    setAdded(null)
  }

  function choose(event?: FormEvent) {
    event?.preventDefault()
    setRows(null)
    setAdded(null)
    add.back()
    pick.submit(wanted)
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={choose} noValidate className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {LEVELS.map(([name, level]) => (
            <Input
              key={name}
              label={fillText(labels.countOf, { level })}
              inputMode="numeric"
              dir="ltr"
              maxLength={10}
              value={wanted[name]}
              onChange={(event) => set({ [name]: event.target.value })}
              className="text-end"
            />
          ))}
        </div>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={wanted.includeUsed}
            onChange={(event) => set({ includeUsed: event.target.checked })}
            className="size-5 accent-primary"
          />
          {labels.includeUsed}
        </label>
        <ErrorMessage>{pick.error?.text}</ErrorMessage>
        <div>
          <Button type="submit" pending={pick.pending}>
            {messages.exams.action.random}
          </Button>
        </div>
      </form>
      <p role="status" className="font-bold">
        {added === null ? '' : fillText(labels.added, { count: added })}
      </p>
      {rows && (
        <section aria-labelledby="picked" className="flex flex-col gap-3">
          <h2 id="picked" className="text-xl font-bold">
            {labels.picked}
          </h2>
          <ul className="flex flex-col gap-4">
            {rows.map((row) => (
              <li key={row.id}>
                <QuestionCard question={row} uses={row.uses} usedElsewhere={row.usedElsewhere} />
              </li>
            ))}
          </ul>
          <ErrorMessage>{add.error?.text}</ErrorMessage>
          <div className="flex flex-wrap gap-3">
            <Button pending={add.pending} onClick={() => add.submit({ questionIds: rows.map((row) => row.id) })}>
              {labels.addThese}
            </Button>
            <Button variant="secondary" pending={pick.pending} onClick={() => choose()}>
              {labels.pickAgain}
            </Button>
          </div>
        </section>
      )}
      <WarningDialog
        groups={add.groups}
        pending={add.pending}
        adminOnly={add.adminOnly}
        onConfirm={add.confirm}
        onBack={add.back}
      />
    </div>
  )
}
