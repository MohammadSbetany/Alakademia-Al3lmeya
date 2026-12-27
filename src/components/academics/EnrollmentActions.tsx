'use client'

import { useState } from 'react'
import { endEnrollmentAction, undoEnrollmentAction } from '@/app/actions/student-record'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import type { RecordEnrollment } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import { EndDialog, type Ending } from './EndDialog'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics

type Props = { enrollment: RecordEnrollment; startedOn: string; today: string }

/** Ending and undo of one subject. Only what is possible is shown */
export function EnrollmentActions({ enrollment, startedOn, today }: Props) {
  const { id, subject, undoes, canUndo } = enrollment
  const [asked, setAsked] = useState<'LEFT' | 'REMOVED' | 'UNDO' | null>(null)
  const close = () => setAsked(null)
  const ending = useChange<Ending, null>(
    (input) => endEnrollmentAction({ ...input, enrollmentId: id }),
    close
  )
  const undo = useChange<{ undoes: string }, null>(
    (input) => undoEnrollmentAction({ ...input, enrollmentId: id }),
    close
  )
  const open = enrollment.ended === null

  if (!open && !canUndo) return null
  const button = (next: 'LEFT' | 'REMOVED' | 'UNDO', action: string) => (
    <Button
      variant="secondary"
      aria-label={fillText(texts.pages.actionsFor, { action, name: subject })}
      onClick={() => {
        ending.back()
        undo.back()
        setAsked(next)
      }}
    >
      {action}
    </Button>
  )
  const changes = asked === 'UNDO' ? undo : ending

  return (
    <div className="flex flex-wrap gap-2">
      {open && button('LEFT', texts.action.left)}
      {open && button('REMOVED', texts.action.removed)}
      {canUndo && button('UNDO', texts.action.undo)}

      {(asked === 'LEFT' || asked === 'REMOVED') && ending.groups.length === 0 && (
        <EndDialog
          kind={asked}
          name={subject}
          today={today}
          startedOn={startedOn}
          pending={ending.pending}
          error={ending.error}
          onConfirm={ending.submit}
          onClose={close}
        />
      )}
      <ConfirmDialog
        open={asked === 'UNDO' && undo.groups.length === 0}
        title={texts.action.undo}
        description={texts.pages.undoSubjectText}
        pending={undo.pending}
        error={undo.error?.text}
        onConfirm={() => undoes && undo.submit({ undoes })}
        onClose={close}
      />
      <WarningDialog
        groups={changes.groups}
        pending={changes.pending}
        onConfirm={changes.confirm}
        onBack={() => {
          changes.back()
          close()
        }}
      />
    </div>
  )
}
