'use client'

import { unstable_rethrow } from 'next/navigation'
import { startTransition, useLayoutEffect, useRef, useState, type FormHTMLAttributes, type SubmitEvent } from 'react'
import { failureKey } from '@/components/connection/patient-fetch'
import { getMessage } from '@/lib/i18n'
import { ErrorMessage } from './ErrorMessage'

type Props = Omit<FormHTMLAttributes<HTMLFormElement>, 'action'> & {
  /** A Server Action that ends with a redirect, for example a search */
  action: (form: FormData) => Promise<void>
  /** Leaves the page with a full load, in place of the redirect of the action by the router */
  onRedirect?: () => void
}

/** The form that was sent, by its place in the page, and what had the focus in it. A search can keep the same address */
let sent: { form: number; path: string; focused: Element } | null = null
const placeOf = (form: HTMLFormElement) => [...document.forms].indexOf(form)

/**
 * After a search the fields are new ones with the searched text, and the focus was in an old one. The browser would put the
 * keyboard at the start of the page. Now it is on the button of the form, so the next Tab goes to the results
 */
function useFocusAfterSearch() {
  const ref = useRef<HTMLFormElement>(null)
  useLayoutEffect(() => {
    const form = ref.current!
    if (!sent || sent.focused.isConnected) return
    const isHere = sent.path === location.pathname
    if (isHere && placeOf(form) !== sent.form) return
    sent = null
    if (isHere && document.activeElement === document.body) form.querySelector<HTMLElement>('[type=submit]')?.focus({ preventScroll: true })
  })
  return ref
}

/**
 * When the action gets no answer, for example because of the request limit, the page stays as it is, with what was typed
 * and chosen, and shows a message. A plain <form action> would replace the whole page with the error page.
 */
export function ActionForm({ action, onSubmit, onRedirect, children, ...props }: Props) {
  const [failed, setFailed] = useState<string>()
  const ref = useFocusAfterSearch()

  function submit(event: SubmitEvent<HTMLFormElement>) {
    onSubmit?.(event)
    // `action` below is only for a form that is sent before the page has loaded its code. React would empty the form
    event.preventDefault()
    const form = new FormData(event.currentTarget, event.nativeEvent.submitter)
    const focused = event.currentTarget.contains(document.activeElement) && document.activeElement
    sent = focused ? { form: placeOf(event.currentTarget), path: location.pathname, focused } : null
    setFailed(undefined)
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
        startTransition(() => setFailed(getMessage(failureKey(error))))
      }
    })
  }

  return (
    <form ref={ref} {...props} action={action} onSubmit={submit}>
      {children}
      <ErrorMessage>{failed}</ErrorMessage>
    </form>
  )
}
