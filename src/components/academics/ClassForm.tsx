'use client'

import { useRef, useState, type FormEvent } from 'react'
import { createClassAction, offeringChoicesAction, updateClassAction } from '@/app/actions/classes'
import { failureKey } from '@/components/connection/patient-fetch'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { useFocusMistake } from '@/components/ui/use-focus-mistake'
import type { OfferingChoiceData, SubjectRow } from '@/lib/academics'
import { fillText, getMessage, messages } from '@/lib/i18n'
import { OfferingChoice } from './OfferingChoice'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics
const SEMESTERS = ['FIRST', 'SECOND'] as const
const CHOOSE = { value: '', label: texts.pages.choose }
const STUDY_YEARS = [CHOOSE, ...Object.entries(texts.studyYear).map(([value, label]) => ({ value, label }))]

type Semester = (typeof SEMESTERS)[number]
type Values = { name: string; academicYearId: string; studyYear: string }
type Row = { key: number; semester: Semester; subjectId: string; offeringId: string | null }
type NewClass = {
  name: string
  academicYearId: string
  studyYear: number
  subjects: Omit<Row, 'key'>[]
}

type Props = {
  years: { id: string; name: string }[]
  initial: Values
  /** Only for a new class: what its subjects are chosen from. An existing class adds them on its own page */
  pick?: { subjects: SubjectRow[]; offerings: OfferingChoiceData[] }
  id?: string
}

