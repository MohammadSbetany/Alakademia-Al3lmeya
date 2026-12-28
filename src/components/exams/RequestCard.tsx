'use client'

import { useState, type FormEvent } from 'react'
import { giveMakeupsAction, rejectRequestAction } from '@/app/actions/makeups'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Link } from '@/components/ui/Link'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { Textarea } from '@/components/ui/Textarea'
import { useFocusBack } from '@/components/ui/use-focus-back'
import { fillText, messages } from '@/lib/i18n'
import { PeriodFields, type Period } from './PeriodFields'

const labels = messages.examsNew
const EMPTY: Period = { start: { day: '', time: '' }, end: { day: '', time: '' } }

/** A request as texts, for both pages that show it (11.9) */
export type ShownRequest = {
  id: string
  examId: string
  studentId: string
  name: string
  className: string | null
  /** The exam, on the page of the requests of all exams */
  exam: { title: string; place: string; href: string } | null
  reason: string
  sentAt: string
  started: boolean
  decision: 'ACCEPTED' | 'REJECTED' | null
  note: string | null
  makeup: { start: string; end: string; withdrawn: boolean } | null
}

export function RequestCard({ request }: { request: ShownRequest }) {
  const { id, examId, studentId, name, decision } = request
  const [open, setOpen] = useState<'accept' | 'reject' | null>(null)
  /** The button of the last form, so the keyboard goes back to it */
  const [last, setLast] = useState<typeof open>(null)
  const { ref, back } = useFocusBack(open !== null)
  const show = (kind: 'accept' | 'reject') => {
    setOpen(kind)
    setLast(kind)
  }
  const [period, setPeriod] = useState<Period>(EMPTY)
  const [note, setNote] = useState('')
  const done = () => {
    setOpen(null)
    announceSaved()
  }
  const accept = useChange<{ period: Period }, unknown>(
    ({ period, confirmed }) => giveMakeupsAction({ examId, studentIds: [studentId], period, confirmed }),
    done
  )
  const reject = useChange<{ note: string }, null>(
    ({ note }) => rejectRequestAction({ requestId: id, note }),
    done
  )
  // Under the title of the page of all requests, or in the list on the page of one exam
  const Title = request.exam ? 'h2' : 'h3'
  const change = open === 'reject' ? reject : accept
  const { error } = change

  function submit(event: FormEvent) {
    event.preventDefault()
    if (change.pending) return
    if (open === 'accept') accept.submit({ period })
    else reject.submit({ note })
  }

  return (
    <article aria-label={name} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <Title className="min-w-0 text-lg font-bold wrap-anywhere">
          {name}
          {request.className && <span className="block text-base font-normal text-muted">{request.className}</span>}
        </Title>
        <StatusBadge tone={decision === 'ACCEPTED' ? 'positive' : 'neutral'}>
          {messages.makeups.state[decision ?? 'WAITING']}
        </StatusBadge>
      </div>
      {request.exam && (
        <p className="wrap-anywhere">
          <Link
            href={request.exam.href}
            aria-label={`${request.exam.title}: ${[request.exam.place, name].join(messages.ui.listSeparator)}`}
            className="inline-flex min-h-11 items-center font-bold text-primary underline"
          >
            {request.exam.title}
          </Link>
          <span className="block text-muted">{request.exam.place}</span>
        </p>
      )}
      <p className="whitespace-pre-wrap wrap-anywhere">
        <span className="font-bold">{labels.reason}: </span>
        <span dir="auto">{request.reason}</span>
      </p>
      <p className="text-muted">{fillText(labels.sentAt, { date: request.sentAt })}</p>
      <p>{request.started ? labels.studentStarted : labels.studentNotStarted}</p>
      {/* exam-taking 12.6. Only admin gets these cards */}
      {request.started && (
        <p>
          <Link
            href={`/admin/exams/${examId}/students/${studentId}`}
            aria-label={`${messages.examTakingNew.studentAttempts}: ${name}`}
            className="inline-flex min-h-11 items-center font-bold text-primary underline"
          >
            {messages.examTakingNew.studentAttempts}
          </Link>
        </p>
      )}
      {request.note && (
        <p className="whitespace-pre-wrap wrap-anywhere">
          <span className="font-bold">{messages.makeupRequestNew.note}: </span>
          <span dir="auto">{request.note}</span>
        </p>
      )}
      {request.makeup && (
        <p>
          <span className="block">{`${labels.start}: ${request.makeup.start}`}</span>
          <span className="block">{`${labels.end}: ${request.makeup.end}`}</span>
          {request.makeup.withdrawn && <span className="block font-bold">{labels.withdrawn}</span>}
        </p>
      )}
      {decision === null &&
        (open === null ? (
          <div className="flex flex-wrap gap-2">
            <Button ref={last === 'accept' ? ref : undefined} aria-label={`${labels.action.accept}: ${name}`} onClick={() => show('accept')}>
              {labels.action.accept}
            </Button>
            <Button
              ref={last === 'reject' ? ref : undefined}
              variant="secondary"
              aria-label={`${labels.action.reject}: ${name}`}
              onClick={() => show('reject')}
            >
              {labels.action.reject}
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-3">
            {open === 'accept' ? (
              <PeriodFields value={period} onChange={(changed) => setPeriod({ ...period, ...changed })} error={error} />
            ) : (
              <Textarea
                label={labels.note}
                value={note}
                maxLength={10_000}
                autoFocus
                onChange={(event) => setNote(event.target.value)}
                error={error?.field === 'note' ? error.text : undefined}
              />
            )}
            <ErrorMessage>{error?.field ? undefined : error?.text}</ErrorMessage>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" pending={change.pending}>
                {open === 'accept' ? labels.action.accept : labels.action.reject}
              </Button>
              <Button
                variant="secondary"
                disabled={change.pending}
                onClick={() => {
                  change.back()
                  back()
                  setOpen(null)
                }}
              >
                {messages.ui.cancel}
              </Button>
            </div>
          </form>
        ))}
      <WarningDialog groups={accept.groups} pending={accept.pending} onConfirm={accept.confirm} onBack={accept.back} />
    </article>
  )
}
