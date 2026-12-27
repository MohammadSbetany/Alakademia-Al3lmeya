'use client'

import { useState, type FormEvent } from 'react'
import { requestMakeupAction } from '@/app/actions/makeup-request'
import { useChange } from '@/components/academics/use-change'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Textarea } from '@/components/ui/Textarea'
import type { OwnRequest } from '@/lib/db/queries/makeups'
import { formatDateTime, messages } from '@/lib/i18n'

const texts = messages.makeups
const labels = messages.examsNew

type Props = {
  examId: string
  /** Null: the student sent none */
  request: OwnRequest | null
  /** 11.6: the student may still send one */
  open: boolean
}

/** On the exam page of the student: the button with the reason, or the state of the own request (11.6 to 11.8) */
export function MakeupRequest({ examId, request, open }: Props) {
  const [writing, setWriting] = useState(false)
  const [reason, setReason] = useState('')
  const [sent, setSent] = useState(false)
  const change = useChange<{ reason: string }, null>(
    ({ reason }) => requestMakeupAction({ examId, reason }),
    () => { setSent(true); setWriting(false) }
  )
  if (!request && !sent && !writing) {
    return open ? <Button variant="secondary" onClick={() => setWriting(true)}>{texts.action.request}</Button> : null
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    change.submit({ reason })
  }
  const error = change.error

  return (
    <section aria-labelledby="makeup-request" className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <h2 id="makeup-request" className="text-lg font-bold">{texts.action.request}</h2>
      {sent && <p role="status" className="font-bold text-primary">{texts.sent}</p>}
      {request ? (
        <State request={request} />
      ) : (
        writing && (
          <form onSubmit={submit} noValidate className="flex flex-col gap-3">
            <Textarea
              label={labels.reason} required rows={3} maxLength={1_000} autoFocus value={reason}
              error={error?.field === 'reason' ? error.text : undefined}
              onChange={(event) => setReason(event.target.value)}
            />
            <ErrorMessage>{error?.field ? undefined : error?.text}</ErrorMessage>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button type="submit" pending={change.pending}>{messages.examTakingNew.sendRequest}</Button>
              <Button variant="secondary" disabled={change.pending} onClick={() => { change.back(); setWriting(false) }}>
                {messages.ui.cancel}
              </Button>
            </div>
          </form>
        )
      )}
    </section>
  )
}

function State({ request }: { request: OwnRequest }) {
  if (request.state === 'WITHDRAWN') return <p className="font-bold">{labels.withdrawn}</p>
  return (
    <>
      <p className="font-bold">{texts.state[request.state]}</p>
      {request.state === 'ACCEPTED' && (
        <p>
          {labels.start}: {formatDateTime(request.startsAt)}
          <br />
          {labels.end}: {formatDateTime(request.endsAt)}
        </p>
      )}
      {request.state === 'REJECTED' && request.note && (
        <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">{request.note}</p>
      )}
    </>
  )
}
