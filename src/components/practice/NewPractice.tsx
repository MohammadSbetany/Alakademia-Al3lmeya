'use client'

import { unstable_rethrow, useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { createPracticeAction } from '@/app/actions/practice-exams'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Input } from '@/components/ui/Input'
import { newId } from '@/components/ui/new-id'
import { useSafeRefresh } from '@/components/ui/use-safe-refresh'
import { fillText, getMessage, messages } from '@/lib/i18n'
import type { Created } from '@/lib/practice/create'

const t = messages.practice

type Form = {
  /** Made when the dialog opens, so sending it twice creates one */
  id: string
  count: string
  /** The unfinished practice exam that the student agreed to end */
  ends: string | null
  /** A question of the site, which saved nothing */
  ask: Exclude<Created, { id: string }> | null
}

/** 1.4, 1.6, 1.11: asks for the number, and then what the server asks, in the same dialog */
export function NewPractice({ subjectId, subject }: { subjectId: string; subject: string }) {
  const router = useRouter()
  const [refresh] = useSafeRefresh()
  const [form, setForm] = useState<Form | null>(null)
  const [error, setError] = useState<{ text: string; field?: string } | null>(null)
  const [pending, startTransition] = useTransition()

  function send({ id, ask, ...now }: Form) {
    const count = ask?.ask === 'FEWER' ? String(ask.count) : now.count
    const ends = ask?.ask === 'UNFINISHED' ? ask.unfinishedId : now.ends
    setForm({ id, count, ends, ask })
    setError(null)
    startTransition(async () => {
      try {
        const outcome = await createPracticeAction({ id, subjectId, count, ends })
        if (!outcome) return // The page is changing
        startTransition(() => {
          if (!outcome.success) {
            if (!('error' in outcome)) return // Practice exams have no warnings
            const text = fillText(getMessage(outcome.error), outcome.params ?? {})
            // Back to the number, so it can be changed
            setForm({ id, count, ends, ask: null })
            setError({ text, field: outcome.field })
          } else if ('ask' in outcome.data) setForm({ id, count, ends, ask: outcome.data })
          else router.push(`/student/practice/${outcome.data.id}`)
        })
      } catch (thrown) {
        unstable_rethrow(thrown) // A redirect to the login
        startTransition(() => setError({ text: messages.questionBank.connectionLost }))
      }
    })
  }

  function close() {
    setForm(null)
    // For example an exam opened: the page shows it now
    if (error) refresh()
  }

  const ask = form?.ask
  const asked = !ask ? null : ask.ask === 'FEWER' ? fillText(t.fewer, { count: ask.count }) : t.unfinished

  return (
    <>
      <Button
        aria-label={`${t.action.new}: ${subject}`}
        onClick={() => {
          setError(null)
          setForm({ id: newId(), count: '10', ends: null, ask: null })
        }}
      >
        {t.action.new}
      </Button>
      <ConfirmDialog
        open={form !== null}
        title={t.action.new}
        description={<p className="wrap-anywhere" role={asked ? 'alert' : undefined}>{asked ?? subject}</p>}
        confirmLabel={t.action.create}
        pending={pending}
        error={error && error.field !== 'count' ? error.text : undefined}
        onConfirm={() => form && send(form)}
        onClose={close}
      >
        {form && !ask && (
          <Input
            label={messages.practiceNew.count}
            value={form.count}
            inputMode="numeric"
            autoComplete="off"
            maxLength={10}
            error={error?.field === 'count' ? error.text : undefined}
            onChange={(event) => setForm({ ...form, count: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              if (!pending) send(form)
            }}
          />
        )}
      </ConfirmDialog>
    </>
  )
}
