'use client'

import { useRef, useState } from 'react'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Input } from '@/components/ui/Input'
import { Textarea } from '@/components/ui/Textarea'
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
  const reasonField = useRef<HTMLTextAreaElement>(null)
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
        else reasonField.current?.focus()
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
      <Textarea
        ref={reasonField}
        label={texts.new.reason}
        required
        maxLength={500}
        value={reason}
        onChange={(event) => {
          setReason(event.target.value)
          setMissing(false)
        }}
        error={reasonError}
      />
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
