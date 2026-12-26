'use client'

import type { ButtonHTMLAttributes, MouseEvent, Ref } from 'react'
import { useFormStatus } from 'react-dom'
import { messages } from '@/lib/i18n'

const VARIANTS = {
  primary: 'border-primary bg-primary text-on-primary hover:bg-primary-strong',
  secondary: 'border-field-border bg-surface text-ink hover:bg-tint',
  danger: 'border-danger bg-danger text-on-primary hover:bg-danger-strong',
}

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
  ...props
}: Props) {
  const form = useFormStatus()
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
        type={type}
        disabled={disabled}
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        onClick={handleClick}
        className={`inline-flex select-none min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border px-5 py-2 text-base font-bold ${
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
