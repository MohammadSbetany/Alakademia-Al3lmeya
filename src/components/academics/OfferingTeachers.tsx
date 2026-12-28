'use client'

import { useState, type FormEvent } from 'react'
import { assignTeacherAction, endAssignmentAction, searchTeachersAction } from '@/app/actions/offerings'
import { ActionForm } from '@/components/ui/ActionForm'
import { announceSaved, FoundNews } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { RadioGroup } from '@/components/ui/RadioGroup'
import { useFocusMistake } from '@/components/ui/use-focus-mistake'
import type { OfferingPage } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import { dayText, DateRange } from './DateRange'
import { PersonName } from './PersonName'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics

type Props = Pick<OfferingPage, 'id' | 'teachers' | 'ended' | 'choices' | 'today'> & { search: string }
type NewAssignment = { offeringId: string; teacherId: string; startedOn: string }

export function OfferingTeachers({ id, teachers, ended, choices, today, search }: Props) {
  const [removing, setRemoving] = useState<OfferingPage['teachers'][number] | null>(null)
  const [teacherId, setTeacherId] = useState('')
  const [startedOn, setStartedOn] = useState(today)
  const [missing, setMissing] = useState(false)
  const [saved, setSaved] = useState(false)
  const removal = useChange<{ assignmentId: string }, null>(
    ({ assignmentId }) => endAssignmentAction({ assignmentId }),
    () => {
      setRemoving(null)
      announceSaved()
    }
  )
  const assignment = useChange<NewAssignment, unknown>(assignTeacherAction, () => {
    setTeacherId('')
    setSaved(true)
  })
  const [tries, setTries] = useState(0)
  const form = useFocusMistake(tries, assignment.error)
  // A teacher of an earlier search is not shown any more, so is not chosen
  const chosen = choices.some((choice) => choice.id === teacherId) ? teacherId : ''

  function submit(event: FormEvent) {
    event.preventDefault()
    setSaved(false)
    setMissing(!chosen)
    setTries(tries + 1)
    if (chosen) assignment.submit({ offeringId: id, teacherId: chosen, startedOn })
  }

  const teacherError = missing
    ? messages.ui.fieldRequired
    : assignment.error?.field === 'teacherId'
      ? assignment.error.text
      : undefined
  const dateError = assignment.error?.field === 'startedOn' ? assignment.error.text : undefined

  return (
    <>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">{texts.pages.teachersHeading}</h2>
        {teachers.length === 0 && <p className="font-bold text-danger">{texts.note.noTeacher}</p>}
        {teachers.length > 0 && teachers.every((teacher) => !teacher.active) && (
          <p className="font-bold text-danger">{texts.note.noActiveTeacher}</p>
        )}
        <ul className="grid gap-3 sm:grid-cols-2">
          {teachers.map((teacher) => (
            <li
              key={teacher.assignmentId}
              className="flex flex-col items-start gap-2 rounded-xl border border-line bg-surface p-4"
            >
              <PersonName {...teacher} />
              <span className="text-sm">{fillText(texts.pages.since, { date: dayText(teacher.startedOn) })}</span>
              <Button
                variant="secondary"
                aria-label={`${texts.pages.removeTeacher}: ${teacher.name}`}
                onClick={() => setRemoving(teacher)}
              >
                {texts.action.removed}
              </Button>
            </li>
          ))}
        </ul>
        {ended.length > 0 && (
          <>
            <h3 className="font-bold">{texts.pages.endedAssignments}</h3>
            <ul className="flex flex-col gap-2">
              {ended.map((teacher) => (
                <li key={teacher.assignmentId} className="flex flex-col">
                  <PersonName {...teacher} />
                  <span className="text-sm text-muted">
                    <DateRange from={teacher.startedOn} to={teacher.endedOn} />
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="flex max-w-xl flex-col gap-4 rounded-xl border border-line bg-surface p-4">
        <h2 className="text-xl font-bold">{texts.new.assignTeacher}</h2>
        {(search || choices.length > 0) && (
          <ActionForm action={searchTeachersAction} className="flex flex-col gap-3">
            <input type="hidden" name="offeringId" value={id} />
            <Input key={search} label={texts.pages.teacherSearch} name="search" type="search" defaultValue={search} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="secondary">
                {texts.pages.search}
              </Button>
              {search && (
                <Button type="submit" variant="secondary" name="all" value="1">
                  {texts.pages.showAll}
                </Button>
              )}
            </div>
          </ActionForm>
        )}
        <FoundNews view={search} count={choices.length} />
        <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
          <RadioGroup legend={texts.pages.chooseTeacher} error={teacherError}>
            {choices.length === 0 && (search ? <EmptyNote plain text={texts.new.nothingFound} /> : (
              <EmptyNote
                plain
                text={teachers.length > 0 ? texts.pages.noOtherTeacher : texts.pages.noTeacherAccounts}
                hint={teachers.length > 0 ? undefined : messages.emptyHint.teacherAccounts}
                href="/admin/accounts/create" link={messages.accounts.create.title}
              />
            ))}
            {choices.map((choice) => (
              <label
                key={choice.id}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-field-border p-3 has-checked:border-primary has-checked:bg-tint"
              >
                <input
                  type="radio"
                  name="teacher"
                  className="size-5 shrink-0 accent-primary"
                  checked={chosen === choice.id}
                  onChange={() => {
                    setTeacherId(choice.id)
                    setMissing(false)
                    setSaved(false)
                  }}
                />
                <PersonName {...choice} />
              </label>
            ))}
          </RadioGroup>
          {choices.length > 0 && (
            <>
              <Input
                label={texts.new.startDate}
                type="date"
                name="startedOn"
                required
                dir="ltr"
                value={startedOn}
                onChange={(event) => setStartedOn(event.target.value)}
                error={dateError}
              />
              <ErrorMessage>{assignment.error && !teacherError && !dateError ? assignment.error.text : undefined}</ErrorMessage>
              <Button type="submit" pending={assignment.pending} className="sm:self-start">
                {texts.new.assignTeacher}
              </Button>
            </>
          )}
          <p role="status" className="font-bold text-primary">
            {saved && texts.new.saved}
          </p>
        </form>
      </section>

      <ConfirmDialog
        open={removing !== null}
        title={texts.pages.removeTeacher}
        description={removing && fillText(texts.pages.removeTeacherText, { name: removing.name })}
        confirmLabel={texts.action.removed}
        danger
        pending={removal.pending}
        error={removal.error?.text}
        onConfirm={() => removing && removal.submit({ assignmentId: removing.assignmentId })}
        onClose={() => {
          removal.back()
          setRemoving(null)
        }}
      />
      <WarningDialog
        groups={assignment.groups}
        pending={assignment.pending}
        onConfirm={assignment.confirm}
        onBack={assignment.back}
      />
    </>
  )
}
