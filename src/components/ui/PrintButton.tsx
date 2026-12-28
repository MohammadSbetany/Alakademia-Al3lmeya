'use client'

import { Button } from './Button'

/** Opens the print window of the browser. The button itself is not printed */
export function PrintButton({ children }: { children: string }) {
  return <Button onClick={() => window.print()}>{children}</Button>
}
