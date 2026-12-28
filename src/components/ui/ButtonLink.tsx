import type { ReactNode } from 'react'
import { BUTTON, VARIANTS } from './button-style'
import { Link } from './Link'

type Props = {
  href: string
  variant?: keyof typeof VARIANTS
  /** For screen readers, when the text alone is not clear, for example in a list */
  label?: string
  children: ReactNode
}

/** Looks like a button, but opens a page */
export function ButtonLink({ href, variant = 'primary', label, children }: Props) {
  return (
    <Link href={href} aria-label={label} className={`${BUTTON} ${VARIANTS[variant]}`}>
      {children}
    </Link>
  )
}
