'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { changePercentagesAction } from '@/app/actions/grades'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { useLeaveGuard } from '@/components/bulk-save/use-leave-guard'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { pressButton } from '@/components/ui/press-button'
import { ACTIVITIES, decimal, equal, hundredths, readNumber, sum, whole } from '@/lib/grades'
import { messages } from '@/lib/i18n'
import { TotalText } from './TotalText'

const texts = messages.grades

type Shares = { activities: string; exams: Record<string, string> }
type Props = { offeringId: string; parts: { key: string; name: string; percentage: string }[] }

const toShares = (values: Record<string, string>): Shares => {
  const { [ACTIVITIES]: activities, ...exams } = values
  return { activities, exams }
}

/** 2.2: one field for each exam and the activities, with the total while admin types. Not a <form>, so saving never asks about leaving */
export function PercentagesForm({ offeringId, parts }: Props) {
  const router = useRouter()
  const [shown] = useState(() => Object.fromEntries(parts.map((part) => [part.key, part.percentage])))
  const [values, setValues] = useState(shown)
  /** The fields that say what is wrong: those that the user left, and all after a try to save */
  const [checked, setChecked] = useState<string[]>([])
  const [tries, setTries] = useState(0)
  const fields = useRef<HTMLDivElement>(null)
  const change = useChange<{ offeringId: string; seen: Shares; wanted: Shares }, null>(changePercentagesAction, () =>
    router.push(`/admin/offerings/${offeringId}`)
  )
  const { error } = change
  useLeaveGuard(parts.some(({ key }) => values[key] !== shown[key]))
  useEffect(() => {
    fields.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus()
  }, [tries, error])

  const numbers = parts.map(({ key }) => readNumber(values[key], '100'))
  const total = sum(numbers.flatMap((value) => (value ? [decimal(value)] : [])))
  const isFull = equal(total, whole(100))

  function submit() {
    setChecked(parts.map(({ key }) => key))
    setTries(tries + 1)
    if (numbers.every((value) => value)) change.submit({ offeringId, seen: toShares(shown), wanted: toShares(values) })
  }

  return (
    <div
      ref={fields}
      className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4"
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement && !change.pending) submit()
      }}
    >
      {parts.map(({ key, name }, index) => {
        const isWrong = (checked.includes(key) && !numbers[index]) || error?.field === key
        return (
          <Input
            key={key}
            label={`${name} (%)`}
            hint={numbers[index] === '0' ? texts.notCounted : undefined}
            inputMode="decimal"
            dir="ltr"
            autoComplete="off"
            maxLength={10}
            value={values[key]}
            onChange={(event) => setValues({ ...values, [key]: event.target.value })}
            onBlur={() => setChecked((now) => (now.includes(key) ? now : [...now, key]))}
            error={isWrong ? texts.percentageInvalid : undefined}
            className="text-end sm:max-w-40"
          />
        )
      })}
      <p role="status" className="border-t border-line pt-3 font-bold">
        <TotalText total={hundredths(total)} isFull={isFull} />
      </p>
      <ErrorMessage>{error?.field ? undefined : error?.text}</ErrorMessage>
      <div>
        <Button pending={change.pending} {...pressButton(submit)}>
          {messages.ui.save}
        </Button>
      </div>
      <WarningDialog groups={change.groups} pending={change.pending} onConfirm={change.confirm} onBack={change.back} />
    </div>
  )
}
