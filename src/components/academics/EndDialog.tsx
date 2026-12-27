'use client'

import { useId, useState } from 'react'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { fillText, messages } from '@/lib/i18n'
import type { ChangeError } from './use-change'

const texts = messages.academics

export type Ending = { kind: 'LEFT' | 'REMOVED'; reason: string; endedOn: string }

type Props = {
  kind: Ending['kind']
  /** Who or what ends */
  name: string
  today: string
  startedOn: string
  /** Active subjects with other classes, which stay */
  kept?: { subject: string; className: string }[]
  pending: boolean
  error: ChangeError | null
  onConfirm: (ending: Ending) => void
  onClose: () => void
}

/** Left or removed, with the written reason and the day */
export function EndDialog({ kind, name, today, startedOn, kept = [], pending, error, onConfirm, onClose }: Props) {
  const [reason, setReason] = useState('')
  const [endedOn, setEndedOn] = useState(today)
  const [missing, setMissing] = useState(false)
  const reasonId = useId()
  const title = kind === 'LEFT' ? texts.action.left : texts.action.removed
  const reasonError = missing ? texts.reasonRequired : error?.field === 'reason' ? error.text : undefined

  return (
    <ConfirmDialog
      open
      title={title}
      confirmLabel={title}
      danger
      pending={pending}
      error={error && !error.field ? error.text : undefined}
      onClose={onClose}
      onConfirm={() => {
        setMissing(!reason.trim())
        if (reason.trim()) onConfirm({ kind, reason, endedOn })
      }}
      description={
        <div className="flex flex-col gap-2">
          <p className="font-bold">{name}</p>
          {kept.length > 0 && (
            <>
              <p>{texts.pages.keptSubjects}</p>
              <ul>
                {kept.map((subject) => (
                  <li key={`${subject.subject} ${subject.className}`}>
                    {subject.subject} ({fillText(texts.pages.withClass, { class: subject.className })})
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={reasonId} className="font-bold">
          {texts.new.reason}
          <span className="text-sm font-normal text-muted"> ({messages.ui.required})</span>
        </label>
        <textarea
          id={reasonId}
          rows={2}
          maxLength={500}
          aria-required
          aria-invalid={reasonError ? true : undefined}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value)
            setMissing(false)
          }}
          className={`w-full rounded-lg border bg-surface px-3 py-2 text-base ${
            reasonError ? 'border-2 border-danger' : 'border-field-border'
          }`}
        />
        <ErrorMessage>{reasonError}</ErrorMessage>
      </div>
      <Input
        label={texts.new.endDate}
        type="date"
        required
        dir="ltr"
        min={startedOn}
        max={today}
        value={endedOn}
        onChange={(event) => setEndedOn(event.target.value)}
        error={error?.field === 'endedOn' ? error.text : undefined}
      />
    </ConfirmDialog>
  )
}
