'use client'

import { useId, type ReactNode } from 'react'
import { ErrorMessage } from './ErrorMessage'

type Props = { legend: string; error?: string; children: ReactNode }

/** Radio buttons with their question and error. `useFocusMistake` of the form puts the keyboard at the first choice */
export function RadioGroup({ legend, error, children }: Props) {
  const errorId = useId()

  return (
    <fieldset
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
