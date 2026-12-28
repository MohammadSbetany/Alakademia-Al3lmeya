'use client'

import { useActionState, useEffect, useRef, useState, type FormEvent } from 'react'
import { loginUser } from '@/app/actions/auth'
import { tellOtherTabs } from '@/components/books/session'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { IdNumberInput } from '@/components/ui/IdNumberInput'
import { Input } from '@/components/ui/Input'
import { checkIdentity, doubtfulIdNumber, type AuthError, type FieldErrors } from '@/lib/auth/form-rules'
import { getMessage, messages } from '@/lib/i18n'

// Filled in again after an error. It stays in the browser: the server never sends it back.
type Kept = { phoneNumber: string; idNumber: string; rememberMe: boolean }

function readForm(form: FormData): Kept {
  const text = (name: string) => String(form.get(name) ?? '')
  return { phoneNumber: text('phoneNumber'), idNumber: text('idNumber'), rememberMe: form.has('rememberMe') }
}

type Props = {
  /** Shown until the form is sent, for example that the session has expired */
  notice?: string
  /** The exam to which the login returns */
  examId?: string | null
}

export function LoginForm({ notice, examId }: Props) {
  const formRef = useRef<HTMLFormElement>(null)
  const [answer, formAction] = useActionState(loginUser, null)
  // An answer is old as soon as the form is submitted again
  const [oldAnswer, setOldAnswer] = useState<AuthError | null>(null)
  const [mistakes, setMistakes] = useState<FieldErrors>({})
  // The ID number that the person was asked to look at again. The second time it is sent
  const [asked, setAsked] = useState<string | null>(null)
  const [kept, setKept] = useState<Kept>()
  const [sent, setSent] = useState(false)
  const [offline, setOffline] = useState(false)

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const form = readForm(new FormData(event.currentTarget))
    const found = checkIdentity(form)
    const doubtful = doubtfulIdNumber(form.idNumber)
    if (Object.keys(found).length === 0 && doubtful !== null && doubtful !== asked) {
      found.idNumber = 'login.checkIdNumber'
      setAsked(doubtful)
    }
    setOldAnswer(answer)
    setMistakes(found)
    setKept(form)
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

  // The form goes away only after a login. A page of someone else can still be open in another tab
  useEffect(() => () => tellOtherTabs('login'), [])

  const error = answer === oldAnswer ? null : answer
  const fieldErrors: FieldErrors = error?.field ? { [error.field]: error.error } : mistakes
  const errorOf = (field: keyof FieldErrors) => fieldErrors[field] && getMessage(fieldErrors[field])
  const formError = offline ? 'auth.busy' : error?.field ? undefined : error?.error

  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
      {examId && <input type="hidden" name="exam" value={examId} />}
      {!sent && <ErrorMessage>{notice}</ErrorMessage>}
      <Input
        name="phoneNumber"
        kind="phone"
        label={messages.fields.phoneNumber}
        required
        defaultValue={kept?.phoneNumber}
        error={errorOf('phoneNumber')}
      />
      <IdNumberInput
        name="idNumber"
        label={messages.fields.idNumber}
        required
        defaultValue={kept?.idNumber}
        error={errorOf('idNumber')}
      />
      <label className="flex min-h-11 cursor-pointer items-center gap-3 self-start pe-3">
        <input
          type="checkbox"
          name="rememberMe"
          defaultChecked={kept?.rememberMe}
          className="size-5 shrink-0 accent-primary"
        />
        {messages.login.rememberMe}
      </label>
      <ErrorMessage>{formError && getMessage(formError)}</ErrorMessage>
      <Button type="submit">{messages.login.submit}</Button>
    </form>
  )
}
