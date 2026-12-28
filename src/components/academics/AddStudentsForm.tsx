'use client'

import { useState, type FormEvent } from 'react'
import { addStudentsAction } from '@/app/actions/class-students'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { DoneMessage } from '@/components/ui/DoneMessage'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { TextLink } from '@/components/ui/TextLink'
import type { AddResult, FoundStudent } from '@/lib/academics'
import { fillText, getMessage, messages } from '@/lib/i18n'
import { StudentPicker, type Picked } from './StudentPicker'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics

type NewStudents = { classId: string; studentIds: string[]; offeringIds: string[]; startedOn: string }

type Props = {
  classId: string
  search: string
  students: FoundStudent[]
  page: number
  pages: number
  today: string
  subjects: { offeringId: string; subject: string; semester: 'FIRST' | 'SECOND'; ended: boolean }[]
}

export function AddStudentsForm({ classId, subjects, today, ...found }: Props) {
  const [selected, setSelected] = useState<Picked[]>([])
  // 7.2: at first every subject whose semester has not ended
  const [offeringIds, setOfferingIds] = useState(() => subjects.filter((s) => !s.ended).map((s) => s.offeringId))
  const [startedOn, setStartedOn] = useState(today)
  const [missing, setMissing] = useState(false)
  const [done, setDone] = useState<AddResult | null>(null)
  const change = useChange<NewStudents, AddResult>(addStudentsAction, (result) => {
    setDone(result)
    setSelected([])
  })

  const toggle = (student: Picked) => {
    setMissing(false)
    setSelected((now) =>
      now.some((s) => s.id === student.id) ? now.filter((s) => s.id !== student.id) : [...now, student]
    )
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    setMissing(selected.length === 0)
    if (selected.length === 0) return
    change.submit({ classId, studentIds: selected.map((s) => s.id), offeringIds, startedOn })
  }

  if (done) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-5">
        <DoneMessage>{fillText(texts.pages.addedCount, { count: done.added.length })}</DoneMessage>
        <ul className="flex flex-col gap-1">
          {done.refused.map(({ studentId, name, error }) => (
            <li key={studentId}>
              <span className="font-bold">{fillText(texts.new.notAdded, { name })}</span>
              <span className="block text-sm text-muted">{getMessage(error)}</span>
            </li>
          ))}
        </ul>
        <ButtonLink href={`/admin/classes/${classId}`}>{texts.pages.toClass}</ButtonLink>
        <Button variant="secondary" onClick={() => setDone(null)}>
          {texts.pages.addMore}
        </Button>
      </div>
    )
  }

  const dateError = change.error?.field === 'startedOn' ? change.error.text : undefined

  return (
    <div className="flex flex-col gap-5">
      <StudentPicker classId={classId} selected={selected} onToggle={toggle} {...found} />
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="text-lg font-bold">{texts.pages.subjects}</legend>
          {subjects.length === 0 && (
            <EmptyNote
              text={texts.new.noSubjects} hint={messages.emptyHint.classSubjects}
              href={`/admin/classes/${classId}/subjects/add`} link={texts.new.addSubject}
            />
          )}
          {subjects.map((subject) => (
            <label
              key={subject.offeringId}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-field-border bg-surface p-3 has-checked:border-primary has-checked:bg-tint"
            >
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-primary"
                checked={offeringIds.includes(subject.offeringId)}
                onChange={(event) =>
                  setOfferingIds((now) =>
                    event.target.checked
                      ? [...now, subject.offeringId]
                      : now.filter((id) => id !== subject.offeringId)
                  )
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
        <ErrorMessage>
          {missing ? texts.pages.studentsRequired : dateError ? undefined : change.error?.text}
        </ErrorMessage>
        <Button type="submit" pending={change.pending} className="sm:self-start">
          {texts.new.addStudents}
        </Button>
      </form>
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        onConfirm={change.confirm}
        onBack={change.back}
        // 7.6: admin can record the result of the other class first
        extra={({ student, warnings }) => {
          const other = selected.find((s) => s.id === student?.id)?.otherClassId
          if (!other || !warnings.some((warning) => warning.code === 'W10')) return null
          return (
            <div className="-ms-3">
              <TextLink href={`/admin/classes/${other}/results`}>{texts.new.chooseResultFirst}</TextLink>
            </div>
          )
        }}
        onDrop={(studentId) => {
          setSelected((now) => now.filter((s) => s.id !== studentId))
          change.drop(studentId, (input) => {
            const studentIds = input.studentIds.filter((id) => id !== studentId)
            return studentIds.length > 0 ? { ...input, studentIds } : null
          })
        }}
      />
    </div>
  )
}
