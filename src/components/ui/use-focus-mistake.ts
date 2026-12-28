import { useEffect, useRef } from 'react'

/**
 * For a <form>: after a save that was refused, the focus moves to the first field with an error.
 * `refusals` are values that change with each refusal, for example the error of useChange
 */
export function useFocusMistake(...refusals: unknown[]) {
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    // A wrong group of radio buttons (RadioGroup) takes no focus itself, but its first choice does
    form.current?.querySelector<HTMLElement>(':is(input, select, textarea)[aria-invalid], fieldset[aria-invalid] input')?.focus()
  }, refusals)
  return form
}
