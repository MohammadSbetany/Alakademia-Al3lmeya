'use client'

import { useState } from 'react'
import { changeCountedYearAction, endEnrollmentAction, undoEnrollmentAction } from '@/app/actions/student-record'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Select } from '@/components/ui/Select'
import type { RecordEnrollment } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import { EndDialog, type Ending } from './EndDialog'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics

type Props = { studentId: string; enrollment: RecordEnrollment; startedOn: string; today: string }
type StudyYear = RecordEnrollment['countedStudyYear']
type Asked = 'LEFT' | 'REMOVED' | 'UNDO' | 'YEAR'

/** The actions for one subject. Only what is possible is shown */
export function EnrollmentActions({ studentId, enrollment, startedOn, today }: Props) {
  const { id, subject, undoes, canUndo, countedStudyYear } = enrollment
  const [asked, setAsked] = useState<Asked | null>(null)
  const [year, setYear] = useState(countedStudyYear)
  const close = () => setAsked(null)
  const done = () => {
    close()
    announceSaved()
  }
  const ending = useChange<Ending, null>(
    (input) => endEnrollmentAction({ ...input, enrollmentId: id }),
    done
  )
  const undo = useChange<{ undoes: string }, null>(
    (input) => undoEnrollmentAction({ ...input, enrollmentId: id }),
    done
  )
  const counted = useChange<{ countedStudyYear: StudyYear; was: StudyYear }, null>(
    (input) => changeCountedYearAction({ ...input, enrollmentId: id }),
    done
  )
  const open = enrollment.ended === null

  const button = (next: Asked, action: string) => (
    <Button
      variant="secondary"
      aria-label={fillText(texts.pages.actionsFor, { action, name: subject })}
      onClick={() => {
        ending.back()
        undo.back()
        counted.back()
        setYear(countedStudyYear)
        setAsked(next)
      }}
    >
      {action}
    </Button>
  )
  const changes = asked === 'UNDO' ? undo : asked === 'YEAR' ? counted : ending

  return (
    <div className="flex flex-wrap gap-2">
      {open && button('LEFT', texts.action.left)}
      {open && button('REMOVED', texts.action.removed)}
      {canUndo && button('UNDO', texts.action.undo)}
      {open && (
        <ButtonLink
          href={`/admin/students/${studentId}/subjects/add?replace=${id}`}
          variant="secondary"
          label={fillText(texts.pages.actionsFor, { action: texts.new.replaceSubject, name: subject })}
        >
          {texts.new.replaceSubject}
        </ButtonLink>
      )}
      {/* 10.6: every enrollment, also an ended one */}
      {button('YEAR', texts.pages.changeYear)}

      <ConfirmDialog
        open={asked === 'YEAR' && counted.groups.length === 0}
        title={texts.pages.changeYear}
        description={subject}
        confirmLabel={messages.ui.save}
        pending={counted.pending}
        error={counted.error?.text}
        onConfirm={() => counted.submit({ countedStudyYear: year, was: countedStudyYear })}
        onClose={close}
      >
        <Select
          label={texts.new.countedYear}
          options={([1, 2, 3, 4] as const).map((n) => ({ value: String(n), label: texts.studyYear[n] }))}
          value={String(year)}
          onChange={(event) => setYear(Number(event.target.value) as StudyYear)}
        />
      </ConfirmDialog>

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
        description={`${subject}: ${texts.pages.undoSubjectText}`}
        confirmLabel={texts.pages.undoLast}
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
