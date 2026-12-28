'use client'

import { unstable_rethrow } from 'next/navigation'
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from 'react'
import { loginUser } from '@/app/actions/auth'
import { tellOtherTabs } from '@/components/books/session'
import { failureKey } from '@/components/connection/patient-fetch'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { IdNumberInput } from '@/components/ui/IdNumberInput'
import { Input } from '@/components/ui/Input'
import { checkIdentity, doubtfulIdNumber, type AuthError, type FieldErrors } from '@/lib/auth/form-rules'
import { getMessage, messages, type MessageKey } from '@/lib/i18n'

const textOf = (form: FormData, name: string) => String(form.get(name) ?? '')

type Props = {
  /** Shown until the form is sent, for example that the session has expired */
  notice?: string
  /** The exam to which the login returns */
  examId?: string | null
}

export function LoginForm({ notice, examId }: Props) {
  const formRef = useRef<HTMLFormElement>(null)
  // Only for a form that is sent before the page has loaded its code. Its answer comes with a new page
  const [first, formAction] = useActionState(loginUser, null)
  const [answer, setAnswer] = useState<AuthError | null>(first)
  const [mistakes, setMistakes] = useState<FieldErrors>({})
  // The ID number that the person was asked to look at again. The second time it is sent
  const [asked, setAsked] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  /** No answer came */
  const [failure, setFailure] = useState<MessageKey>()

  // Not by the action of the form: without an answer React would show the error page, and after one it would empty the form
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const idNumber = textOf(form, 'idNumber')
    const found = checkIdentity({ phoneNumber: textOf(form, 'phoneNumber'), idNumber })
    const doubtful = doubtfulIdNumber(idNumber)
    if (Object.keys(found).length === 0 && doubtful !== null && doubtful !== asked) {
      found.idNumber = 'login.checkIdNumber'
      setAsked(doubtful)
    }
    // An answer is old as soon as the form is submitted again
    setAnswer(null)
    setMistakes(found)
    const offline = !navigator.onLine
    setFailure(offline ? 'connection.noAnswer' : undefined)
    if (offline || Object.keys(found).length > 0) return
    setSent(true)
    startTransition(async () => {
      try {
        const refused = await loginUser(null, form)
        startTransition(() => setAnswer(refused))
      } catch (error) {
        unstable_rethrow(error) // The redirect after the login
        startTransition(() => setFailure(failureKey(error)))
      }
    })
  }

  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [answer, mistakes])

  // The form goes away only after a login. A page of someone else can still be open in another tab
  useEffect(() => () => tellOtherTabs('login'), [])

  const fieldErrors: FieldErrors = answer?.field ? { [answer.field]: answer.error } : mistakes
  const errorOf = (field: keyof FieldErrors) => fieldErrors[field] && getMessage(fieldErrors[field])
  const formError = failure ?? (answer?.field ? undefined : answer?.error)

  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
      {examId && <input type="hidden" name="exam" value={examId} />}
      {!sent && <ErrorMessage>{notice}</ErrorMessage>}
      <Input
        name="phoneNumber"
        kind="phone"
        label={messages.fields.phoneNumber}
        required
        error={errorOf('phoneNumber')}
      />
      <IdNumberInput
        name="idNumber"
        label={messages.fields.idNumber}
        required
        error={errorOf('idNumber')}
      />
      <label className="flex min-h-11 cursor-pointer items-center gap-3 self-start pe-3">
        <input
          type="checkbox"
          name="rememberMe"
          className="size-5 shrink-0 accent-primary"
        />
        {messages.login.rememberMe}
      </label>
      <ErrorMessage>{formError && getMessage(formError)}</ErrorMessage>
      <Button type="submit">{messages.login.submit}</Button>
    </form>
  )
}
