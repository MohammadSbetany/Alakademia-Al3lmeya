import { useActionState, useEffect, useRef, useState, type FormEvent } from 'react'
import type { AuthError, FieldErrors } from '@/lib/auth/form-rules'

export type AuthAction = (previous: AuthError | null, form: FormData) => Promise<AuthError>

// Filled in again after an error. Never add a password or a code here.
type Kept = { phoneNumber?: string; idNumber?: string; rememberMe?: boolean }

export const textOf = (form: FormData, name: string) => String(form.get(name) ?? '')

/** Checks the form in the browser, sends it, and shows the mistakes that either side finds */
export function useAuthForm(action: AuthAction, findMistakes: (form: FormData) => FieldErrors) {
  const formRef = useRef<HTMLFormElement>(null)
  const [answer, formAction] = useActionState(action, null)
  // An answer is old as soon as the form is submitted again
  const [oldAnswer, setOldAnswer] = useState<AuthError | null>(null)
  const [mistakes, setMistakes] = useState<FieldErrors>({})
  const [kept, setKept] = useState<Kept>({})
  const [sent, setSent] = useState(false)
  const [offline, setOffline] = useState(false)

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const form = new FormData(event.currentTarget)
    const found = findMistakes(form)
    setOldAnswer(answer)
    setMistakes(found)
    setKept({
      phoneNumber: textOf(form, 'phoneNumber'),
      idNumber: textOf(form, 'idNumber'),
      rememberMe: form.has('rememberMe'),
    })
    // Without a connection the action fails, and the page would be replaced by the error page.
    // The action is not wrapped for this, because then the form would not work before the page has loaded.
    const lost = !navigator.onLine
    setOffline(lost)
    // Not sent, so React does not empty the form
    if (lost || Object.keys(found).length > 0) event.preventDefault()
    else setSent(true)
  }

  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [answer, mistakes])

  const error = answer === oldAnswer ? null : answer
  return {
    form: { ref: formRef, action: formAction, onSubmit },
    sent,
    kept,
    fieldErrors: error?.field ? { [error.field]: error.error } : mistakes,
    formError: offline ? 'auth.busy' : error?.field ? undefined : error?.error,
  } as const
}
