'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { saveAdminGradeAction } from '@/app/actions/grades'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Input } from '@/components/ui/Input'
import { ACTIVITIES, readNumber } from '@/lib/grades'
import { fillText, messages } from '@/lib/i18n'

const texts = messages.grades

type Props = {
  enrollmentId: string
  /** `entry` and `result` go back unchanged, so an old page or a newer exam result is noticed (15.8, 7.5) */
  part: { key: string; name: string; percentage: string; entered: boolean; entry: string; result: string | null }
  /** What counts now, for the dialogs */
  children: ReactNode
}

/** 3.5, 3.6: enters or removes the grade of one part. Both work also after the release (7.1) */
export function PartActions({ enrollmentId, part, children }: Props) {
  const [asked, setAsked] = useState<'ENTER' | 'REMOVE' | null>(null)
  const [value, setValue] = useState('')
  const [isWrong, setIsWrong] = useState(false)
  // After a removal its button is gone, and the keyboard goes to the other one and not to the start of the page
  const enterButton = useRef<HTMLButtonElement>(null)
  const removed = useRef(false)
  useEffect(() => {
    if (part.entered || !removed.current) return
    removed.current = false
    enterButton.current?.focus()
  }, [part.entered])
  const change = useChange<{ value: string }, null>(
    ({ value, confirmed }) =>
      saveAdminGradeAction({ enrollmentId, part: part.key, seen: part.entry, seenResult: part.result, value, confirmed }),
    () => {
      removed.current = asked === 'REMOVE'
      setAsked(null)
    }
  )
  const { error } = change
  const isActivities = part.key === ACTIVITIES
  const names = {
    ENTER: isActivities ? texts.enterGrade : texts.enterAdminGrade,
    REMOVE: isActivities ? texts.removeGrade : texts.removeAdminGrade,
  }

  function ask(kind: 'ENTER' | 'REMOVE') {
    change.back()
    setValue('')
    setIsWrong(false)
    setAsked(kind)
  }
  function close() {
    change.back()
    setAsked(null)
  }
  function save() {
    // An empty value would remove the grade, and that has its own button
    if (readNumber(value, part.percentage)) change.submit({ value })
    else setIsWrong(true)
  }
  const button = (kind: 'ENTER' | 'REMOVE') => (
    <Button ref={kind === 'ENTER' ? enterButton : undefined} variant="secondary" aria-label={fillText(texts.actionFor, { action: names[kind], part: part.name })} onClick={() => ask(kind)}>
      {names[kind]}
    </Button>
  )
  const about = (
    <div className="flex flex-col gap-1">
      <p className="font-bold">{part.name}</p>
      {children}
    </div>
  )
  const isAsking = change.groups.length === 0

  return (
    <div className="flex flex-wrap gap-3">
      {button('ENTER')}
      {part.entered && button('REMOVE')}
      <ConfirmDialog
        open={isAsking && asked === 'ENTER'}
        title={names.ENTER}
        description={about}
        confirmLabel={messages.ui.save}
        pending={change.pending}
        error={error?.field ? undefined : error?.text}
        onConfirm={save}
        onClose={close}
      >
        <Input
          label={fillText(texts.outOf, { grade: texts.newGrade, max: part.percentage })}
          inputMode="decimal"
          dir="ltr"
          autoComplete="off"
          maxLength={10}
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            setIsWrong(false)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !change.pending) save()
          }}
          error={isWrong || error?.field ? fillText(texts.valueInvalid, { max: part.percentage }) : undefined}
          className="text-end"
        />
      </ConfirmDialog>
      <ConfirmDialog
        open={isAsking && asked === 'REMOVE'}
        title={names.REMOVE}
        description={about}
        confirmLabel={names.REMOVE}
        danger
        pending={change.pending}
        error={error?.text}
        onConfirm={() => change.submit({ value: '' })}
        onClose={close}
      />
      <WarningDialog groups={change.groups} pending={change.pending} onConfirm={change.confirm} onBack={change.back} />
    </div>
  )
}
