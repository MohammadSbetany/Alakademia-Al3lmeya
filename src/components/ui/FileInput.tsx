'use client'

import { useId, useState, type InputHTMLAttributes } from 'react'
import { messages } from '@/lib/i18n'
import { BUTTON, VARIANTS } from './button-style'
import { ErrorMessage } from './ErrorMessage'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> & {
  /** The Arabic text of the button */
  label: string
  error?: string
}

/**
 * The browser writes its own file button in its own language. So the real input lies unseen over our button: it takes
 * the click, the keyboard and the screen reader, and the button shows its focus
 */
export function FileInput({ label, error, id, onChange, ...props }: Props) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const nameId = `${inputId}-name`
  const errorId = `${inputId}-error`
  const [name, setName] = useState<string>()

  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-1">
      <div className="relative inline-flex">
        <input
          {...props}
          id={inputId}
          type="file"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${nameId} ${errorId}` : nameId}
          onChange={(event) => {
            setName(event.target.files?.[0]?.name)
            onChange?.(event)
          }}
          className="peer absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
        <label
          htmlFor={inputId}
          className={`${BUTTON} ${VARIANTS.secondary} peer-hover:bg-tint peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-focus-visible:outline-solid peer-disabled:bg-disabled peer-disabled:text-on-disabled`}
        >
          {label}
        </label>
      </div>
      <p id={nameId} className="max-w-full wrap-anywhere text-muted">
        {name ? <bdi>{name}</bdi> : messages.ui.noFile}
      </p>
      <ErrorMessage id={errorId}>{error}</ErrorMessage>
    </div>
  )
}
