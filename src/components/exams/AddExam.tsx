'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { createExamAction } from '@/app/actions/exams'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { newId } from '@/components/ui/new-id'
import { useFocusBack } from '@/components/ui/use-focus-back'
import { messages } from '@/lib/i18n'

const texts = messages.exams
const labels = messages.examsNew

type Type = 'ADDITIONAL' | 'DEMO'
type NewExam = { id: string; offeringId: string; name: string; type: Type; percentage: string | null }

/** 7.2 and 7.3: for the page of an offering. A teacher adds only demo exams */
export function AddExam({ area, offeringId }: { area: 'admin' | 'teacher'; offeringId: string }) {
  /** The open form. Its ID makes a request that is sent twice add one exam (AS 20.9) */
  const [open, setOpen] = useState<{ type: Type; id: string } | null>(null)
  /** The button of the last form, so the keyboard goes back to it */
  const [last, setLast] = useState<Type | null>(null)
  const { ref, back } = useFocusBack(open !== null)
  const [name, setName] = useState('')
  const [percentage, setPercentage] = useState('')
  const router = useRouter()
  const change = useChange<NewExam, { id: string }>(
    ({ id, offeringId, name, type, percentage, confirmed }) => createExamAction({ id, offeringId, name, type, percentage, confirmed }),
    ({ id }) => router.push(`/${area}/exams/${id}`)
  )
  const { error } = change

  function show(type: Type) {
    change.back()
    setName('')
    setPercentage('')
    setOpen({ type, id: newId() })
    setLast(type)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!open) return
    change.submit({ ...open, offeringId, name, percentage: open.type === 'DEMO' ? null : percentage })
  }

  if (!open) {
    return (
      <div className="flex flex-wrap gap-3">
        {area === 'admin' && <Button ref={last === 'ADDITIONAL' ? ref : undefined} onClick={() => show('ADDITIONAL')}>{texts.action.add}</Button>}
        <Button ref={last === 'DEMO' ? ref : undefined} variant="secondary" onClick={() => show('DEMO')}>
          {texts.action.addDemo}
        </Button>
      </div>
    )
  }

  const title = open.type === 'DEMO' ? texts.action.addDemo : texts.action.add
  return (
    <form onSubmit={submit} noValidate aria-label={title} className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
      <h3 className="text-lg font-bold">{title}</h3>
      <Input
        label={labels.name}
        required
        maxLength={100}
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={error?.field === 'name' ? error.text : undefined}
      />
      {open.type === 'ADDITIONAL' && (
        <Input
          label={labels.percentage}
          required
          inputMode="decimal"
          dir="ltr"
          maxLength={20}
          value={percentage}
          onChange={(event) => setPercentage(event.target.value)}
          error={error?.field === 'percentage' ? error.text : undefined}
          className="text-end"
        />
      )}
      <ErrorMessage>{error?.field ? undefined : error?.text}</ErrorMessage>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" pending={change.pending}>
          {messages.ui.save}
        </Button>
        <Button
          variant="secondary"
          disabled={change.pending}
          onClick={() => {
            back()
            setOpen(null)
          }}
        >
          {messages.ui.cancel}
        </Button>
      </div>
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        adminOnly={change.adminOnly}
        onConfirm={change.confirm}
        onBack={change.back}
      />
    </form>
  )
}
