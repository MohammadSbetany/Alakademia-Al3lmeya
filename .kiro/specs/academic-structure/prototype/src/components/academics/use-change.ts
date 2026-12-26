'use client'

import { useState, useTransition } from 'react'
import type { Outcome } from '@/lib/academics/change'
import type { WarningGroup } from '@/lib/academics/warnings'

type Confirmed = { confirmed: string[] }

/** Sends an input, keeps the warnings that come back, and sends the same input again with the confirmation */
export function useChange<I extends object, T>(
  action: (input: I & Confirmed) => Promise<Outcome<T>>, onSaved: (data: T) => void
) {
  const [pending, startTransition] = useTransition()
  const [waiting, setWaiting] = useState<{ input: I; groups: WarningGroup[] } | null>(null)
  const [error, setError] = useState<{ error: string; field?: string } | null>(null)

  function send(input: I, confirmed: string[] = []) {
    startTransition(async () => {
      const outcome = await action({ ...input, confirmed })
      setError(!outcome.success && 'error' in outcome ? outcome : null)
      setWaiting(!outcome.success && 'warnings' in outcome ? { input, groups: outcome.warnings } : null)
      if (outcome.success) onSaved(outcome.data)
    })
  }

  return {
    pending, error, groups: waiting?.groups ?? [],
    submit: (input: I) => send(input),
    confirm: () => waiting && send(waiting.input, waiting.groups.map((g) => g.fingerprint)),
    /** The form keeps its values: nothing was sent or saved */
    back: () => setWaiting(null),
    /** 1.6: takes a student and their warnings out. `without` removes the student from the input */
    drop: (studentId: string, without: (input: I) => I) => setWaiting((w) => w && {
      input: without(w.input), groups: w.groups.filter((g) => g.student?.id !== studentId),
    }),
  }
}
