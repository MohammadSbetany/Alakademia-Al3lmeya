'use client'

import { useState, type FormEvent } from 'react'
import { changePassMarkAction } from '@/app/actions/grades'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { messages } from '@/lib/i18n'

const texts = messages.grades

/** 5.8, 5.9: the pass mark of one academic year. `seen` is what the page shows, so an old page is noticed */
export function PassMarkForm({ academicYearId, passMark }: { academicYearId: string; passMark: number }) {
  const [value, setValue] = useState(String(passMark))
  const [saved, setSaved] = useState(false)
  const change = useChange<{ passMark: string }, null>(
    (input) => changePassMarkAction({ ...input, academicYearId, seen: passMark }),
    () => setSaved(true)
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    setSaved(false)
    change.submit({ passMark: value })
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-4">
      <Input
        label={texts.passMark}
        inputMode="numeric"
        dir="ltr"
        autoComplete="off"
        maxLength={10}
        value={value}
        onChange={(event) => {
          setSaved(false)
          setValue(event.target.value)
        }}
        error={change.error?.field ? change.error.text : undefined}
        className="max-w-50 text-end"
      />
      <ErrorMessage>{change.error?.field ? undefined : change.error?.text}</ErrorMessage>
      <Button type="submit" pending={change.pending}>
        {texts.savePassMark}
      </Button>
      <p role="status" className="font-bold text-primary">
        {saved && messages.academics.new.saved}
      </p>
      <WarningDialog groups={change.groups} pending={change.pending} onConfirm={change.confirm} onBack={change.back} />
    </form>
  )
}
