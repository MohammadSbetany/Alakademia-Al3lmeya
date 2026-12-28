'use client'

import { useState, type FormEvent } from 'react'
import { changeMakeupAction, giveMakeupsAction, withdrawMakeupAction } from '@/app/actions/makeups'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { announceSaved } from '@/components/ui/Announcer'
import { FoundNews } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { useFocusBack } from '@/components/ui/use-focus-back'
import type { RefusedStudent } from '@/lib/academics'
import type { MakeupStudent } from '@/lib/exams'
import { isFound } from '@/lib/arabic'
import { fillText, getMessage, messages } from '@/lib/i18n'
import { PeriodFields, type Period } from './PeriodFields'

const labels = messages.examsNew
const MAX_STUDENTS = 100
const EMPTY: Period = { start: { day: '', time: '' }, end: { day: '', time: '' } }

type Given = { given: string[]; refused: RefusedStudent[] }

/** 11.2 to 11.5: one or several students, with the same dates */
export function GiveMakeups({ examId, students }: { examId: string; students: MakeupStudent[] }) {
  const [open, setOpen] = useState(false)
  const { ref, back } = useFocusBack(open)
  const [chosen, setChosen] = useState<string[]>([])
  const [period, setPeriod] = useState<Period>(EMPTY)
  const [search, setSearch] = useState('')
  const [result, setResult] = useState<Given | null>(null)
  const change = useChange<{ studentIds: string[]; period: Period }, Given>(
    ({ studentIds, period, confirmed }) => giveMakeupsAction({ examId, studentIds, period, confirmed }),
    (data) => {
      setResult(data)
      setChosen([])
      close()
    }
  )
  const { error } = change
  function close() {
    back()
    setOpen(false)
  }
  const found = students.filter((student) => isFound(student.name, search))
  const nameOf = (id: string) => students.find((student) => student.id === id)?.name

  function submit(event: FormEvent) {
    event.preventDefault()
    setResult(null)
    if (chosen.length > 0 && !change.pending) change.submit({ studentIds: chosen, period })
  }

  /** 1.6 of the academic structure: one student out of the action */
  function drop(studentId: string) {
    const rest = chosen.filter((id) => id !== studentId)
    setChosen(rest)
    change.drop(studentId, (input) => (rest.length > 0 ? { ...input, studentIds: rest } : null))
  }

  const refused = (rows: { id: string; error: RefusedStudent['error'] }[]) => (
    <div>
      <p className="font-bold">{labels.refusedStudents}</p>
      <ul>
        {rows.map((row) => (
          <li key={row.id} className="wrap-anywhere">
            <bdi>{nameOf(row.id)}</bdi>: {getMessage(row.error)}
          </li>
        ))}
      </ul>
    </div>
  )

  return (
    <div className="flex flex-col gap-3">
      <div role="status" className="flex flex-col gap-2">
        {result && <p className="font-bold">{fillText(labels.given, { count: result.given.length })}</p>}
        {result && result.refused.length > 0 && refused(result.refused.map((row) => ({ id: row.studentId, error: row.error })))}
      </div>
      {!open ? (
        <div>
          <Button
            ref={ref}
            variant="secondary"
            onClick={() => {
              change.back()
              setResult(null)
              setOpen(true)
            }}
          >
            {labels.action.give}
          </Button>
        </div>
      ) : (
        <form
          onSubmit={submit}
          noValidate
          aria-label={labels.action.give}
          className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4"
        >
          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="mb-1 font-bold">{labels.chooseStudents}</legend>
            <Input label={labels.findStudent} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
            <p role="status" className="font-bold">
              {fillText(messages.academics.new.selected, { count: chosen.length })}
            </p>
            <FoundNews view={search.trim()} count={found.length} />
            <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto">
              {found.map((student) => (
                <li key={student.id}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-field-border p-3 has-checked:border-primary has-checked:bg-tint has-disabled:cursor-not-allowed has-disabled:bg-disabled">
                    <input
                      type="checkbox"
                      checked={chosen.includes(student.id)}
                      disabled={student.waiting || (chosen.length >= MAX_STUDENTS && !chosen.includes(student.id))}
                      onChange={(event) =>
                        setChosen(
                          event.target.checked ? [...chosen, student.id] : chosen.filter((id) => id !== student.id)
                        )
                      }
                      className="mt-1 size-5 shrink-0 accent-primary"
                    />
                    <span className="min-w-0 wrap-anywhere">
                      <span className="block font-bold">
                        {student.name} {student.idLast4 && <bdi dir="ltr">****{student.idLast4}</bdi>}
                      </span>
                      <span className="block text-muted">
                        {[
                          student.className,
                          student.left && labels.leftOffering,
                          student.deactivated && labels.inactive,
                          student.waiting && messages.makeups.stillOpen,
                        ]
                          .filter(Boolean)
                          .join(messages.ui.listSeparator)}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <PeriodFields value={period} onChange={(changed) => setPeriod({ ...period, ...changed })} error={error} />
          <ErrorMessage>{error?.field ? undefined : error?.text}</ErrorMessage>
          {error?.refused && refused(error.refused)}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" pending={change.pending} disabled={chosen.length === 0}>
              {labels.action.give}
            </Button>
            <Button variant="secondary" disabled={change.pending} onClick={close}>
              {messages.ui.cancel}
            </Button>
          </div>
        </form>
      )}
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        onConfirm={change.confirm}
        onBack={change.back}
        onDrop={drop}
      />
    </div>
  )
}

/** 11.12: new dates, or withdrawn. `name` is for the screen reader, which hears the buttons of several students */
export function MakeupActions({ makeupId, name, saved }: { makeupId: string; name: string; saved: Period }) {
  /** The open form, with the dates that the page showed when it was opened */
  const [form, setForm] = useState<{ seen: Period; period: Period } | null>(null)
  const { ref, back } = useFocusBack(form !== null)
  const close = () => {
    back()
    setForm(null)
  }
  const [asked, setAsked] = useState(false)
  const update = useChange<{ seen: Period; period: Period }, null>(
    ({ seen, period, confirmed }) => changeMakeupAction({ makeupId, seen, period, confirmed }),
    () => {
      close()
      announceSaved()
    }
  )
  const withdraw = useChange<object, null>(
    ({ confirmed }) => withdrawMakeupAction({ makeupId, confirmed }),
    () => {
      setAsked(false)
      announceSaved()
    }
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    if (form && !update.pending) update.submit(form)
  }

  return (
    <>
      {form ? (
        <form onSubmit={submit} noValidate aria-label={`${labels.action.change}: ${name}`} className="flex flex-col gap-3">
          <PeriodFields
            value={form.period}
            onChange={(changed) => setForm({ ...form, period: { ...form.period, ...changed } })}
            error={update.error}
          />
          <ErrorMessage>{update.error?.field ? undefined : update.error?.text}</ErrorMessage>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" pending={update.pending}>
              {messages.ui.save}
            </Button>
            <Button variant="secondary" disabled={update.pending} onClick={close}>
              {messages.ui.cancel}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            ref={ref}
            variant="secondary"
            aria-label={`${labels.action.change}: ${name}`}
            onClick={() => {
              update.back()
              setForm({ seen: saved, period: saved })
            }}
          >
            {labels.action.change}
          </Button>
          <Button
            variant="secondary"
            aria-label={`${messages.makeups.action.withdraw}: ${name}`}
            onClick={() => {
              withdraw.back()
              setAsked(true)
            }}
          >
            {messages.makeups.action.withdraw}
          </Button>
        </div>
      )}
      {asked && (
        <ConfirmDialog
          open={withdraw.groups.length === 0}
          title={messages.makeups.action.withdraw}
          description={labels.confirm.withdraw}
          confirmLabel={messages.makeups.action.withdraw}
          danger
          pending={withdraw.pending}
          error={withdraw.error?.text}
          onConfirm={() => withdraw.submit({})}
          onClose={() => setAsked(false)}
        />
      )}
      <WarningDialog groups={update.groups} pending={update.pending} onConfirm={update.confirm} onBack={update.back} />
      <WarningDialog
        groups={withdraw.groups}
        pending={withdraw.pending}
        onConfirm={withdraw.confirm}
        onBack={() => {
          withdraw.back()
          setAsked(false)
        }}
      />
    </>
  )
}
