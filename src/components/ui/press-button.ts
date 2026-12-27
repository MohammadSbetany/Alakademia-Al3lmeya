import type { MouseEvent } from 'react'

/**
 * For a button below fields that show their error when they lose the focus. The error text moves the button, so the press
 * and the release would be on different elements, and that is no click. So the field keeps the focus until the click
 */
export const pressButton = (onClick: () => void) => ({
  onMouseDown: (event: MouseEvent) => event.preventDefault(),
  onClick: (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.focus()
    onClick()
  },
})
