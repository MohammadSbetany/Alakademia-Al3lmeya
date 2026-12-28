'use client'

import { unstable_rethrow } from 'next/navigation'
import { useState, useTransition } from 'react'
import { isLostAnswer } from '@/components/connection/patient-fetch'
import type { Outcome, RefusedRecord, WarningGroup } from '@/lib/academics'
import { fillText, getMessage, messages } from '@/lib/i18n'
import type { Twin } from '@/lib/question-bank'

type Confirmed = { confirmed: string[] }
/** `refused`: the records that are the reason, when an action on several was refused */
export type ChangeError = { text: string; field?: string; refused?: RefusedRecord[] }

/**
 * Sends an input, keeps the warnings that come back, and sends the same input again with the confirmation.
 * The question bank can also answer with the question that stops the save (`twin`)
 */
export function useChange<I extends object, T>(
  action: (input: I & Confirmed) => Promise<Outcome<T> | Twin>,
  onSaved: (data: T) => void = () => {}
) {
  const [pending, startTransition] = useTransition()
  const [waiting, setWaiting] = useState<{ input: I; groups: WarningGroup[]; adminOnly: boolean } | null>(null)
  const [error, setError] = useState<ChangeError | null>(null)
  const [twin, setTwin] = useState<Twin | null>(null)

  function send(input: I, confirmed: string[]) {
    setError(null)
    setTwin(null)
    startTransition(async () => {
      let outcome: Outcome<T> | Twin | undefined
      try {
        outcome = await action({ ...input, confirmed })
      } catch (thrown) {
        unstable_rethrow(thrown) // A redirect, for example to the new page or to the login
        // Without a connection there is no answer. The form keeps what was chosen
        outcome = { success: false, error: isLostAnswer(thrown) ? 'connection.maybeSaved' : 'questionBank.connectionLost' }
      }
      const answer = outcome
      if (!answer) return // The page is changing
      // Again in a transition, so it shows together with the end of `pending`. Otherwise the dialog
      // would open with a disabled "back" button, which cannot take the focus
      startTransition(() => {
        setWaiting(
          !answer.success && 'warnings' in answer
            ? { input, groups: answer.warnings, adminOnly: answer.adminOnly === true }
            : null
        )
        if (answer.success) return onSaved(answer.data)
        if ('reason' in answer) return setTwin(answer)
        if ('error' in answer) {
          const refused = 'refused' in answer ? answer.refused : undefined
          const params = 'params' in answer ? answer.params : undefined
          setError({ text: fillText(getMessage(answer.error), params ?? {}), field: answer.field, refused })
        }
      })
    })
  }

  return {
    pending,
    error,
    twin,
    groups: waiting?.groups ?? [],
    /** A teacher sees the warnings, but cannot go on */
    adminOnly: waiting?.adminOnly ?? false,
    submit: (input: I) => send(input, []),
    confirm: () => waiting && send(waiting.input, waiting.groups.map((group) => group.fingerprint)),
    /** The form keeps its values: nothing was sent or saved */
    back: () => {
      setWaiting(null)
      setError(null)
    },
    /** 1.6: takes a student and their warnings out. `without` removes the student from the input. Null: nobody is left */
    drop: (studentId: string, without: (input: I) => I | null) => {
      if (!waiting) return
      const input = without(waiting.input)
      const groups = waiting.groups.filter((group) => group.student?.id !== studentId)
      if (input && groups.length > 0) return setWaiting({ ...waiting, input, groups })
      // The dialog closes, and without a text it would look saved
      setWaiting(null)
      setError({ text: messages.warning.nothingSaved })
    },
  }
}
