'use client'

import { unstable_rethrow } from 'next/navigation'
import { useState, useTransition } from 'react'
import type { Outcome, RefusedRecord } from '@/lib/academics/change'
import type { WarningGroup } from '@/lib/academics/warnings'
import { getMessage } from '@/lib/i18n'

type Confirmed = { confirmed: string[] }
/** `refused`: the records that are the reason, when an action on several was refused */
export type ChangeError = { text: string; field?: string; refused?: RefusedRecord[] }

/** Sends an input, keeps the warnings that come back, and sends the same input again with the confirmation */
export function useChange<I extends object, T>(
  action: (input: I & Confirmed) => Promise<Outcome<T>>,
  onSaved: (data: T) => void = () => {}
) {
  const [pending, startTransition] = useTransition()
  const [waiting, setWaiting] = useState<{ input: I; groups: WarningGroup[] } | null>(null)
  const [error, setError] = useState<ChangeError | null>(null)

  function send(input: I, confirmed: string[]) {
    setError(null)
    startTransition(async () => {
      let outcome: Outcome<T> | undefined
      try {
        outcome = await action({ ...input, confirmed })
      } catch (thrown) {
        unstable_rethrow(thrown) // A redirect, for example to the new page or to the login
        // Without a connection there is no answer. The form keeps what was chosen
        outcome = { success: false, error: 'auth.busy' }
      }
      const answer = outcome
      if (!answer) return // The page is changing
      // Again in a transition, so it shows together with the end of `pending`. Otherwise the dialog
      // would open with a disabled "back" button, which cannot take the focus
      startTransition(() => {
        setWaiting(!answer.success && 'warnings' in answer ? { input, groups: answer.warnings } : null)
        if (answer.success) return onSaved(answer.data)
        if ('error' in answer) {
          const refused = 'refused' in answer ? answer.refused : undefined
          setError({ text: getMessage(answer.error), field: answer.field, refused })
        }
      })
    })
  }

  return {
    pending,
    error,
    groups: waiting?.groups ?? [],
    submit: (input: I) => send(input, []),
    confirm: () => waiting && send(waiting.input, waiting.groups.map((group) => group.fingerprint)),
    /** The form keeps its values: nothing was sent or saved */
    back: () => {
      setWaiting(null)
      setError(null)
    },
    /** 1.6: takes a student and their warnings out. `without` removes the student from the input */
    drop: (studentId: string, without: (input: I) => I) =>
      setWaiting(
        (now) =>
          now && { input: without(now.input), groups: now.groups.filter((group) => group.student?.id !== studentId) }
      ),
  }
}
