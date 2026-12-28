'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { Link } from '@/components/ui/Link'

type Props = {
  href: string
  /** Addresses outside `href` that belong to this link too */
  also?: string[]
  children: ReactNode
}

/** Marks the page that is open now. A Client Component, because only the browser knows it after a navigation. */
export function NavLink({ href, also = [], children }: Props) {
  const path = usePathname() ?? ''
  const exact = path === href
  // Also on the pages below it
  const marked = exact || [href, ...also].some((base) => path.startsWith(`${base}/`))

  return (
    <Link
      href={href}
      aria-current={exact ? 'page' : marked ? 'true' : undefined}
      className={`inline-flex min-h-11 w-full min-w-11 items-center justify-center text-center font-bold max-sm:min-h-14 max-sm:leading-tight max-sm:border-t-4 sm:border-b-4 sm:pt-1 lg:min-h-17 ${
        marked ? 'border-primary text-primary' : 'border-transparent text-ink hover:text-primary'
      }`}
    >
      {children}
    </Link>
  )
}
