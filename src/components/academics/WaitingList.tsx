'use client'

import { useState, type FormEvent } from 'react'
import { placeStudentsAction } from '@/app/actions/student-record'
import { StoppedReason } from '@/components/grades/StoppedReason'
import { TriedMessage, TryAgain, type Tried } from '@/components/grades/TryAgain'
import { Button } from '@/components/ui/Button'
import { DoneMessage } from '@/components/ui/DoneMessage'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { TextLink } from '@/components/ui/TextLink'
import type { ClassSummary, RefusedStudent, WaitingReason, WaitingStudent, WarningCode } from '@/lib/academics'
import type { Stopped } from '@/lib/grades/automatic'
import { fillText, getMessage, messages } from '@/lib/i18n'
import { ClassName, classText } from './ClassName'
import { StatusLabel } from './MembershipStatus'
import { PersonName } from './PersonName'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics
const LIMIT = 100

/** A warning that says the same as a reason of the list */
const SAME: Partial<Record<WaitingReason, WarningCode>> = { recitation: 'W11', inactive: 'W9' }

/** What stopped the move, without what the reasons above it say already (AS 15.2). Null: nothing is left to say */
function notSaidYet(stopped: Stopped, reasons: WaitingReason[]): Stopped | null {
  if (stopped.reason === 'NO_CLASS') return reasons.includes('nextClass') ? null : stopped
  if (stopped.reason !== 'WARNINGS') return stopped
  const said = new Set(reasons.map((reason) => SAME[reason]))
  const warnings = stopped.warnings
    .map((group) => ({ ...group, warnings: group.warnings.filter(({ code }) => !said.has(code)) }))
    .filter((group) => group.warnings.length > 0)
  return warnings.length > 0 ? { ...stopped, warnings } : null
}

type Chosen = { membershipId: string; studentId: string; name: string }
type Placements = { membershipIds: string[]; classId: string }

type Props = {
  students: WaitingStudent[]
  classes: ClassSummary[]
  withInactive: boolean
  page: number
  pages: number
  /** By student ID: what stopped the automatic move (grades 10.3) */
  stopped: Record<string, Stopped>
}

