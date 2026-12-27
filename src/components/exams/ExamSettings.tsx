'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { updateExamAction } from '@/app/actions/exams'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { messages } from '@/lib/i18n'

const texts = messages.exams
const labels = messages.examsNew

type Moment = { day: string; time: string }
/** As the fields show them: the clock in Hebron, and empty without a date */
export type SettingsValues = {
  /** Null for the midterm and the final */
  name: string | null
  start: Moment
  end: Moment
  duration: string
  shuffleQuestions: boolean
  shuffleOptions: boolean
}

type Form = { base: SettingsValues; values: SettingsValues }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The page shows newer values, after a change of the questions for example. A field that the user changed keeps what
 * was typed and what was shown before, so the server notices when somebody else changed it too (8.12)
 */
function rebase({ base, values }: Form, saved: SettingsValues): Form {
  const next: Form = { base: { ...saved }, values: { ...saved } }
  for (const key of Object.keys(saved) as (keyof SettingsValues)[]) {
    if (same(values[key], base[key]) || same(values[key], saved[key])) continue
    Object.assign(next.base, { [key]: base[key] })
    Object.assign(next.values, { [key]: values[key] })
  }
  return next
}

type Props = {
  examId: string
  saved: SettingsValues
  /** 9.2: a teacher sets the dates only of a demo exam */
  datesEditable: boolean
}

export function ExamSettings({ examId, saved, datesEditable }: Props) {
  const [form, setForm] = useState<Form>({ base: saved, values: saved })
  const [shown, setShown] = useState(JSON.stringify(saved))
  const [done, setDone] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const change = useChange<{ examId: string; seen: SettingsValues; wanted: SettingsValues }, null>(updateExamAction, () =>
    setDone(true)
  )
  const { error } = change

  if (shown !== JSON.stringify(saved)) {
    setShown(JSON.stringify(saved))
    setForm(rebase(form, saved))
  }

  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus()
  }, [error])

  const { values } = form
  const set = (changed: Partial<SettingsValues>) => {
    setDone(false)
    setForm({ ...form, values: { ...values, ...changed } })
  }
  const errorOf = (field: string) => (error?.field === field ? error.text : undefined)

  function submit(event: FormEvent) {
    event.preventDefault()
    setDone(false)
    change.submit({ examId, seen: form.base, wanted: values })
  }

  const moment = (key: 'start' | 'end') => (
    <fieldset className="grid min-w-0 grid-cols-1 gap-3 min-[24rem]:grid-cols-2">
      <legend className="mb-1 font-bold">{labels[key]}</legend>
      <Input
        label={labels.day}
        aria-label={`${labels.day}: ${labels[key]}`}
        type="date"
        dir="ltr"
        value={values[key].day}
        onChange={(event) => set({ [key]: { ...values[key], day: event.target.value } })}
        error={errorOf(key)}
      />
      <Input
        label={labels.time}
        aria-label={`${labels.time}: ${labels[key]}`}
        type="time"
        dir="ltr"
        value={values[key].time}
        onChange={(event) => set({ [key]: { ...values[key], time: event.target.value } })}
      />
    </fieldset>
  )

  const box = (key: 'shuffleQuestions' | 'shuffleOptions') => (
    <label className="flex min-h-11 items-center gap-2">
      <input
        type="checkbox"
        checked={values[key]}
        onChange={(event) => set({ [key]: event.target.checked })}
        className="size-5 accent-primary"
      />
      {texts[key]}
    </label>
  )

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
      {values.name !== null && (
        <Input
          label={labels.name}
          required
          maxLength={100}
          value={values.name}
          onChange={(event) => set({ name: event.target.value })}
          error={errorOf('name')}
        />
      )}
      {datesEditable && (
        <div className="grid gap-4 sm:grid-cols-2">
          {moment('start')}
          {moment('end')}
        </div>
      )}
      <Input
        label={labels.duration}
        inputMode="numeric"
        dir="ltr"
        maxLength={10}
        value={values.duration}
        onChange={(event) => set({ duration: event.target.value })}
        error={errorOf('duration')}
        className="text-end sm:max-w-40"
      />
      <div>
        {box('shuffleQuestions')}
        {box('shuffleOptions')}
      </div>
      <ErrorMessage>{error?.field ? undefined : error?.text}</ErrorMessage>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" pending={change.pending}>
          {messages.ui.save}
        </Button>
        <p role="status" className="font-bold">
          {done ? labels.saved : ''}
        </p>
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
