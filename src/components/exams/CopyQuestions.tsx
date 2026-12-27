'use client'

import { useState, type FormEvent } from 'react'
import { copyQuestionsAction } from '@/app/actions/exam-questions'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { fillText, messages } from '@/lib/i18n'

const labels = messages.examsNew

export type ShownSource = { id: string; label: string; questions: number; available: number }

/** 8.6: with their points, without the hidden ones and those of this exam */
export function CopyQuestions({ examId, sources }: { examId: string; sources: ShownSource[] }) {
  const [from, setFrom] = useState('')
  const [added, setAdded] = useState<number | null>(null)
  const change = useChange<{ fromExamId: string }, { added: number }>(
    ({ fromExamId, confirmed }) => copyQuestionsAction({ examId, fromExamId, confirmed }),
    (data) => {
      setFrom('')
      setAdded(data.added)
    }
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    if (from) change.submit({ fromExamId: from })
  }

  return (
    <div className="flex flex-col gap-4">
      {sources.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-5">{labels.noSources}</p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 font-bold">{labels.sources}</legend>
            {sources.map((source) => (
              <label
                key={source.id}
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-field-border bg-surface p-3 has-checked:border-primary has-checked:bg-tint has-disabled:cursor-not-allowed has-disabled:bg-disabled"
              >
                <input
                  type="radio"
                  name="from"
                  checked={from === source.id}
                  disabled={source.available === 0}
                  onChange={() => {
                    setFrom(source.id)
                    setAdded(null)
                    change.back()
                  }}
                  className="mt-1 size-5 shrink-0 accent-primary"
                />
                <span className="min-w-0 wrap-anywhere">
                  <span className="block font-bold">{source.label}</span>
                  <span className="block text-muted">
                    {fillText(messages.questionBankNew.count, { count: source.questions })}
                    {messages.ui.listSeparator}
                    {fillText(labels.toAdd, { count: source.available })}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <ErrorMessage>{change.error?.text}</ErrorMessage>
          <div>
            <Button type="submit" pending={change.pending} disabled={!from}>
              {messages.exams.action.copy}
            </Button>
          </div>
        </form>
      )}
      <p role="status" className="font-bold">
        {added === null ? '' : fillText(labels.added, { count: added })}
      </p>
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