export function WaitingList({ students, classes, withInactive, page, pages, stopped }: Props) {
  // Above the list, because a student who was moved is not on it any more
  const [tried, setTried] = useState<Tried | null>(null)
  // The choice stays while admin turns pages
  const [chosen, setChosen] = useState<Chosen[]>([])
  const [classId, setClassId] = useState('')
  const [missing, setMissing] = useState<{ students?: boolean; class?: boolean }>({})
  const [done, setDone] = useState<{ placed: number; refused: RefusedStudent[] } | null>(null)
  const change = useChange<Placements, { refused: RefusedStudent[] }>(placeStudentsAction, ({ refused }) => {
    setDone({ placed: chosen.length - refused.length, refused })
    setChosen([])
  })

  const isChosen = (id: string) => chosen.some((c) => c.membershipId === id)
  function choose(next: (now: Chosen[]) => Chosen[]) {
    setChosen(next)
    setMissing({})
    setDone(null)
    change.back()
  }
  const takeOut = (id: string) => choose((now) => now.filter((c) => c.membershipId !== id))

  function onTried(studentId: string, answer: Tried | null) {
    setTried(answer)
    // A moved student cannot be placed again
    if (answer && !answer.stopped) choose((now) => now.filter((c) => c.studentId !== studentId))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const wrong = { students: chosen.length === 0, class: !classId }
    setMissing(wrong)
    if (wrong.students || wrong.class || chosen.length > LIMIT) return
    change.submit({ membershipIds: chosen.map((c) => c.membershipId), classId })
  }

  const result = done && (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
      <DoneMessage>{fillText(texts.new.placedCount, { count: done.placed })}</DoneMessage>
      {done.refused.length > 0 && (
        <ul className="flex flex-col gap-1">
          {done.refused.map(({ studentId, name, error }) => (
            <li key={studentId}>
              <span className="font-bold">{fillText(texts.new.notAdded, { name })}</span>
              <span className="block text-sm text-muted">{getMessage(error)}</span>
              <span className="-ms-3 block">
                <TextLink href={`/admin/students/${studentId}/place`} label={`${texts.new.place}: ${name}`}>{texts.new.place}</TextLink>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )

  if (students.length === 0) {
    return (
      <>
        <TriedMessage tried={tried} />
        {result}
        <EmptyNote text={texts.new.noWaiting} hint={messages.emptyHint.waiting} />
      </>
    )
  }

  return (
    <>
      <TriedMessage tried={tried} />
      {result}
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <ul className="grid gap-3 lg:grid-cols-2">
          {students.map((student) => {
            const why = stopped[student.studentId]
            const more = why && notSaidYet(why, student.reasons)
            const canTry = why && why.reason !== 'BY_HAND'
            return (
              <li key={student.membershipId} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
                <label className="flex min-h-11 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-primary"
                    checked={isChosen(student.membershipId)}
                    onChange={() =>
                      isChosen(student.membershipId)
                        ? takeOut(student.membershipId)
                        : choose((now) => [...now, student])
                    }
                  />
                  <span className="min-w-0 flex-1">
                    <PersonName name={student.name} active={student.active} idLast4={student.idLast4} />
                  </span>
                  <StatusLabel status={student.result} />
                </label>
                <div>
                  <span className="text-sm text-muted">{texts.new.oldClass}</span>
                  <ClassName of={student.oldClass} />
                </div>
                {student.leftOut.length > 0 && (
                  <p className="text-sm font-bold text-danger">
                    {texts.leftOut}:{' '}
                    {student.leftOut
                      .map((s) => `${s.subject} (${texts.studyYear[s.studyYear]})`)
                      .join(messages.ui.listSeparator)}
                  </p>
                )}
                <ul className="rounded-lg bg-tint px-3 py-2 text-sm font-bold">
                  {student.reasons.map((reason) => (
                    <li key={reason}>{texts.waiting[reason]}</li>
                  ))}
                </ul>
                {(more || canTry) && (
                  <div className="flex flex-col items-start gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                    {more && <StoppedReason stopped={more} />}
                    {canTry && (
                      <TryAgain studentId={student.studentId} name={student.name} onTried={(answer) => onTried(student.studentId, answer)} />
                    )}
                  </div>
                )}
                <div className="-ms-3 flex flex-wrap">
                  <TextLink href={`/admin/students/${student.studentId}/place`} label={`${texts.new.place}: ${student.name}`}>{texts.new.place}</TextLink>
                  <TextLink href={`/admin/students/${student.studentId}`} label={`${texts.pages.record}: ${student.name}`}>{texts.pages.record}</TextLink>
                </div>
              </li>
            )
          })}
        </ul>
        <Pagination
          page={page}
          pages={pages}
          href={(number) => `/admin/waiting?page=${number}${withInactive ? '&inactive=1' : ''}`}
        />

        <p>{fillText(texts.new.selected, { count: chosen.length })}</p>
        {chosen.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {chosen.map((c) => (
              <li key={c.membershipId}>
                <Button
                  variant="secondary"
                  aria-label={`${texts.new.takeOut}: ${c.name}`}
                  onClick={() => takeOut(c.membershipId)}
                >
                  {c.name} <span aria-hidden="true">×</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="max-w-xl">
          <Select
            label={texts.pages.targetClass}
            options={[
              { value: '', label: texts.pages.choose },
              ...classes.map((row) => ({ value: row.id, label: classText(row) })),
            ]}
            value={classId}
            onChange={(event) => {
              setClassId(event.target.value)
              setMissing({})
              change.back()
            }}
            error={missing.class ? messages.ui.fieldRequired : undefined}
          />
        </div>
        <ErrorMessage>
          {missing.students ? texts.pages.studentsRequired : chosen.length > LIMIT ? texts.pages.limit : change.error?.text}
        </ErrorMessage>
        <Button type="submit" pending={change.pending} className="sm:self-start">
          {texts.new.placeSelected}
        </Button>
      </form>
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        onConfirm={change.confirm}
        onBack={change.back}
        onDrop={(studentId) => {
          const gone = chosen.find((c) => c.studentId === studentId)?.membershipId
          setChosen((now) => now.filter((c) => c.studentId !== studentId))
          change.drop(studentId, (input) => {
            const membershipIds = input.membershipIds.filter((id) => id !== gone)
            return membershipIds.length > 0 ? { ...input, membershipIds } : null
          })
        }}
      />
    </>
  )
}
