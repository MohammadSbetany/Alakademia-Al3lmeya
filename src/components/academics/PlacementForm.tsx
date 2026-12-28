'use client'

import { useState, type FormEvent } from 'react'
import { placeStudentAction } from '@/app/actions/student-record'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { DoneMessage } from '@/components/ui/DoneMessage'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Select } from '@/components/ui/Select'
import type { PlacementPlanData, RepeatOption } from '@/lib/academics'
import type { FailedStarts } from '@/lib/grades/placement-start'
import { fillText, messages } from '@/lib/i18n'
import { classText } from './ClassName'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics
const SEMESTERS = ['FIRST', 'SECOND'] as const

type Placement = {
  membershipId: string
  classId: string
  offeringIds: string[]
  singles: { classId: string; offeringId: string }[]
}

const keyOf = (option: RepeatOption) => `${option.offeringId} ${option.classId}`

const labelOf = (option: RepeatOption) =>
  [
    fillText(texts.new.repeatWith, { name: classText(option.class) }),
    texts.semester[option.semester],
    ...(option.ended ? [texts.pages.semesterEndedNote] : []),
  ].join(messages.ui.listSeparator)

type Props = {
  studentId: string
  waiting: boolean
  /** Of the plan that is shown: these are sent, so nothing else is changed than what admin has seen */
  shown: { membershipId: string; classId: string; plan: PlacementPlanData; failed: FailedStarts } | null
}

export function PlacementForm({ studentId, waiting, shown }: Props) {
  // New subjects are chosen when their semester has not ended (7.2). A failed subject starts as repeated (15.15)
  const [unchosen, setUnchosen] = useState<Record<string, boolean>>({})
  const [repeats, setRepeats] = useState<Record<string, string>>({})
  const [done, setDone] = useState(false)
  const change = useChange<Placement, unknown>(placeStudentAction, () => setDone(true))

  if (done) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-5">
        <DoneMessage>{texts.new.placed}</DoneMessage>
        <ButtonLink href={`/admin/students/${studentId}`}>{texts.pages.toRecord}</ButtonLink>
        <ButtonLink href="/admin/waiting" variant="secondary">
          {texts.new.toWaiting}
        </ButtonLink>
      </div>
    )
  }
  if (!waiting) return <p className="text-muted">{texts.new.notWaiting}</p>
  if (!shown) return null

  const { membershipId, classId, plan, failed } = shown
  const chosen = (subject: PlacementPlanData['subjects'][number]) => unchosen[subject.offeringId] ?? !subject.ended

  const repeatOf = ({ subjectId }: PlacementPlanData['taken'][number]) => {
    const start = failed[subjectId]
    return repeats[subjectId] ?? (start ? keyOf(start) : '')
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const repeated = plan.taken.flatMap(
      (subject) => subject.options.find((option) => keyOf(option) === repeatOf(subject)) ?? []
    )
    change.submit({
      membershipId,
      classId,
      offeringIds: [
        ...plan.subjects.filter(chosen).map((subject) => subject.offeringId),
        ...repeated.filter((option) => option.classId === classId).map((option) => option.offeringId),
      ],
      singles: repeated
        .filter((option) => option.classId !== classId)
        .map(({ classId, offeringId }) => ({ classId, offeringId })),
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
      <h2 className="text-lg font-bold">{texts.pages.newSubjects}</h2>
      {plan.subjects.length === 0 && <p className="text-muted">{texts.pages.nothing}</p>}
      {SEMESTERS.map((semester) => {
        const subjects = plan.subjects.filter((subject) => subject.semester === semester)
        if (subjects.length === 0) return null
        return (
          <fieldset key={semester} className="flex flex-col gap-2">
            <legend className="font-bold">{texts.semester[semester]}</legend>
            {subjects.map((subject) => (
              <label
                key={subject.offeringId}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-field-border p-3 has-checked:border-primary has-checked:bg-tint"
              >
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-primary"
                  checked={chosen(subject)}
                  onChange={(event) => {
                    setUnchosen((now) => ({ ...now, [subject.offeringId]: event.target.checked }))
                    change.back()
                  }}
                />
                <span className="flex min-w-0 flex-col">
                  <span className="font-bold">{subject.subject}</span>
                  {subject.ended && <span className="text-sm text-muted">{texts.pages.semesterEndedNote}</span>}
                </span>
              </label>
            ))}
          </fieldset>
        )
      })}
      {plan.taken.length > 0 && (
        <>
          <h2 className="text-lg font-bold">{texts.new.takenSubjects}</h2>
          <ul className="flex flex-col gap-3">
            {plan.taken.map((subject) => (
              <li key={subject.subjectId} className="flex flex-col gap-1">
                {subject.options.length > 0 ? (
                  <Select
                    label={subject.subject}
                    options={[
                      { value: '', label: texts.new.noRepeat },
                      ...subject.options.map((option) => ({ value: keyOf(option), label: labelOf(option) })),
                    ]}
                    value={repeatOf(subject)}
                    onChange={(event) => {
                      setRepeats((now) => ({ ...now, [subject.subjectId]: event.target.value }))
                      change.back()
                    }}
                  />
                ) : (
                  <span className="font-bold">{subject.subject}</span>
                )}
                {subject.subjectId in failed && <span className="text-sm font-bold text-danger">{messages.grades.failed}</span>}
                <span className="text-sm text-muted">
                  {fillText(texts.pages.earlier, { names: subject.classes.join(messages.ui.listSeparator) })}
                </span>
                {subject.options.length === 0 && (
                  <span className="text-sm text-muted">{texts.new.noRepeatOffering}</span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <ErrorMessage>{change.error?.text}</ErrorMessage>
      <Button type="submit" pending={change.pending} className="sm:self-start">
        {texts.new.place}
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
