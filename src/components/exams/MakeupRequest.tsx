'use client'

import { useState, type FormEvent } from 'react'
import { requestMakeupAction } from '@/app/actions/makeup-request'
import { useChange } from '@/components/academics/use-change'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Textarea } from '@/components/ui/Textarea'
import { useFocusBack } from '@/components/ui/use-focus-back'
import type { OwnRequest } from '@/lib/db/queries/makeups'
import { messages } from '@/lib/i18n'
import { formatDateTime } from '@/lib/i18n/format'

/**
 * For the exam page of a student (spec 7). `request` is `ownRequest()` with the user of the session.
 * The page must import this file directly, never through an index: it must not reach the correct answers
 */
export function MakeupRequest({ examId, request }: { examId: string; request: OwnRequest | null }) {
  const [open, setOpen] = useState(false)
  const focus = useFocusBack(open)
  const [reason, setReason] = useState('')
  const [sent, setSent] = useState(false)
  const { pending, error, submit, back } = useChange<{ examId: string; reason: string }, null>(
    // The operation has no warnings, and its schema takes no other field
    ({ examId, reason }) => requestMakeupAction({ examId, reason }),
    () => setSent(true)
  )
  const texts = messages.makeups

  if (sent || request) {
    return (
      <div className="flex min-w-0 flex-col gap-1">
        <p role="status" className="font-bold">
          {sent ? texts.sent : ''}
        </p>
        {request && <RequestState request={request} />}
      </div>
    )
  }

  if (!open) {
    return (
      <div className="flex flex-col items-start">
        <Button ref={focus.ref} variant="secondary" onClick={() => setOpen(true)}>{texts.action.request}</Button>
      </div>
    )
  }

  function send(event: FormEvent) {
    event.preventDefault()
    if (!pending) submit({ examId, reason })
  }

  return (
    <form onSubmit={send} noValidate className="flex min-w-0 flex-col gap-3">
      <Textarea
        label={messages.examsNew.reason}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        error={error?.field === 'reason' ? error.text : undefined}
        required
        autoFocus
      />
      {error && error.field !== 'reason' && <ErrorMessage>{error.text}</ErrorMessage>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" pending={pending}>
          {messages.makeupRequestNew.send}
        </Button>
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => {
            setOpen(false)
            focus.back()
            back()
          }}
        >
          {messages.ui.cancel}
        </Button>
      </div>
    </form>
  )
}

function RequestState({ request }: { request: OwnRequest }) {
  const texts = messages.makeups
  if (request.state === 'WITHDRAWN') return <p className="font-bold">{messages.examsNew.withdrawn}</p>

  return (
    <dl className="flex min-w-0 flex-col gap-1">
      <Row label={messages.makeupRequestNew.state} value={texts.state[request.state]} />
      {request.state === 'ACCEPTED' && (
        <>
          <Row label={messages.examsNew.start} value={formatDateTime(request.startsAt)} />
          <Row label={messages.examsNew.end} value={formatDateTime(request.endsAt)} />
        </>
      )}
      {request.state === 'REJECTED' && request.note && (
        <Row label={messages.makeupRequestNew.note} value={request.note} />
      )}
    </dl>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-wrap gap-x-2">
      <dt className="font-bold">{label}:</dt>
      <dd className="min-w-0 break-words whitespace-pre-wrap">
        <bdi>{value}</bdi>
      </dd>
    </div>
  )
}
