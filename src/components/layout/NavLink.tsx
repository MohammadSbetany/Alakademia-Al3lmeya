'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

/** Marks the page that is open now. A Client Component, because only the browser knows it after a navigation. */
export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const current = usePathname() === href

  return (
    <Link
      href={href}
      aria-current={current ? 'page' : undefined}
      className={`inline-flex min-h-11 min-w-11 items-center justify-center border-b-4 font-bold ${
        current ? 'border-primary text-primary' : 'border-transparent text-ink hover:text-primary'
      }`}
    >
      {children}
    </Link>
  )
}
