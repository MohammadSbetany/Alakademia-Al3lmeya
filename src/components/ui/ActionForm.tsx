'use client'

import { unstable_rethrow } from 'next/navigation'
import { startTransition, useState, type FormHTMLAttributes, type SubmitEvent } from 'react'
import { messages } from '@/lib/i18n'
import { ErrorMessage } from './ErrorMessage'

type Props = Omit<FormHTMLAttributes<HTMLFormElement>, 'action'> & {
  /** A Server Action that ends with a redirect, for example a search */
  action: (form: FormData) => Promise<void>
  /** Leaves the page with a full load, in place of the redirect of the action by the router */
  onRedirect?: () => void
}

/**
 * When the action gets no answer, for example because of the request limit, the page stays as it is, with what was typed
 * and chosen, and shows a message. A plain <form action> would replace the whole page with the error page.
 */
export function ActionForm({ action, onSubmit, onRedirect, children, ...props }: Props) {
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
        try {
          unstable_rethrow(error) // The redirect
        } catch (redirect) {
          if (!onRedirect) throw redirect
          onRedirect()
          // The router waits for this transition, so it does not show the next page a moment before the full load
          return new Promise<void>(() => {})
        }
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
