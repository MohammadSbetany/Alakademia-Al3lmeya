'use client'

import { useId, useState, type FormEvent } from 'react'
import { setRequiredHizbAction } from '@/app/actions/semester-recitations'
import { useChange } from '@/components/academics/use-change'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import type { Semester } from '@/generated/prisma/enums'
import type { StudyYear } from '@/lib/academics/state'
import { messages } from '@/lib/i18n'
import { convertArabicDigits } from '@/lib/security/normalize'

const texts = messages.semesterRecitation

type Props = { studyYear: StudyYear; semester: Semester; numbers: number[] }

/** Numbers with commas or spaces between them. A phone keypad has only the point, so that separates too */
export const readNumbers = (text: string) =>
  convertArabicDigits(text).split(/[\s,.\u060c\u066b]+/).filter(Boolean).map(Number)

/** The required hizb of one study year and semester (11.1). A change applies only to new results (11.4) */
export function RequiredHizbForm({ studyYear, semester, numbers }: Props) {
  const label = `${messages.academics.studyYear[studyYear]} · ${messages.academics.semester[semester]}`
  const [text, setText] = useState(numbers.join(messages.ui.listSeparator))
  const [shown, setShown] = useState(String(numbers))
  // Another admin, or the own save, changed what is stored. The form stays, with its message and the focus
  if (shown !== String(numbers)) {
    setShown(String(numbers))
    setText(numbers.join(messages.ui.listSeparator))
  }
  const [wrong, setWrong] = useState(false)
  const errorId = useId()
  const [saved, setSaved] = useState(false)
  const change = useChange<{ numbers: number[] }, null>(
    // The operation has no warnings, and its schema takes no other field
    (input) => setRequiredHizbAction({ studyYear, semester, seen: numbers, numbers: input.numbers }),
    () => setSaved(true)
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    const read = readNumbers(text)
    const valid = read.length > 0 && read.length <= 60 && read.every((n) => Number.isInteger(n) && n >= 1 && n <= 60)
    setWrong(!valid)
    if (valid) change.submit({ numbers: read })
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-1">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Input
            label={label}
            inputMode="decimal"
            autoComplete="off"
            value={text}
            aria-invalid={wrong || undefined}
            aria-describedby={wrong ? errorId : undefined}
            onChange={(event) => {
              setText(event.target.value)
              setWrong(false)
              setSaved(false)
              change.back()
            }}
          />
        </div>
        <Button type="submit" variant="secondary" pending={change.pending} aria-label={`${messages.ui.save}: ${label}`}>
          {messages.ui.save}
        </Button>
      </div>
      <ErrorMessage id={errorId}>{wrong ? texts.hizbInvalid : change.error?.text}</ErrorMessage>
      <p role="status" className="text-sm font-bold text-primary empty:-mt-1">
        {saved && texts.requiredSaved}
      </p>
    </form>
  )
}
