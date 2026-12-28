'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { createLecturesAction, updateLecturesAction } from '@/app/actions/lectures'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { useFocusMistake } from '@/components/ui/use-focus-mistake'
import { messages } from '@/lib/i18n'
import type { ShownLecture } from '@/lib/lectures'

const texts = messages.lectures

type Values = { day: string; start: string; end: string }
/** A new lecture of an offering, or the one that is changed */
type Props = { offeringId: string } | { lecture: ShownLecture }

/** Only the date and the two times (2.1) */
export function LectureForm(props: Props) {
  const router = useRouter()
  const lecture = 'lecture' in props ? props.lecture : null
  const [values, setValues] = useState<Values>(
    lecture ? { day: lecture.day, start: lecture.start, end: lecture.end } : { day: '', start: '', end: '' }
  )
  const [done, setDone] = useState(false)
  const change = useChange<Values, { ids: string[] } | null>(
    ({ day, start, end, confirmed }) =>
      'offeringId' in props
        ? createLecturesAction({ offeringId: props.offeringId, lectures: [{ day, start, end }], confirmed })
        : updateLecturesAction({ lectures: [props.lecture], day, start, end, confirmed }),
    (data) => {
      setDone(true)
      router.push(`/admin/lectures/${data ? data.ids[0] : lecture!.id}`)
    }
  )

  const form = useFocusMistake(change.error)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!done) change.submit(values)
  }

  const errorOf = (field: keyof Values) => (change.error?.field === field ? change.error.text : undefined)
  const field = (name: keyof Values, label: string, type: 'date' | 'time') => (
    <Input
      label={label}
      name={name}
      type={type}
      dir="ltr"
      required
      value={values[name]}
      onChange={(event) => setValues((now) => ({ ...now, [name]: event.target.value }))}
      error={errorOf(name)}
    />
  )

  return (
    <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
      {field('day', texts.new.date, 'date')}
      {field('start', texts.new.start, 'time')}
      {field('end', texts.new.end, 'time')}
      <ErrorMessage>
        {change.error && !['day', 'start', 'end'].includes(change.error.field ?? '') ? change.error.text : undefined}
      </ErrorMessage>
      <Button type="submit" pending={change.pending || done} className="sm:self-start">
        {lecture ? messages.ui.save : texts.action.add}
      </Button>
      <WarningDialog groups={change.groups} pending={change.pending} onConfirm={change.confirm} onBack={change.back} />
    </form>
  )
}
