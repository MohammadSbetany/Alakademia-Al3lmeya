import Link from 'next/link'
import type { ReactNode } from 'react'
import { BUTTON, VARIANTS } from './button-style'

type Props = { href: string; variant?: keyof typeof VARIANTS; children: ReactNode }

/** Looks like a button, but opens a page */
export function ButtonLink({ href, variant = 'primary', children }: Props) {
  return (
    <Link href={href} className={`${BUTTON} ${VARIANTS[variant]}`}>
      {children}
    </Link>
  )
}
