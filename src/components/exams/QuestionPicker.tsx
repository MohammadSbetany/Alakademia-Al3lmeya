'use client'

import { useState, type ReactNode } from 'react'
import { addQuestionsAction } from '@/app/actions/exam-questions'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { QuestionCard } from '@/components/question-bank/QuestionCard'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { fillText, messages } from '@/lib/i18n'
import type { BankRow } from '@/lib/question-bank'

const texts = messages.exams
const labels = messages.examsNew
const MAX_QUESTIONS = 200

type Props = {
  examId: string
  /** One page of the bank, without hidden questions */
  rows: BankRow[]
  /** The search form and the number of results */
  children: ReactNode
  /** When the list is empty */
  emptyText: string
  pagination: ReactNode
}

/** 8.1: the choice stays while the user searches, filters and turns pages, because this stays on the screen */
export function QuestionPicker({ examId, rows, children, emptyText, pagination }: Props) {
  const [selected, setSelected] = useState<string[]>([])
  const [added, setAdded] = useState<number | null>(null)
  const change = useChange<{ questionIds: string[] }, { added: number }>(
    ({ questionIds, confirmed }) => addQuestionsAction({ examId, questionIds, confirmed }),
    (data) => {
      setSelected([])
      setAdded(data.added)
    }
  )
  // One that another person added meanwhile is not in the choice anymore
  const inExam = new Set(rows.filter((row) => row.inExam).map((row) => row.id))
  const chosen = selected.filter((id) => !inExam.has(id))

  function toggle(id: string, on: boolean) {
    setAdded(null)
    change.back()
    setSelected(on ? [...chosen, id] : chosen.filter((other) => other !== id))
  }

  return (
    <div className="flex flex-col gap-4">
      {children}
      {rows.length === 0 && (
        <p role="status" className="rounded-xl border border-line bg-surface p-5">
          {emptyText}
        </p>
      )}
      <ul className="flex flex-col gap-4">
        {rows.map((row) => (
          <li key={row.id}>
            <QuestionCard
              question={row}
              uses={row.uses}
              usedElsewhere={row.usedElsewhere}
              badges={row.inExam && <StatusBadge tone="positive">{texts.inExam}</StatusBadge>}
            >
              {!row.inExam && (
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-field-border px-3 font-bold has-checked:border-primary has-checked:bg-tint">
                  <input
                    type="checkbox"
                    checked={chosen.includes(row.id)}
                    disabled={!chosen.includes(row.id) && chosen.length >= MAX_QUESTIONS}
                    onChange={(event) => toggle(row.id, event.target.checked)}
                    aria-label={`${labels.choose}: ${row.text.slice(0, 80)}`}
                    className="size-5 accent-primary"
                  />
                  {labels.choose}
                </label>
              )}
            </QuestionCard>
          </li>
        ))}
      </ul>
      {pagination}
      {/* Above the bottom bar of a phone */}
      <div className="sticky bottom-0 flex flex-col gap-2 rounded-xl border border-field-border bg-surface p-3 max-sm:bottom-16">
        <p role="status" className="font-bold">
          {added === null ? fillText(labels.selected, { count: chosen.length }) : fillText(labels.added, { count: added })}
        </p>
        <ErrorMessage>{change.error?.text}</ErrorMessage>
        {chosen.length > 0 && (
          <div className="flex flex-wrap gap-3">
            <Button pending={change.pending} onClick={() => change.submit({ questionIds: chosen })}>
              {labels.addSelected}
            </Button>
            <Button variant="secondary" disabled={change.pending} onClick={() => setSelected([])}>
              {labels.clearSelection}
            </Button>
          </div>
        )}
      </div>
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        adminOnly={change.adminOnly}
        onConfirm={change.confirm}
        onBack={change.back}
      />
    </div>
  )
}
