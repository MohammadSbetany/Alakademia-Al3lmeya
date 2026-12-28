'use client'

import { unstable_rethrow, useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { reportExamQuestionAction, reportQuestionAction } from '@/app/actions/report-question'
import { isLostAnswer } from '@/components/connection/patient-fetch'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Textarea } from '@/components/ui/Textarea'
import { useFocusBack } from '@/components/ui/use-focus-back'
import { fillText, getMessage, messages } from '@/lib/i18n'

const t = messages.questionReports

/** Where the student sees the question: in a practice exam, or in the result of an exam (5.8) */
type From = { practiceExamId: string; place: number } | { examId: string; questionId: string }
/** `name`: which question it is, for screen readers, because every question has the same button */
type Props = { from: From; name: string; reported: boolean }

/** 5.1 to 5.3: the text area opens in place, and keeps the text after an error */
export function ReportQuestion({ from, name, reported }: Props) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const { ref, back } = useFocusBack(open)
  const [text, setText] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<{ text: string; field?: string } | null>(null)
  const [pending, startTransition] = useTransition()
  const done = useRef<HTMLDivElement>(null)

  // The button with the focus is gone
  useEffect(() => {
    if (sent) done.current?.focus()
  }, [sent])

  function send() {
    setError(null)
    startTransition(async () => {
      try {
        const outcome = await ('examId' in from ? reportExamQuestionAction({ ...from, text }) : reportQuestionAction({ ...from, text }))
        if (!outcome) return // The page is changing
        startTransition(() => {
          if (outcome.success) return setSent(true)
          if (!('error' in outcome)) return // Reports have no warnings
          setError({ text: fillText(getMessage(outcome.error), outcome.params ?? {}), field: outcome.field })
          // The details are closed now: the page shows what is left
          if (outcome.error === 'practice.openExam' || outcome.error === 'practice.detailsGone') router.refresh()
        })
      } catch (thrown) {
        unstable_rethrow(thrown) // A redirect to the login
        startTransition(() => setError({
          text: isLostAnswer(thrown) ? messages.connection.maybeSaved : messages.questionBank.connectionLost,
        }))
      }
    })
  }

  if (sent || reported) {
    return (
      <div ref={done} tabIndex={-1} className="border-t border-line pt-3">
        {sent && <p role="status">{t.sent}</p>}
        <p className="font-bold text-muted">{t.done}</p>
      </div>
    )
  }

  if (!open) {
    return (
      <div className="border-t border-line pt-3">
        <Button ref={ref} variant="secondary" aria-label={`${t.action.report}: ${name}`} onClick={() => setOpen(true)}>
          {t.action.report}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <Textarea
        // The student asked for it
        autoFocus
        label={t.ask}
        dir="auto"
        value={text}
        error={error?.field === 'text' ? error.text : undefined}
        onChange={(event) => setText(event.target.value)}
      />
      {error && error.field !== 'text' && <ErrorMessage>{error.text}</ErrorMessage>}
      <div className="flex flex-wrap gap-3">
        <Button pending={pending} onClick={send}>{messages.practiceNew.send}</Button>
        <Button
          variant="secondary" disabled={pending}
          onClick={() => {
            back()
            setOpen(false)
            setError(null)
          }}
        >
          {messages.ui.cancel}
        </Button>
      </div>
    </div>
  )
}
