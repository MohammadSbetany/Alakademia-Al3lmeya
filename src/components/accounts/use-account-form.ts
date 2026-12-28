import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from 'react'
import type { AccountField, AccountFieldErrors, SaveResult } from '@/lib/accounts/form-rules'
import { getMessage } from '@/lib/i18n'
import { send } from './send'

export type AccountForm = Record<AccountField, string>

const readForm = (form: FormData): AccountForm => {
  const text = (name: AccountField) => String(form.get(name) ?? '')
  return {
    fullName: text('fullName'),
    phoneNumber: text('phoneNumber'),
    idNumber: text('idNumber'),
    role: text('role'),
  }
}

/** Checks the form in the browser, sends it, and shows the mistakes that either side finds */
export function useAccountForm<T>(
  action: (previous: SaveResult<T> | null, form: FormData) => Promise<SaveResult<T>>,
  findMistakes: (form: AccountForm) => AccountFieldErrors
) {
  const formRef = useRef<HTMLFormElement>(null)
  const [answer, formAction, pending] = useActionState(
    (previous: SaveResult<T> | null, form: FormData): Promise<SaveResult<T>> => send(() => action(previous, form)),
    null
  )
  // An answer is old as soon as the form is submitted again
  const [oldAnswer, setOldAnswer] = useState<typeof answer>(null)
  const [mistakes, setMistakes] = useState<AccountFieldErrors>({})
  const [sent, setSent] = useState<AccountForm | null>(null)
  /** All fields as they were sent, for the confirmation of warnings */
  const [fields, setFields] = useState<FormData | null>(null)

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const all = new FormData(event.currentTarget)
    const form = readForm(all)
    const found = findMistakes(form)
    setOldAnswer(answer)
    setMistakes(found)
    setSent(form)
    setFields(all)
    // Not sent, so React does not empty the form
    if (Object.keys(found).length > 0) event.preventDefault()
  }

  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [answer, mistakes])

  const current = answer === oldAnswer ? null : answer
  const error = current && 'error' in current ? current : null
  const groups = current && 'warnings' in current ? current.warnings : []

  /** Sends the same fields again, with the warnings that admin saw. The dialog stays open until the answer */
  function confirm() {
    if (!fields) return
    const again = new FormData()
    fields.forEach((value, name) => again.append(name, value))
    for (const { fingerprint } of groups) again.append('confirmed', fingerprint)
    startTransition(() => formAction(again))
  }

  const errors: AccountFieldErrors = error?.field ? { [error.field]: error.error } : mistakes
  return {
    form: { ref: formRef, action: formAction, onSubmit },
    /** What was typed, to fill it in again after an error. It stays in the browser. */
    kept: current?.success ? null : sent,
    errorOf: (field: AccountField) => errors[field] && getMessage(errors[field]),
    formError: error && !error.field ? getMessage(error.error) : undefined,
    isSaved: current?.success === true,
    saved: current?.success ? current.data : null,
    /** For the dialog. Going back sends nothing, and the form keeps what was typed */
    warning: { groups, pending, onConfirm: confirm, onBack: () => setOldAnswer(answer) },
  } as const
}
