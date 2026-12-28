'use client'

import { useState, type FormEvent } from 'react'
import { createAcademicYearAction, updateAcademicYearAction } from '@/app/actions/academic-years'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { useFocusMistake } from '@/components/ui/use-focus-mistake'
import type { YearDates } from '@/lib/academics'
import { messages } from '@/lib/i18n'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics
// The server accepts the same range
const FIRST_DAY = '2000-01-01'
const LAST_DAY = '2100-12-31'

const GROUPS = [
  { title: texts.pages.year, start: 'startDate', end: 'endDate' },
  { title: texts.semester.FIRST, start: 'semester1Start', end: 'semester1End' },
  { title: texts.semester.SECOND, start: 'semester2Start', end: 'semester2End' },
] as const
const FIELDS = GROUPS.flatMap(({ start, end }) => [start, end])

/** The start of semester 1 and the end of semester 2 follow the dates of the year until admin changes them (2.3) */
const FOLLOWS = { startDate: 'semester1Start', endDate: 'semester2End' } as const

/** With an `id` it changes that year. Without one it makes a new year, and the site goes to its page */
export function AcademicYearForm({ id, initial }: { id?: string; initial: Partial<YearDates> }) {
  const shown = Object.fromEntries(FIELDS.map((f) => [f, initial[f] ?? ''])) as YearDates
  const [dates, setDates] = useState(shown)
  const [mistakes, setMistakes] = useState<Partial<Record<keyof YearDates, string>>>({})
  const [saved, setSaved] = useState(false)
  const change = useChange<YearDates, unknown>(
    ({ confirmed, ...input }) =>
      id ? updateAcademicYearAction({ ...input, id, shown, confirmed }) : createAcademicYearAction(input),
    () => setSaved(true)
  )

  const [tries, setTries] = useState(0)
  const form = useFocusMistake(tries, change.error)

  function set(field: keyof YearDates, value: string) {
    setSaved(false)
    // The note on a field goes away when the field is changed
    setMistakes((now) => ({ ...now, [field]: undefined }))
    setDates((now) => {
      const follower = FOLLOWS[field as keyof typeof FOLLOWS]
      const follows = !id && follower && now[follower] === now[field]
      return { ...now, [field]: value, ...(follows && { [follower]: value }) }
    })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const found = Object.fromEntries(
      FIELDS.flatMap<[keyof YearDates, string]>((field) => {
        if (!dates[field]) return [[field, messages.ui.fieldRequired]]
        const outside = dates[field] < FIRST_DAY || dates[field] > LAST_DAY
        return outside ? [[field, messages.ui.dateInvalid]] : []
      })
    )
    setMistakes(found)
    setTries(tries + 1)
    setSaved(false)
    if (Object.keys(found).length === 0) change.submit(dates)
  }

  const errorOf = (field: keyof YearDates) =>
    mistakes[field] ?? (change.error?.field === field ? change.error.text : undefined)

  return (
    <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-5">
      {GROUPS.map(({ title, start, end }) => (
        <fieldset key={start} className="flex flex-col gap-2">
          <legend className="text-lg font-bold">{title}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {[start, end].map((field) => (
              <Input
                key={field}
                type="date"
                name={field}
                label={field === start ? texts.new.startDate : texts.new.endDate}
                required
                min={FIRST_DAY}
                max={LAST_DAY}
                value={dates[field]}
                onChange={(event) => set(field, event.target.value)}
                error={errorOf(field)}
              />
            ))}
          </div>
        </fieldset>
      ))}
      <ErrorMessage>{change.error && !change.error.field ? change.error.text : undefined}</ErrorMessage>
      <Button type="submit" pending={change.pending} className="sm:self-start">
        {id ? messages.ui.save : texts.pages.createYear}
      </Button>
      <p role="status" className="font-bold text-primary">
        {saved && texts.new.saved}
      </p>
      <WarningDialog groups={change.groups} pending={change.pending} onConfirm={change.confirm} onBack={change.back} />
    </form>
  )
}
