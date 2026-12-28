'use client'

import { useState, type FormEvent, type ReactNode } from 'react'
import { recordYearResultAction, withdrawYearResultAction } from '@/app/actions/class-students'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Pagination } from '@/components/ui/Pagination'
import { RadioGroup } from '@/components/ui/RadioGroup'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import { useFocusMistake } from '@/components/ui/use-focus-mistake'
import type { ResultRow } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import { dayText } from './DateRange'
import { StatusLabel } from './MembershipStatus'
import { PersonName } from './PersonName'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics

type Result = 'PASSED' | 'STAYED'
/** `shown` is the result at the time of the choice, so an old page does not replace another one (20.13) */
type Chosen = { id: string; studentId: string; shown: Result | null }

type Props = {
  classId: string; rows: ResultRow[]; page: number; pages: number
  /** By membership ID: what the page shows below a student, the grades */
  below?: Record<string, ReactNode>
}

const chosenOf = (row: ResultRow): Chosen => ({
  id: row.membershipId,
  studentId: row.studentId,
  shown: row.record?.result ?? null,
})

export function ResultsForm({ classId, rows, page, pages, below }: Props) {
  // The choice stays while admin turns pages
  const [chosen, setChosen] = useState<Chosen[]>([])
  const [result, setResult] = useState<Result | null>(null)
  const [missing, setMissing] = useState<{ students?: boolean; result?: boolean }>({})
  const [saved, setSaved] = useState(false)
  const change = useChange<{ memberships: Chosen[]; result: Result }, null>(
    ({ memberships, result, confirmed }) =>
      recordYearResultAction({
        memberships: memberships.map(({ id, shown }) => ({ id, shown })),
        result,
        confirmed,
      }),
    () => {
      setChosen([])
      setResult(null)
      setSaved(true)
    }
  )

  const [tries, setTries] = useState(0)
  const form = useFocusMistake(tries)

  const isChosen = (row: ResultRow) => chosen.some((c) => c.id === row.membershipId)
  function choose(next: (now: Chosen[]) => Chosen[]) {
    setChosen(next)
    setMissing({})
    setSaved(false)
    change.back()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const wrong = { students: chosen.length === 0, result: !result }
    setMissing(wrong)
    setTries(tries + 1)
    if (wrong.students || !result) return
    change.submit({ memberships: chosen, result })
  }

  if (rows.length === 0) return <p className="text-muted">{texts.pages.noResultStudents}</p>

  return (
    <>
      <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div>
          <Button
            variant="secondary"
            // Those of other pages stay chosen
            onClick={() =>
              choose((now) => [
                ...now.filter((c) => !rows.some((r) => r.membershipId === c.id)),
                ...rows.map(chosenOf),
              ])
            }
          >
            {texts.pages.selectPage}
          </Button>
        </div>
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.map((row) => (
            <li key={row.membershipId} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-primary"
                  checked={isChosen(row)}
                  onChange={() =>
                    choose((now) =>
                      isChosen(row) ? now.filter((c) => c.id !== row.membershipId) : [...now, chosenOf(row)]
                    )
                  }
                />
                <span className="min-w-0 flex-1">
                  <PersonName name={row.name} active idLast4={row.idLast4} />
                </span>
                {!row.active && <StatusBadge tone="neutral">{texts.inactive}</StatusBadge>}
                <StatusLabel status={row.status} />
              </label>
              {row.kind === 'SUBJECT_ONLY' && (
                <p className="text-sm text-muted">
                  {texts.kind.SUBJECT_ONLY}. {texts.note.subjectOnlyResult}
                </p>
              )}
              {row.leftOut.length > 0 && (
                <p className="text-sm font-bold text-danger">
                  {texts.leftOut}:{' '}
                  {row.leftOut
                    .map((s) => `${s.subject} (${texts.studyYear[s.studyYear]})`)
                    .join(messages.ui.listSeparator)}
                </p>
              )}
              {below?.[row.membershipId]}
              {row.record && <Recorded row={row} record={row.record} onChange={() => choose(() => [])} />}
              <div className="-ms-3">
                <TextLink href={`/admin/students/${row.studentId}`} label={`${texts.pages.record}: ${row.name}`}>{texts.pages.record}</TextLink>
              </div>
            </li>
          ))}
        </ul>
        <Pagination page={page} pages={pages} href={(number) => `/admin/classes/${classId}/results?page=${number}`} />

        <p>{fillText(texts.new.selected, { count: chosen.length })}</p>
        <div className="max-w-xl">
          <RadioGroup legend={texts.pages.yearResult} error={missing.result ? texts.pages.resultRequired : undefined}>
            {(['PASSED', 'STAYED'] as const).map((value) => (
              <label
                key={value}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-field-border bg-surface px-3 has-checked:border-primary has-checked:bg-tint"
              >
                <input
                  type="radio"
                  name="result"
                  className="size-5 shrink-0 accent-primary"
                  checked={result === value}
                  onChange={() => {
                    setResult(value)
                    setMissing({})
                    setSaved(false)
                    change.back()
                  }}
                />
                {texts.result[value]}
              </label>
            ))}
          </RadioGroup>
        </div>
        <ErrorMessage>{missing.students ? texts.pages.studentsRequired : change.error?.text}</ErrorMessage>
        <p role="status" className="font-bold text-primary empty:-mb-4">
          {saved && texts.new.saved}
        </p>
        <Button type="submit" pending={change.pending} className="sm:self-start">
          {texts.new.recordResult}
        </Button>
      </form>
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        onConfirm={change.confirm}
        onBack={change.back}
        onDrop={(studentId) => {
          setChosen((now) => now.filter((c) => c.studentId !== studentId))
          change.drop(studentId, (input) => {
            const memberships = input.memberships.filter((c) => c.studentId !== studentId)
            return memberships.length > 0 ? { ...input, memberships } : null
          })
        }}
      />
    </>
  )
}

