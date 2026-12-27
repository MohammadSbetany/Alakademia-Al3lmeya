'use client'

import { unstable_rethrow } from 'next/navigation'
import { startTransition, useState, type FormHTMLAttributes, type SubmitEvent } from 'react'
import { messages } from '@/lib/i18n'
import { ErrorMessage } from './ErrorMessage'

type Props = Omit<FormHTMLAttributes<HTMLFormElement>, 'action'> & {
  /** A Server Action that ends with a redirect, for example a search */
  action: (form: FormData) => Promise<void>
}

/**
 * When the action gets no answer, for example because of the request limit, the page stays as it is, with what was typed
 * and chosen, and shows a message. A plain <form action> would replace the whole page with the error page.
 */
export function ActionForm({ action, onSubmit, children, ...props }: Props) {
  const [failed, setFailed] = useState(false)

  function submit(event: SubmitEvent<HTMLFormElement>) {
    onSubmit?.(event)
    // `action` below is only for a form that is sent before the page has loaded its code. React would empty the form
    event.preventDefault()
    const form = new FormData(event.currentTarget, event.nativeEvent.submitter)
    setFailed(false)
    startTransition(async () => {
      try {
        await action(form)
      } catch (error) {
        unstable_rethrow(error) // The redirect
        startTransition(() => setFailed(true))
      }
    })
  }

  return (
    <form {...props} action={action} onSubmit={submit}>
      {children}
      <ErrorMessage>{failed ? messages.auth.busy : undefined}</ErrorMessage>
    </form>
  )
}
