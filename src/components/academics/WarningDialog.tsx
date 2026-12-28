'use client'

import type { ReactNode } from 'react'
import { GradeChanges } from '@/components/grades/GradeChanges'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import type { Warning, WarningGroup } from '@/lib/academics'
import { messages, warningDates, warningText } from '@/lib/i18n'

type Props = {
  groups: WarningGroup[]
  pending: boolean
  onConfirm: () => void
  onBack: () => void
  /** A teacher sees the warnings, but only admin can go on */
  adminOnly?: boolean
  /** For an action on several students who can be left out of it */
  onDrop?: (studentId: string) => void
  /** Something else that admin can do first about the warnings of one student, for example a link */
  extra?: (group: WarningGroup) => ReactNode
  /** Below the warnings, what they are about */
  details?: ReactNode
  /** The name of the action, when "continue" does not say enough */
  confirmLabel?: string
}

/** Every warning of one action, in one dialog with one confirmation */
export function WarningDialog({
  groups, pending, onConfirm, onBack, adminOnly = false, onDrop, extra, details, confirmLabel = messages.warning.continue,
}: Props) {
  if (groups.length === 0) return null

  return (
    <ConfirmDialog
      open
      title={messages.warning.title}
      confirmLabel={confirmLabel}
      pending={pending}
      onConfirm={adminOnly ? undefined : onConfirm}
      onClose={onBack}
      description={
        <div className="flex flex-col gap-3">
          {groups.map(({ student, warnings, fingerprint }) => (
            <div key={fingerprint} className="flex flex-col gap-1">
              {student && <h3 className="font-bold">{student.name}</h3>}
              <ul className="flex flex-col gap-1">
                {warnings.map((warning, index) => (
                  <WarningLine key={index} warning={warning} />
                ))}
              </ul>
              {extra?.({ student, warnings, fingerprint })}
              {student && onDrop && !adminOnly && (
                <div>
                  <Button
                    variant="secondary"
                    disabled={pending}
                    aria-label={`${messages.academics.new.takeOut}: ${student.name}`}
                    onClick={() => onDrop(student.id)}
                  >
                    {messages.academics.new.takeOut}
                  </Button>
                </div>
              )}
            </div>
          ))}
          {details}
          {/* Last, because the list can be long and no warning may hide below it */}
          <GradeChanges changes={groups.flatMap(({ warnings }) => warnings.flatMap((w) => (w.code === 'W49' ? w.params.students : [])))} />
        </div>
      }
    >
      <p className="font-bold">{adminOnly ? messages.warning.adminOnly : messages.warning.question}</p>
    </ConfirmDialog>
  )
}

/** One warning with what belongs to it. Also in the reasons of a stopped move */
export function WarningLine({ warning }: { warning: Warning }) {
  const dates = warningDates(warning)
  return (
    <li>
      {warningText(warning)}
      {/* The lectures that the warning is about */}
      {dates.length > 0 && (
        <ul className="text-muted">
          {dates.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}
      {/* The subjects that the student would have */}
      {warning.code === 'W1' && <span className="block text-muted">{warning.params.subjects.join(messages.ui.listSeparator)}</span>}
    </li>
  )
}
