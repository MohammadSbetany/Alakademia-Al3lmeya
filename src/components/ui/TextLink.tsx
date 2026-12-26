import Link from 'next/link'
import type { ReactNode } from 'react'

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center rounded-lg px-3 font-bold text-primary underline underline-offset-4 hover:text-primary-strong"
    >
      {children}
    </Link>
  )
}
