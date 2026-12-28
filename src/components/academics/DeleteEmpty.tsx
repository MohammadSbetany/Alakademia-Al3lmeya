'use client'

import { useState } from 'react'
import { deleteAcademicYearAction } from '@/app/actions/academic-years'
import { deleteClassAction } from '@/app/actions/classes'
import { deleteSubjectAction } from '@/app/actions/subjects'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { fillText, messages } from '@/lib/i18n'
import { useChange } from './use-change'

const texts = messages.academics.delete
const ACTIONS = { class: deleteClassAction, subject: deleteSubjectAction, year: deleteAcademicYearAction }

type Props = {
  kind: keyof typeof ACTIONS
  id: string
  name: string
  /** The values that the page shows. With other ones the server deletes nothing */
  shown: object
}

/** Only for something that nothing belongs to: the page checks it, and the server checks it again (Requirement 22) */
export function DeleteEmpty({ kind, id, name, shown }: Props) {
  const [asked, setAsked] = useState(false)
  const change = useChange<{ id: string; shown: object }, null>(
    ({ id, shown }) => ACTIONS[kind]({ id, shown }),
    () => {
      setAsked(false)
      announceSaved()
    }
  )
  const action = texts[kind].action

  return (
    <>
      <Button
        variant="secondary"
        className="sm:self-start"
        aria-label={`${action}: ${name}`}
        onClick={() => {
          change.back()
          setAsked(true)
        }}
      >
        {action}
      </Button>
      <ConfirmDialog
        open={asked}
        title={fillText(texts[kind].title, { name })}
        description={texts[kind].text}
        confirmLabel={action}
        danger
        pending={change.pending}
        error={change.error?.text}
        onConfirm={() => change.submit({ id, shown })}
        onClose={() => setAsked(false)}
      />
    </>
  )
}
