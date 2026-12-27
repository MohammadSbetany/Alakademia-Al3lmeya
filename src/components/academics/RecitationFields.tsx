import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import type { Recitation } from '@/lib/academics'
import { messages } from '@/lib/i18n'

const texts = messages.academics

/** The result of the form before admin or the teacher chooses one (16.1) */
export type Values = { result: Recitation['result'] | null; recitedOn: string }

type Props = {
  value: Values
  onChange: (value: Values) => void
  today: string
  resultError?: string
  dateError?: string
}

export function RecitationFields({ value, onChange, today, resultError, dateError }: Props) {
  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="font-bold">{texts.pages.recitationResult}</legend>
        {(['PASSED', 'NOT_PASSED'] as const).map((result) => (
          <label
            key={result}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-field-border bg-surface px-3 has-checked:border-primary has-checked:bg-tint"
          >
            <input
              type="radio"
              name="result"
              className="size-5 shrink-0 accent-primary"
              checked={value.result === result}
              onChange={() => onChange({ ...value, result })}
            />
            {texts.recitation[result]}
          </label>
        ))}
        <ErrorMessage>{resultError}</ErrorMessage>
      </fieldset>
      <Input
        type="date"
        label={texts.pages.recitationDate}
        max={today}
        value={value.recitedOn}
        onChange={(event) => onChange({ ...value, recitedOn: event.target.value })}
        error={dateError}
      />
    </>
  )
}
