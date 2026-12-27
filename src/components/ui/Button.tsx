'use client'

import { useImperativeHandle, useRef, type ButtonHTMLAttributes, type MouseEvent, type Ref } from 'react'
import { useFormStatus } from 'react-dom'
import { messages } from '@/lib/i18n'
import { BUTTON, VARIANTS } from './button-style'
import { useFocusNearby } from './use-focus-back'

const INACTIVE = 'cursor-not-allowed border-disabled bg-disabled text-on-disabled'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof VARIANTS
  /** A submit button inside a form with an `action` knows this by itself */
  pending?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function Button({
  variant = 'primary',
  pending = false,
  type = 'button',
  disabled,
  className = '',
  onClick,
  children,
  ref,
  ...props
}: Props) {
  const form = useFormStatus()
  const own = useRef<HTMLButtonElement>(null)
  useImperativeHandle(ref, () => own.current!, [])
  useFocusNearby(own, disabled)
  const busy = pending || (type === 'submit' && form.pending)

  // A busy button keeps the keyboard focus, so it is not `disabled`; its clicks do nothing instead
  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (busy) event.preventDefault()
    else onClick?.(event)
  }

  return (
    <>
      <button
        {...props}
        ref={own}
        type={type}
        disabled={disabled}
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        onClick={handleClick}
        className={`${BUTTON} ${
          busy || disabled ? INACTIVE : `cursor-pointer ${VARIANTS[variant]}`
        } ${className}`}
      >
        {busy && (
          <span
            aria-hidden="true"
            className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
          />
        )}
        {busy ? messages.ui.pending : children}
      </button>
      <span role="status" className="sr-only">
        {busy ? messages.ui.pending : ''}
      </span>
    </>
  )
}