export function ClassForm({ years, initial, pick, id }: Props) {
  const [values, setValues] = useState(initial)
  const [rows, setRows] = useState<Row[]>([])
  const [nextKey, setNextKey] = useState(0)
  const [mistakes, setMistakes] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState(false)
  // Only the offerings of the chosen year are here. Null while those of another year are on their way
  const [offerings, setOfferings] = useState<OfferingChoiceData[] | null>(pick?.offerings ?? [])
  const wanted = useRef(initial.academicYearId)
  /** As they are sent: the first semester first. The server names a subject by this position */
  const ordered = SEMESTERS.flatMap((semester) => rows.filter((row) => row.semester === semester))
  const shown = { ...initial, studyYear: Number(initial.studyYear) }
  const change = useChange<NewClass, unknown>(
    ({ subjects, confirmed, ...input }) =>
      id ? updateClassAction({ ...input, id, shown, confirmed }) : createClassAction({ ...input, subjects, confirmed }),
    () => setSaved(true)
  )

  const offeringsFor = (academicYearId: string, semester: Semester, subjectId: string) =>
    offerings?.filter(
      (o) => o.academicYearId === academicYearId && o.semester === semester && o.subjectId === subjectId
    ) ?? []

  const [tries, setTries] = useState(0)
  const form = useFocusMistake(tries, change.error)

  function set(field: keyof Values, value: string) {
    setSaved(false)
    // The note on a field goes away when the field is changed
    setMistakes((now) => ({ ...now, [field]: '' }))
    setValues((now) => ({ ...now, [field]: value }))
    if (field === 'academicYearId' && pick) loadOfferings(value)
  }

  /** The offerings of another year do not fit: each subject gets the first one of the new year, if there is one */
  async function loadOfferings(academicYearId: string) {
    wanted.current = academicYearId
    setOfferings(null)
    const answer = academicYearId
      ? await offeringChoicesAction(academicYearId).catch((thrown) => ({ success: false as const, error: failureKey(thrown) }))
      : null
    const found = answer?.success ? answer.data : []
    if (wanted.current !== academicYearId) return // Another year was chosen meanwhile
    setOfferings(found)
    // Without this it would look as if the year had no offerings
    if (academicYearId && !answer?.success) {
      const error = answer && 'error' in answer ? answer.error : 'auth.busy'
      setMistakes((now) => ({ ...now, academicYearId: getMessage(error) }))
    }
    setRows((now) =>
      now.map((row) => ({
        ...row,
        offeringId: found.find((o) => o.semester === row.semester && o.subjectId === row.subjectId)?.id ?? null,
      }))
    )
  }

  function update(key: number, changes: Partial<Row>) {
    setMistakes((now) => ({ ...now, [`row-${key}`]: '' }))
    setRows(rows.map((row) => (row.key === key ? { ...row, ...changes } : row)))
  }

  function add(semester: Semester) {
    setRows([...rows, { key: nextKey, semester, subjectId: '', offeringId: null }])
    setNextKey(nextKey + 1)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const missing = [
      !values.name.trim() && 'name',
      !values.academicYearId && 'academicYearId',
      !values.studyYear && 'studyYear',
      ...rows.map((row) => !row.subjectId && `row-${row.key}`),
    ].filter((field): field is string => Boolean(field))
    setMistakes(
      Object.fromEntries(missing.map((field) => [field, field === 'name' ? texts.classNameRequired : messages.ui.fieldRequired]))
    )
    setTries(tries + 1)
    setSaved(false)
    if (missing.length > 0 || !offerings) return
    change.submit({
      ...values,
      studyYear: Number(values.studyYear),
      subjects: ordered.map(({ key: _key, ...subject }) => subject),
    })
  }

  const errorOf = (field: string) => mistakes[field] || (change.error?.field === field ? change.error.text : undefined)
  const shownFields = ['name', 'academicYearId', 'studyYear', ...ordered.map((_row, i) => `subjects.${i}`)]

  return (
    <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-5">
      <Input
        label={texts.pages.className}
        name="name"
        required
        maxLength={100}
        autoComplete="off"
        value={values.name}
        onChange={(event) => set('name', event.target.value)}
        error={errorOf('name')}
      />
      <Select
        label={texts.pages.year}
        name="academicYearId"
        required
        options={[CHOOSE, ...years.map((year) => ({ value: year.id, label: year.name }))]}
        value={values.academicYearId}
        onChange={(event) => set('academicYearId', event.target.value)}
        error={errorOf('academicYearId')}
      />
      <Select
        label={texts.pages.studyYear}
        name="studyYear"
        required
        options={STUDY_YEARS}
        value={values.studyYear}
        onChange={(event) => set('studyYear', event.target.value)}
        error={errorOf('studyYear')}
      />
      {pick && pick.subjects.length === 0 && (
        <EmptyNote text={texts.new.noSubjects} hint={messages.emptyHint.subjectsLater} href="/admin/subjects" link={texts.new.subjects} />
      )}
      {pick && pick.subjects.length > 0 &&
        SEMESTERS.map((semester) => (
          <fieldset key={semester} className="flex flex-col gap-3">
            <legend className="text-lg font-bold">{texts.semester[semester]}</legend>
            {ordered.map((row, index) => {
              if (row.semester !== semester) return null
              const subject = pick.subjects.find((s) => s.id === row.subjectId)
              return (
                <div key={row.key} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
                  <Select
                    label={texts.pages.subject}
                    required
                    options={[CHOOSE, ...pick.subjects.map((s) => ({ value: s.id, label: s.name }))]}
                    value={row.subjectId}
                    onChange={(event) => {
                      const subjectId = event.target.value
                      const offeringId = offeringsFor(values.academicYearId, semester, subjectId)[0]?.id ?? null
                      update(row.key, { subjectId, offeringId })
                    }}
                    error={mistakes[`row-${row.key}`] || errorOf(`subjects.${index}`)}
                  />
                  {row.subjectId && (
                    <OfferingChoice
                      name={`offering-${row.key}`}
                      existing={offeringsFor(values.academicYearId, semester, row.subjectId)}
                      value={row.offeringId}
                      onChange={(offeringId) => update(row.key, { offeringId })}
                    />
                  )}
                  <div>
                    <Button
                      variant="secondary"
                      aria-label={`${texts.action.removed}: ${subject?.name ?? texts.pages.subject}`}
                      onClick={() => setRows(rows.filter((other) => other.key !== row.key))}
                    >
                      {texts.action.removed}
                    </Button>
                  </div>
                </div>
              )
            })}
            <Button variant="secondary" className="sm:self-start" onClick={() => add(semester)}>
              {fillText(texts.pages.addToSemester, { semester: texts.semester[semester] })}
            </Button>
          </fieldset>
        ))}
      <ErrorMessage>
        {change.error && !shownFields.includes(change.error.field ?? '') ? change.error.text : undefined}
      </ErrorMessage>
      <Button type="submit" pending={change.pending || !offerings} className="sm:self-start">
        {id ? messages.ui.save : texts.pages.createClass}
      </Button>
      <p role="status" className="font-bold text-primary">
        {saved && texts.new.saved}
      </p>
      <WarningDialog groups={change.groups} pending={change.pending} onConfirm={change.confirm} onBack={change.back} />
    </form>
  )
}