type RecordedProps = {
  row: ResultRow
  record: NonNullable<ResultRow['record']>
  /** The chosen rows show older results after a withdrawal */
  onChange: () => void
}

function Recorded({ row, record: { result, by, day }, onChange }: RecordedProps) {
  const [asked, setAsked] = useState(false)
  const close = () => setAsked(false)
  const withdraw = useChange<{ membershipId: string }, null>(
    ({ membershipId, confirmed }) => withdrawYearResultAction({ membershipId, shown: result, confirmed }),
    () => {
      close()
      onChange()
      announceSaved()
    }
  )

  return (
    <div className="flex flex-col items-start gap-2 rounded-lg bg-tint px-3 py-2 text-sm">
      <p>
        <span className="block font-bold">
          {fillText(texts.pages.endedBy, { what: texts.status[result], date: dayText(day) })}
        </span>
        <span className="block">{by ? fillText(texts.pages.recordedBy, { name: by }) : texts.pages.automatic}</span>
      </p>
      <Button
        variant="secondary"
        aria-label={fillText(texts.pages.actionsFor, { action: texts.action.withdrawResult, name: row.name })}
        onClick={() => {
          withdraw.back()
          setAsked(true)
        }}
      >
        {texts.action.withdrawResult}
      </Button>
      <ConfirmDialog
        open={asked && withdraw.groups.length === 0}
        title={texts.action.withdrawResult}
        description={`${row.name}: ${texts.pages.withdrawResultText}`}
        confirmLabel={texts.action.withdrawResult}
        pending={withdraw.pending}
        error={withdraw.error?.text}
        onConfirm={() => withdraw.submit({ membershipId: row.membershipId })}
        onClose={close}
      />
      <WarningDialog
        groups={withdraw.groups}
        pending={withdraw.pending}
        onConfirm={withdraw.confirm}
        onBack={() => {
          withdraw.back()
          close()
        }}
      />
    </div>
  )
}
