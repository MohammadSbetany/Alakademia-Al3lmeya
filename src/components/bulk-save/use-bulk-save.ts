'use client'

import { useReducer, useRef, useState } from 'react'
import type { Outcome } from '@/lib/academics/change'
import type { WarningGroup } from '@/lib/academics/warnings'
import { reduce, start, unsaved, type BulkEvent, type BulkState, type Choice, type Conflict } from '@/lib/bulk-save'
import type { MessageKey } from '@/lib/i18n'
import { useLeaveGuard } from './use-leave-guard'

/** What a route for many values answers. `Extra` is for the page, for example the number of refused students */
export type BulkResult<V, Extra = unknown> =
  | { saved: false; conflicts: Conflict<V>[] }
  | ({ saved: true; values: Record<string, V> } & Extra)

export type Notice<V, Extra> =
  | { kind: 'saved'; data: { values: Record<string, V> } & Extra }
  | { kind: 'conflict'; conflicts: Conflict<V>[] }
  | { kind: 'error'; error: MessageKey }

/**
 * Keeps the choices of a page, sends them together, and never says "saved" without an answer.
 * `initial` may get new rows later, for example after a refresh. Known rows keep what this page knows about them.
 */
export function useBulkSave<V, Extra>(
  initial: Record<string, V>,
  send: (input: { choices: Choice<V>[]; confirmed: string[] }) => Promise<Outcome<BulkResult<V, Extra>> | null>
) {
  const [kept, dispatch] = useReducer(reduce as (s: BulkState<V>, e: BulkEvent<V>) => BulkState<V>, initial, start<V>)
  const rows: BulkEvent<V> = { type: 'rows', values: initial }
  const hasNew = Object.keys(initial).some((id) => !(id in kept.items))
  if (hasNew) dispatch(rows)
  const state = hasNew ? reduce(kept, rows) : kept // This render already asks for the new rows
  // Not useTransition: an open async transition would hold back a click on a link for 20 seconds
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<Notice<V, Extra> | null>(null)
  const [groups, setGroups] = useState<WarningGroup[]>([])
  const running = useRef(false) // A second tap can come before the next render
  const choices = unsaved(state)
  useLeaveGuard(choices.length > 0)

  async function save(confirmed: string[] = []) {
    if (running.current || choices.length === 0) return
    running.current = true
    setPending(true)
    setNotice(null)
    setGroups([])
    dispatch({ type: 'send' })
    const outcome = await send({ choices, confirmed }).catch(() => null)
    running.current = false
    setPending(false)
    if (outcome === null) {
      dispatch({ type: 'noAnswer' })
      setNotice({ kind: 'error', error: 'bulk.noAnswer' })
    } else if (!outcome.success) {
      dispatch({ type: 'refused' })
      if ('warnings' in outcome) setGroups(outcome.warnings)
      else setNotice({ kind: 'error', error: outcome.error })
    } else if (outcome.data.saved) {
      dispatch({ type: 'saved', values: outcome.data.values })
      setNotice({ kind: 'saved', data: outcome.data })
    } else {
      dispatch({ type: 'conflict', conflicts: outcome.data.conflicts })
      setNotice({ kind: 'conflict', conflicts: outcome.data.conflicts })
    }
  }

  return {
    pending,
    notice,
    groups,
    changed: choices.length > 0,
    valueOf: (id: string): V => state.items[id].choice,
    /** What is really saved, as far as this page knows */
    savedOf: (id: string): V => state.items[id].saved,
    choose: (values: Record<string, V>) => {
      dispatch({ type: 'choose', values })
      setNotice((old) => (old?.kind === 'saved' ? null : old)) // No longer true
    },
    save: () => save(),
    confirm: () => save(groups.map((g) => g.fingerprint)),
    back: () => setGroups([]),
    /** Takes a student out of the warnings and out of the next request */
    drop: (id: string) => {
      dispatch({ type: 'reset', id })
      const rest = groups.filter((g) => g.student?.id !== id)
      const nobody = choices.every((choice) => choice.id === id)
      setGroups(nobody ? [] : rest)
      // The dialog closes, and without a text it would look saved
      if (nobody || rest.length === 0) setNotice({ kind: 'error', error: 'warning.nothingSaved' })
    },
  }
}
