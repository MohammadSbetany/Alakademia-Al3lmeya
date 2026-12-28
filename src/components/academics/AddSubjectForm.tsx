'use client'

import { useState, type FormEvent } from 'react'
import { addClassSubjectAction } from '@/app/actions/classes'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { DoneMessage } from '@/components/ui/DoneMessage'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Select } from '@/components/ui/Select'
import type { OfferingChoiceData, RefusedStudent, StudentChoice, SubjectRow } from '@/lib/academics'
import { fillText, getMessage, messages } from '@/lib/i18n'
import { OfferingChoice } from './OfferingChoice'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics

type Semester = 'FIRST' | 'SECOND'
type NewSubject = {
  classId: string
  semester: Semester
  subjectId: string
  offeringId: string | null
  studentIds: string[]
}

type Props = {
  classId: string
  subjects: SubjectRow[]
  taken: { semester: Semester; subjectId: string }[]
  offerings: OfferingChoiceData[]
  students: StudentChoice[]
  initial: { semester: Semester; subjectId: string }
}

export function AddSubjectForm({ classId, subjects, taken, offerings, students, initial }: Props) {
  const withRoom = (semester: Semester) => students.filter((s) => s.room.includes(semester)).map((s) => s.id)
  const offeringsFor = (semester: Semester, subjectId: string) =>
    offerings.filter((o) => o.semester === semester && o.subjectId === subjectId)
  const free = (semester: Semester) =>
    subjects.filter((s) => !taken.some((t) => t.semester === semester && t.subjectId === s.id))

  const firstSubject = free(initial.semester).some((s) => s.id === initial.subjectId) ? initial.subjectId : ''
  const [semester, setSemester] = useState<Semester>(initial.semester)
  const [subjectId, setSubjectId] = useState(firstSubject)
  const [offeringId, setOfferingId] = useState<string | null>(offeringsFor(initial.semester, firstSubject)[0]?.id ?? null)
  const [selected, setSelected] = useState(() => withRoom(initial.semester))
  const [missing, setMissing] = useState(false)
  const [done, setDone] = useState<RefusedStudent[] | null>(null)
  const change = useChange<NewSubject, { refused: RefusedStudent[] }>(addClassSubjectAction, (data) =>
    setDone(data.refused)
  )

  function choose(nextSemester: Semester, nextSubject: string) {
    // Who has room depends on the semester
    if (nextSemester !== semester) setSelected(withRoom(nextSemester))
    setSemester(nextSemester)
    setSubjectId(nextSubject)
    setOfferingId(offeringsFor(nextSemester, nextSubject)[0]?.id ?? null)
    setMissing(false)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    setMissing(!subjectId)
    if (subjectId) change.submit({ classId, semester, subjectId, offeringId, studentIds: selected })
  }

  const toggle = (id: string) =>
    setSelected((now) => (now.includes(id) ? now.filter((other) => other !== id) : [...now, id]))

  if (done) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-5">
        <DoneMessage>{texts.new.saved}</DoneMessage>
        <ul className="flex flex-col gap-1">
          {done.map(({ studentId, name, error }) => (
            <li key={studentId}>
              <span className="font-bold">{fillText(texts.new.notAdded, { name })}</span>
              <span className="block text-sm text-muted">{getMessage(error)}</span>
            </li>
          ))}
        </ul>
        <ButtonLink href={`/admin/classes/${classId}`}>{texts.pages.toClass}</ButtonLink>
      </div>
    )
  }

  if (subjects.length === 0) {
    return <EmptyNote text={texts.new.noSubjects} hint={messages.emptyHint.subjectsFirst} href="/admin/subjects" link={texts.new.subjects} />
  }

  const subjectError = change.error?.field === 'subjectId' ? change.error.text : undefined

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <Select
        label={texts.pages.semester}
        options={(['FIRST', 'SECOND'] as const).map((value) => ({ value, label: texts.semester[value] }))}
        value={semester}
        onChange={(event) => {
          const next = event.target.value as Semester
          choose(next, free(next).some((s) => s.id === subjectId) ? subjectId : '')
        }}
      />
      <Select
        label={texts.pages.subject}
        required
        options={[{ value: '', label: texts.pages.choose }, ...free(semester).map((s) => ({ value: s.id, label: s.name }))]}
        value={subjectId}
        onChange={(event) => choose(semester, event.target.value)}
        error={missing ? messages.ui.fieldRequired : subjectError}
      />
      {free(semester).length === 0 && <EmptyNote plain text={messages.emptyHint.allSubjectsTaken} />}
      {subjectId && (
        <OfferingChoice
          name="offering"
          existing={offeringsFor(semester, subjectId)}
          value={offeringId}
          onChange={setOfferingId}
        />
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="text-lg font-bold">{texts.pages.students}</legend>
        {students.length === 0 ? (
          <p className="text-muted">{texts.note.noStudentsInClass}</p>
        ) : (
          <>
            <p role="status">{fillText(texts.new.selected, { count: selected.length })}</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {students.map((student) => (
                <li key={student.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-field-border bg-surface p-3 has-checked:border-primary has-checked:bg-tint">
                    <input
                      type="checkbox"
                      className="size-5 shrink-0 accent-primary"
                      checked={selected.includes(student.id)}
                      onChange={() => toggle(student.id)}
                    />
                    <span className="flex min-w-0 flex-col">
                      <span>{student.name}</span>
                      {student.idLast4 && (
                        <bdi dir="ltr" className="text-sm text-muted">
                          ****{student.idLast4}
                        </bdi>
                      )}
                      {!student.active && <span className="text-sm text-muted">{texts.inactive}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </fieldset>
      <ErrorMessage>{subjectError ? undefined : change.error?.text}</ErrorMessage>
      <Button type="submit" pending={change.pending} className="sm:self-start">
        {texts.new.addSubject}
      </Button>
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        onConfirm={change.confirm}
        onBack={change.back}
        onDrop={(studentId) => {
          setSelected((now) => now.filter((id) => id !== studentId))
          change.drop(studentId, (input) => ({
            ...input,
            studentIds: input.studentIds.filter((id) => id !== studentId),
          }))
        }}
      />
    </form>
  )
}
