'use client'

import { useState, type FormEvent } from 'react'
import { setNextClassAction } from '@/app/actions/classes'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Select } from '@/components/ui/Select'
import type { ClassSummary } from '@/lib/academics'
import { messages } from '@/lib/i18n'
import { classText } from './ClassName'
import { useChange } from './use-change'

const texts = messages.academics

type Props = {
  classId: string
  /** Only the classes that fit: the next study year, in a later academic year */
  nextClasses: ClassSummary[]
  nextClassId: string | null
}

/** Where the students who pass go */
export function NextClassForm({ classId, nextClasses, nextClassId }: Props) {
  const [value, setValue] = useState(nextClassId ?? '')
  const [saved, setSaved] = useState(false)
  // Not the prop: another action of the page can refresh it, and the field would still have the old value
  const [shown, setShown] = useState(nextClassId)
  const change = useChange<{ id: string; nextClassId: string | null }, null>(
    async ({ id, nextClassId }) => {
      const outcome = await setNextClassAction({ id, nextClassId, shown })
      if (outcome.success) setShown(nextClassId)
      return outcome
    },
    () => setSaved(true)
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    setSaved(false)
    change.submit({ id: classId, nextClassId: value || null })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Select
        label={texts.action.nextClass}
        options={[
          { value: '', label: texts.pages.noNextClass },
          ...nextClasses.map((next) => ({ value: next.id, label: classText(next) })),
        ]}
        value={value}
        onChange={(event) => {
          setValue(event.target.value)
          setSaved(false)
        }}
      />
      {nextClasses.length === 0 && <EmptyNote plain text={texts.note.noFittingClass} hint={messages.emptyHint.nextClass} />}
      <ErrorMessage>{change.error?.text}</ErrorMessage>
      <div>
        <Button type="submit" pending={change.pending}>
          {messages.ui.save}
        </Button>
      </div>
      <p role="status" className="font-bold text-primary">
        {saved && texts.new.saved}
      </p>
    </form>
  )
}
