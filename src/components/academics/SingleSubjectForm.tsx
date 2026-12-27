'use client'

import { useState, type FormEvent } from 'react'
import { enrollInSubjectAction } from '@/app/actions/student-record'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Select } from '@/components/ui/Select'
import type { SubjectChoice } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics
const YEARS = [1, 2, 3, 4] as const

type NewSubject = { studentId: string; classId: string; offeringId: string; countedStudyYear: 1 | 2 | 3 | 4 }

const keyOf = (choice: SubjectChoice) => `${choice.offeringId} ${choice.classId}`

/** One subject, with a class that the offering serves (8.2) */
export function SingleSubjectForm({ studentId, choices }: { studentId: string; choices: SubjectChoice[] }) {
  const [picked, setPicked] = useState('')
  const [counted, setCounted] = useState('')
  const [mistakes, setMistakes] = useState<{ choice?: boolean; counted?: boolean }>({})
  const [done, setDone] = useState(false)
  const change = useChange<NewSubject, unknown>(enrollInSubjectAction, () => setDone(true))
  const choice = choices.find((c) => keyOf(c) === picked)

  if (done) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-5">
        <p role="status" className="font-bold text-primary">
          {texts.new.saved}
        </p>
        <ButtonLink href={`/admin/students/${studentId}`}>{texts.pages.toRecord}</ButtonLink>
      </div>
    )
  }
  if (choices.length === 0) return <p className="text-muted">{texts.new.nothingFound}</p>

  function submit(event: FormEvent) {
    event.preventDefault()
    setMistakes({ choice: !choice, counted: !counted })
    if (!choice || !counted) return
    change.submit({
      studentId,
      classId: choice.classId,
      offeringId: choice.offeringId,
      countedStudyYear: Number(counted) as NewSubject['countedStudyYear'],
    })
  }

  const yearError = change.error?.field === 'countedStudyYear' ? change.error.text : undefined

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="font-bold">{texts.pages.offeringAndClass}</legend>
        {choices.map((option) => (
          <label
            key={keyOf(option)}
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-field-border bg-surface p-3 has-checked:border-primary has-checked:bg-tint"
          >
            <input
              type="radio"
              name="choice"
              className="mt-1.5 size-5 shrink-0 accent-primary"
              checked={picked === keyOf(option)}
              onChange={() => {
                setPicked(keyOf(option))
                // 10.5: the year of the rule, or nothing
                setCounted(option.rule ? String(option.rule) : '')
                setMistakes({})
                change.back()
              }}
            />
            <span className="flex min-w-0 flex-col">
              <span className="font-bold">{option.subject}</span>
              <span className="text-sm">
                {texts.semester[option.semester]} · {option.className} · {texts.studyYear[option.studyYear]}
              </span>
              {option.earlier.length > 0 && (
                <span className="text-sm font-bold">
                  {texts.repeat}: {fillText(texts.pages.earlier, { names: option.earlier.join(messages.ui.listSeparator) })}
                </span>
              )}
            </span>
          </label>
        ))}
        <ErrorMessage>{mistakes.choice ? messages.ui.fieldRequired : undefined}</ErrorMessage>
      </fieldset>
      <Select
        label={texts.new.countedYear}
        required
        options={[
          { value: '', label: texts.pages.choose },
          ...YEARS.map((year) => ({ value: String(year), label: texts.studyYear[year] })),
        ]}
        value={counted}
        onChange={(event) => {
          setCounted(event.target.value)
          setMistakes((now) => ({ ...now, counted: false }))
        }}
        error={mistakes.counted ? texts.studyYearRequired : yearError}
      />
      <ErrorMessage>{yearError ? undefined : change.error?.text}</ErrorMessage>
      <Button type="submit" pending={change.pending}>
        {texts.new.addSubject}
      </Button>
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        onConfirm={change.confirm}
        onBack={change.back}
      />
    </form>
  )
}
