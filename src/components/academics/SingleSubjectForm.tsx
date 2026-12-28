'use client'

import { useState, type FormEvent } from 'react'
import { enrollInSubjectAction, replaceSubjectAction } from '@/app/actions/student-record'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { DoneMessage } from '@/components/ui/DoneMessage'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { RadioGroup } from '@/components/ui/RadioGroup'
import { Select } from '@/components/ui/Select'
import { useFocusMistake } from '@/components/ui/use-focus-mistake'
import type { SubjectChoice } from '@/lib/academics'
import { messages } from '@/lib/i18n'
import { classText } from './ClassName'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics
const YEARS = [1, 2, 3, 4] as const

type NewSubject = { studentId: string; classId: string; offeringId: string; countedStudyYear: 1 | 2 | 3 | 4 }

const keyOf = (choice: SubjectChoice) => `${choice.offeringId} ${choice.classId}`

type Props = {
  studentId: string
  choices: SubjectChoice[]
  /** The enrollment that ends when the new one starts (9.5) */
  replaced?: { id: string; subject: string }
  /** The address asks to replace an enrollment that has ended. Then nothing may be added in its place */
  replacedGone?: boolean
}

/** One subject, with a class that the offering serves (8.2) */
export function SingleSubjectForm({ studentId, choices, replaced, replacedGone }: Props) {
  const [picked, setPicked] = useState('')
  const [counted, setCounted] = useState('')
  const [mistakes, setMistakes] = useState<{ choice?: boolean; counted?: boolean; reason?: boolean }>({})
  const [reason, setReason] = useState('')
  const [done, setDone] = useState(false)
  const change = useChange<NewSubject, unknown>(
    (input) =>
      replaced
        ? replaceSubjectAction({
            enrollmentId: replaced.id,
            reason,
            classId: input.classId,
            offeringId: input.offeringId,
            countedStudyYear: input.countedStudyYear,
            confirmed: input.confirmed,
          })
        : enrollInSubjectAction(input),
    () => setDone(true)
  )
  const [tries, setTries] = useState(0)
  const form = useFocusMistake(tries, change.error)
  const choice = choices.find((c) => keyOf(c) === picked)

  if (done) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-5">
        <DoneMessage>{texts.new.saved}</DoneMessage>
        <ButtonLink href={`/admin/students/${studentId}`}>{texts.pages.toRecord}</ButtonLink>
      </div>
    )
  }
  if (replacedGone) return <ErrorMessage>{texts.staleData}</ErrorMessage>
  if (choices.length === 0) return <EmptyNote text={texts.new.nothingFound} hint={messages.emptyHint.singleSubject} />

  function submit(event: FormEvent) {
    event.preventDefault()
    const noReason = Boolean(replaced) && !reason.trim()
    setMistakes({ choice: !choice, counted: !counted, reason: noReason })
    setTries(tries + 1)
    if (!choice || !counted || noReason) return
    change.submit({
      studentId,
      classId: choice.classId,
      offeringId: choice.offeringId,
      countedStudyYear: Number(counted) as NewSubject['countedStudyYear'],
    })
  }

  const yearError = change.error?.field === 'countedStudyYear' ? change.error.text : undefined

  return (
    <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
      <RadioGroup legend={texts.pages.offeringAndClass} error={mistakes.choice ? messages.ui.fieldRequired : undefined}>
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
                {texts.semester[option.semester]} · {option.className} · {texts.studyYear[option.studyYear]} ·{' '}
                <bdi dir="ltr" className="whitespace-nowrap">{option.year}</bdi>
              </span>
              {option.earlier.length > 0 && (
                <span className="text-sm font-bold">
                  {texts.note.takenBefore}: {option.earlier.map(classText).join(' · ')}
                </span>
              )}
            </span>
          </label>
        ))}
      </RadioGroup>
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
      {replaced && (
        <Input
          label={texts.new.reason}
          required
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          error={mistakes.reason ? texts.reasonRequired : undefined}
        />
      )}
      <ErrorMessage>{yearError ? undefined : change.error?.text}</ErrorMessage>
      <Button type="submit" pending={change.pending} className="sm:self-start">
        {replaced ? texts.new.replaceSubject : texts.new.addSubject}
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
