'use client'

import { useRef, useState, type FormEvent } from 'react'
import { recordRecitationAction } from '@/app/actions/recitations'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { newId } from '@/components/ui/new-id'
import { useFocusMistake } from '@/components/ui/use-focus-mistake'
import { messages } from '@/lib/i18n'
import { RecitationFields, type Values } from './RecitationFields'
import { useChange } from './use-change'

const texts = messages.academics

type Props = {
  studentId: string
  today: string
  /** A teacher records nothing after a pass (16.9). The message of a result just saved stays */
  closed?: boolean
}

/** A new session of the year 3 recitation, for admin and teachers */
export function RecitationForm({ studentId, today, closed = false }: Props) {
  const empty: Values = { result: null, recitedOn: today }
  const [values, setValues] = useState(empty)
  const [missing, setMissing] = useState<{ result?: boolean; date?: boolean }>({})
  const [saved, setSaved] = useState(false)
  // 20.9: one ID for each new entry, so the same one sent twice is saved once
  const entry = useRef<string | null>(null)
  const change = useChange<{ id: string; studentId: string } & Values, null>(
    // The operation has no warnings, and its schema takes no other field
    ({ id, studentId, result, recitedOn }) => recordRecitationAction({ id, studentId, result, recitedOn }),
    () => {
      entry.current = null
      setValues(empty)
      setSaved(true)
    }
  )
  const [tries, setTries] = useState(0)
  const form = useFocusMistake(tries, change.error)

  function submit(event: FormEvent) {
    event.preventDefault()
    const wrong = { result: !values.result, date: !values.recitedOn }
    setMissing(wrong)
    setTries(tries + 1)
    if (wrong.result || wrong.date) return
    entry.current ??= newId()
    change.submit({ ...values, id: entry.current, studentId })
  }

  const fieldError = (field: string) => (change.error?.field === field ? change.error.text : undefined)

  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="font-bold text-primary empty:-mb-3">
        {saved && texts.new.saved}
      </p>
      {!closed && (
        <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-3">
          <RecitationFields
            value={values}
            onChange={(next) => {
              setValues(next)
              setMissing({})
              setSaved(false)
              change.back()
            }}
            today={today}
            resultError={missing.result ? texts.recitationResultRequired : fieldError('result')}
            dateError={missing.date ? messages.ui.fieldRequired : fieldError('recitedOn')}
          />
          <ErrorMessage>{change.error?.field ? undefined : change.error?.text}</ErrorMessage>
          <Button type="submit" pending={change.pending} className="sm:self-start">
            {texts.pages.recordRecitation}
          </Button>
        </form>
      )}
    </div>
  )
}
