import { useEffect, useRef } from 'react'

/**
 * For a <form>: after a save that was refused, the focus moves to the first field with an error.
 * `refusals` are values that change with each refusal, for example the error of useChange
 */
export function useFocusMistake(...refusals: unknown[]) {
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus()
  }, refusals)
  return form
}
