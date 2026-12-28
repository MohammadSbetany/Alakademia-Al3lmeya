import type { ReactNode } from 'react'
import { Link } from './Link'

type Props = {
  href: string
  /** For screen readers, when several links of the page have the same words */
  label?: string
  children: ReactNode
}

export function TextLink({ href, label, children }: Props) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="inline-flex min-h-11 items-center rounded-lg px-3 font-bold text-primary underline underline-offset-4 hover:text-primary-strong"
    >
      {children}
    </Link>
  )
}
