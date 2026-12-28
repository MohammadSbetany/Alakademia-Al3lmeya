'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { ErrorMessage } from './ErrorMessage'

type Props = { legend: string; error?: string; children: ReactNode }

/** Radio buttons with their question and error. A new error puts the keyboard at the first choice, and is read with it */
export function RadioGroup({ legend, error, children }: Props) {
  const ref = useRef<HTMLFieldSetElement>(null)
  const errorId = useId()
  useEffect(() => {
    if (error) ref.current?.querySelector('input')?.focus()
  }, [error])

  return (
    <fieldset
      ref={ref}
      role="radiogroup"
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
      className="flex flex-col gap-2"
    >
      <legend className="font-bold">{legend}</legend>
      {children}
      <ErrorMessage id={errorId}>{error}</ErrorMessage>
    </fieldset>
  )
}
