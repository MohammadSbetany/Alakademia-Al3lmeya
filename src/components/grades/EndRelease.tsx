'use client'

import { endReleaseAction } from '@/app/actions/grades'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { messages } from '@/lib/i18n'

/** 6.10. The end of a final grade always has a warning (W51), so its dialog is the confirmation */
export function EndRelease({ enrollmentId }: { enrollmentId: string }) {
  const change = useChange<{ enrollmentIds: string[] }, null>(endReleaseAction)
  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="danger" pending={change.pending} onClick={() => change.submit({ enrollmentIds: [enrollmentId] })}>
        {messages.grades.endRelease}
      </Button>
      <ErrorMessage>{change.error?.text}</ErrorMessage>
      <WarningDialog groups={change.groups} pending={change.pending} onConfirm={change.confirm} onBack={change.back} />
    </div>
  )
}
