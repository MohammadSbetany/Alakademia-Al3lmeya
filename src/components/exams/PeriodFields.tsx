'use client'

import { Input } from '@/components/ui/Input'
import { messages } from '@/lib/i18n'

const labels = messages.examsNew

/** As the fields show a moment: the clock in Hebron, and empty without a date */
export type Moment = { day: string; time: string }
export type Period = { start: Moment; end: Moment }

type Props = {
  value: Period
  onChange: (changed: Partial<Period>) => void
  /** Its `field` is "start" or "end" when it belongs to one of them */
  error: { field?: string; text: string } | null
}

/** A start and an end, each with a date and a time in two fields (9.1) */
export function PeriodFields({ value, onChange, error }: Props) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {(['start', 'end'] as const).map((key) => (
        <fieldset key={key} className="grid min-w-0 grid-cols-1 gap-3 min-[24rem]:grid-cols-2">
          <legend className="mb-1 font-bold">{labels[key]}</legend>
          <Input
            label={labels.day}
            aria-label={`${labels.day}: ${labels[key]}`}
            type="date"
            dir="ltr"
            value={value[key].day}
            onChange={(event) => onChange({ [key]: { ...value[key], day: event.target.value } })}
            error={error?.field === key ? error.text : undefined}
          />
          <Input
            label={labels.time}
            aria-label={`${labels.time}: ${labels[key]}`}
            type="time"
            dir="ltr"
            value={value[key].time}
            onChange={(event) => onChange({ [key]: { ...value[key], time: event.target.value } })}
          />
        </fieldset>
      ))}
    </div>
  )
}
