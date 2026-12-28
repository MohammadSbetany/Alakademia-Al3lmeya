import { useSyncExternalStore } from 'react'

// The choice of a whole page, for this device (9.16). Nothing about a book or a person is in it.
// Every use of the storage can fail, for example in a private window. Then the choice lasts until the site is loaded again

const KEY = 'reader-whole-page'
/** A computer, as `lg:` in the styles. On a phone a whole page is too small to read */
const WIDE = '(width >= 64rem)'

let chosen: boolean | undefined
const listeners = new Set<() => void>()

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

function subscribe(listener: () => void) {
  const wide = window.matchMedia(WIDE)
  listeners.add(listener)
  wide.addEventListener('change', listener)
  return () => {
    listeners.delete(listener)
    wide.removeEventListener('change', listener)
  }
}

/** Whether pages are shown whole now. The page from the server never has it */
export const useWholePage = (): boolean =>
  useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches && (chosen ??= stored()), () => false)

export function chooseWholePage(value: boolean): void {
  chosen = value
  try {
    if (value) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch {
    // Not kept
  }
  listeners.forEach((listener) => listener())
}
