'use client'

import { useState, type FormEvent } from 'react'
import { transferStudentAction } from '@/app/actions/student-record'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { DoneMessage } from '@/components/ui/DoneMessage'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import type { PlanSubject } from '@/lib/academics'
import { messages } from '@/lib/i18n'
import { PlanList } from './PlanList'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics

type Transfer = { membershipId: string; classId: string; offeringIds: string[]; date: string }

export type Plan = {
  stays: PlanSubject[]
  moves: PlanSubject[]
  /** The same subject in the offering of the new class: its grades go along (grades 8.1) */
  continues: PlanSubject[]
  ends: PlanSubject[]
  choices: (PlanSubject & { ended: boolean })[]
}

type Props = {
  studentId: string
  /** Of the plan that is shown: these are sent, so nothing else is changed than what admin has seen */
  shown: { membershipId: string; classId: string; date: string; plan: Plan } | null
}

export function TransferForm({ studentId, shown }: Props) {
  // New subjects are chosen when their semester has not ended. Kept per plan by the key of the parent
  const [unchosen, setUnchosen] = useState<Record<string, boolean>>({})
  const [done, setDone] = useState(false)
  const change = useChange<Transfer, unknown>(transferStudentAction, () => setDone(true))

  if (done) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-5">
        <DoneMessage>{texts.pages.transferDone}</DoneMessage>
        <ButtonLink href={`/admin/students/${studentId}`}>{texts.pages.toRecord}</ButtonLink>
      </div>
    )
  }
  if (!shown) return null

  const { membershipId, classId, date, plan } = shown
  const chosen = (subject: PlanSubject & { ended: boolean }) => unchosen[subject.offeringId] ?? !subject.ended

  function submit(event: FormEvent) {
    event.preventDefault()
    change.submit({
      membershipId,
      classId,
      date,
      offeringIds: plan.choices.filter(chosen).map((subject) => subject.offeringId),
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
      <PlanList title={texts.new.stays} subjects={plan.stays} />
      <PlanList title={texts.new.moves} subjects={plan.moves} />
      <PlanList title={texts.new.continues} subjects={plan.continues} note={texts.new.continuesNote} />
      <PlanList title={texts.new.ends} subjects={plan.ends} />
      {plan.choices.length === 0 ? (
        <PlanList title={texts.pages.newSubjects} subjects={[]} />
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="font-bold">{texts.pages.newSubjects}</legend>
          {plan.choices.map((subject) => (
            <label
              key={subject.offeringId}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-field-border p-3 has-checked:border-primary has-checked:bg-tint"
            >
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-primary"
                checked={chosen(subject)}
                onChange={(event) =>
                  setUnchosen((now) => ({ ...now, [subject.offeringId]: event.target.checked }))
                }
              />
              <span className="flex min-w-0 flex-col">
                <span className="font-bold">{subject.subject}</span>
                <span className="text-sm text-muted">
                  {texts.semester[subject.semester]}
                  {subject.ended && ` · ${texts.pages.semesterEndedNote}`}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <ErrorMessage>{change.error?.text}</ErrorMessage>
      <Button type="submit" pending={change.pending} className="sm:self-start">
        {texts.new.transfer}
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
