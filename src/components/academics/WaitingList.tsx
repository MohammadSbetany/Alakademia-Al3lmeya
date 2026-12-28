'use client'

import { useState, type FormEvent } from 'react'
import { placeStudentsAction } from '@/app/actions/student-record'
import { StoppedReason } from '@/components/grades/StoppedReason'
import { TriedMessage, TryAgain, type Tried } from '@/components/grades/TryAgain'
import { Button } from '@/components/ui/Button'
import { DoneMessage } from '@/components/ui/DoneMessage'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { TextLink } from '@/components/ui/TextLink'
import type { ClassSummary, RefusedStudent, WaitingStudent } from '@/lib/academics'
import type { Stopped } from '@/lib/grades/automatic'
import { fillText, getMessage, messages } from '@/lib/i18n'
import { ClassName, classText } from './ClassName'
import { StatusLabel } from './MembershipStatus'
import { PersonName } from './PersonName'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics
const LIMIT = 100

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
        <p className="text-muted">{texts.new.noWaiting}</p>
      </>
    )
  }

  return (
    <>
      <TriedMessage tried={tried} />
      {result}
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <ul className="flex flex-col gap-3">
          {students.map((student) => (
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
              {stopped[student.studentId] && (
                <div className="flex flex-col items-start gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                  {/* The reason of a missing next class is in the list above already (AS 15.2) */}
                  {!(stopped[student.studentId].reason === 'NO_CLASS' && student.reasons.includes('nextClass')) && (
                    <StoppedReason stopped={stopped[student.studentId]} />
                  )}
                  {stopped[student.studentId].reason !== 'BY_HAND' && (
                    <TryAgain studentId={student.studentId} name={student.name} onTried={(answer) => onTried(student.studentId, answer)} />
                  )}
                </div>
              )}
              <div className="-ms-3 flex flex-wrap">
                <TextLink href={`/admin/students/${student.studentId}/place`} label={`${texts.new.place}: ${student.name}`}>{texts.new.place}</TextLink>
                <TextLink href={`/admin/students/${student.studentId}`} label={`${texts.pages.record}: ${student.name}`}>{texts.pages.record}</TextLink>
              </div>
            </li>
          ))}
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
        <ErrorMessage>
          {missing.students ? messages.ui.fieldRequired : chosen.length > LIMIT ? texts.pages.limit : change.error?.text}
        </ErrorMessage>
        <Button type="submit" pending={change.pending}>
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
